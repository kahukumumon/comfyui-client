import path from "path";
import fs from "fs";
import { execFile } from "child_process";
import { app, BrowserWindow, dialog, ipcMain } from "electron";

/**
 * 実行ファイルと同じディレクトリを取得
 */
function getExecDir(): string {
  return path.dirname(process.execPath);
}

/**
 * クラッシュログをファイルに書き出す
 */
function writeCrashLog(error: Error | string, context?: string): void {
  try {
    const execDir = getExecDir();
    const crashLogPath = path.join(execDir, "crash.log");
    const timestamp = new Date().toISOString();
    const errorInfo = error instanceof Error
      ? `Error: ${error.message}\nStack: ${error.stack}`
      : String(error);

    const logEntry = [
      "=" .repeat(60),
      `Timestamp: ${timestamp}`,
      context ? `Context: ${context}` : "",
      errorInfo,
      "=" .repeat(60),
      ""
    ].filter(Boolean).join("\n");

    fs.appendFileSync(crashLogPath, logEntry, "utf-8");
  } catch (e) {
    // ログ書き出し失敗はコンソールのみ
    console.error("Failed to write crash log:", String(e));
  }
}

/**
 * 未キャッチ例外のグローバルハンドラー
 */
process.on("uncaughtException", (error: Error) => {
  console.error("UNCAUGHT EXCEPTION:", error);
  writeCrashLog(error, "uncaughtException");

  // パッケージ版の場合はユーザーに通知
  if (app.isPackaged) {
    const crashLogPath = path.join(getExecDir(), "crash.log");
    dialog.showErrorBox(
      "アプリケーションエラー",
      `予期しないエラーが発生しました。\n\nエラーログは以下に保存されました:\n${crashLogPath}\n\nこのファイルを開発者に送信してください。`
    );
  }
});

/**
 * 未処理Promise rejectionのグローバルハンドラー
 */
process.on("unhandledRejection", (reason: unknown) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  console.error("UNHANDLED REJECTION:", error);
  writeCrashLog(error, "unhandledRejection");
});
import type { OpenDialogOptions } from "electron";
import { AppLogger } from "./Logger";
import { ComfyUIConfigManager } from "./ComfyUIConfigManager";
import { ComfyUIMainCoordinator } from "./ComfyUIMainCoordinator";
import { VastConfigManager } from "./VastConfigManager";
import { VastAPIClient } from "./VastAPIClient";
import { SSHManager } from "./SSHManager";
import { InstanceManager } from "./InstanceManager";
import { CostTracker } from "./CostTracker";
import { AutoWorkflowIntegration } from "./AutoWorkflowIntegration";
import { buildLoraDownloadScript, getLoraOptions } from "./LoraScriptBuilder";
import { Config, VastConfig, VastSearchParams } from "../shared/types";

let mainWindow: BrowserWindow | null = null;

const logger = new AppLogger();
const configManager = new ComfyUIConfigManager();
const coordinator = new ComfyUIMainCoordinator(configManager, logger);
const vastConfigManager = new VastConfigManager();
const DEFAULT_VAST_GPU = "RTX 4090";

let vastClient: VastAPIClient | null = null;
let instanceManager: InstanceManager | null = null;
let costTracker: CostTracker | null = null;
let autoIntegration: AutoWorkflowIntegration | null = null;
let instancesInitialized = false;
const beforeUpscaleSyncQueue = new Map<string, Promise<void>>();

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function getVastClient(): VastAPIClient {
  const config = vastConfigManager.getConfig();
  if (!config.apiKey) {
    throw new Error("Vast API key is missing");
  }
  if (!vastClient) {
    vastClient = new VastAPIClient(config.apiKey, logger);
  }
  return vastClient;
}

function generateSshKeyPair(): Promise<{ publicKey: string; privateKeyPath: string }> {
  const dir = path.join(app.getPath("userData"), "ssh");
  const privateKeyPath = path.join(dir, "vast_ed25519");
  const publicKeyPath = `${privateKeyPath}.pub`;

  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(publicKeyPath) && fs.existsSync(privateKeyPath)) {
    const publicKey = fs.readFileSync(publicKeyPath, "utf-8").trim();
    return Promise.resolve({ publicKey, privateKeyPath });
  }

  return new Promise((resolve, reject) => {
    execFile(
      "ssh-keygen",
      ["-t", "ed25519", "-f", privateKeyPath, "-N", ""],
      (error) => {
        if (error) {
          reject(error);
          return;
        }
        const publicKey = fs.readFileSync(publicKeyPath, "utf-8").trim();
        resolve({ publicKey, privateKeyPath });
      }
    );
  });
}

function getInstanceManager(): InstanceManager {
  if (!instanceManager) {
    const client = getVastClient();
    instanceManager = new InstanceManager(client, new SSHManager(logger), {}, logger);
    
    // SSH接続失敗によるインスタンス破棄イベントを監視
    instanceManager.on("instance-destroyed-by-ssh-failure", (payload) => {
      logger.warn(`Instance destroyed by SSH failure: ${JSON.stringify(payload)}`);
      if (mainWindow) {
        mainWindow.webContents.send("vast-instance-destroyed", payload);
      }
    });
  }
  return instanceManager;
}

function getCostTracker(): CostTracker {
  if (!costTracker) {
    costTracker = new CostTracker(getVastClient());
  }
  return costTracker;
}

function getAutoIntegration(): AutoWorkflowIntegration {
  if (!autoIntegration) {
    autoIntegration = new AutoWorkflowIntegration(getInstanceManager(), coordinator);
    autoIntegration.register();
  }
  return autoIntegration;
}

function enqueueBeforeUpscaleSync(serverId: string, task: () => Promise<void>): Promise<void> {
  const previous = beforeUpscaleSyncQueue.get(serverId) ?? Promise.resolve();
  const next = previous
    .catch(() => {
      // 前タスク失敗時でもキュー継続
    })
    .then(task)
    .finally(() => {
      if (beforeUpscaleSyncQueue.get(serverId) === next) {
        beforeUpscaleSyncQueue.delete(serverId);
      }
    });
  beforeUpscaleSyncQueue.set(serverId, next);
  return next;
}

function loadLoraOptions(): string[] {
  return getLoraOptions();
}

async function runVastSetupOnInstance(instanceId: number): Promise<void> {
  const MAX_RETRIES = 3;
  const RETRY_DELAY_MS = 30 * 1000; // 30秒待機
  
  let lastError: Error | null = null;
  
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      logger.info(`runVastSetupOnInstance called for instance ${instanceId} (attempt ${attempt}/${MAX_RETRIES})`);
      const manager = getInstanceManager();
      const config = configManager.loadConfig();
      const vastConfig = vastConfigManager.getConfig();
      if (!vastConfig.sshPrivateKeyPath) {
        throw new Error("SSH private key path is not configured");
      }
      if (!fs.existsSync(vastConfig.sshPrivateKeyPath)) {
        throw new Error(`SSH private key file not found: ${vastConfig.sshPrivateKeyPath}`);
      }

      const privateKey = fs.readFileSync(vastConfig.sshPrivateKeyPath, "utf-8");
      const loraScript = buildLoraDownloadScript(config.lora_selections ?? []);

      logger.info(`Calling manager.runVastSetup for instance ${instanceId}...`);
      await manager.runVastSetup(instanceId, {
        sshUploadDir: config.ssh_upload_dir,
        civitaiApiKey: config.civitai_api_key,
        runCommands: config.lora_command,
        loraScript,
        privateKey,
        sshUsername: "root"
      });
      logger.info(`runVastSetup completed for instance ${instanceId}`);
      return; // 成功したら関数を終了
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      logger.error(`runVastSetupOnInstance error for instance ${instanceId} (attempt ${attempt}/${MAX_RETRIES}): ${lastError.message}`);
      
      if (attempt < MAX_RETRIES) {
        logger.info(`Waiting ${RETRY_DELAY_MS / 1000}s before retry...`);
        await sleep(RETRY_DELAY_MS);
        logger.info(`Retrying setup for instance ${instanceId}...`);
        continue;
      }

      throw lastError;
    }
  }
}

async function refreshComfyUiEndpointOnInstance(instanceId: number): Promise<void> {
  const MAX_RETRIES = 3;
  const RETRY_DELAY_MS = 30 * 1000; // 30秒待機

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      logger.info(`refreshComfyUiEndpointOnInstance called for instance ${instanceId} (attempt ${attempt}/${MAX_RETRIES})`);
      const manager = getInstanceManager();
      logger.info(`Calling manager.prepareComfyUiServer for instance ${instanceId}...`);
      await manager.prepareComfyUiServer(instanceId);
      logger.info(`prepareComfyUiServer completed for instance ${instanceId}`);
      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      logger.error(`refreshComfyUiEndpointOnInstance error for instance ${instanceId} (attempt ${attempt}/${MAX_RETRIES}): ${lastError.message}`);

      if (attempt < MAX_RETRIES) {
        logger.info(`Waiting ${RETRY_DELAY_MS / 1000}s before retry...`);
        await sleep(RETRY_DELAY_MS);
        logger.info(`Retrying endpoint refresh for instance ${instanceId}...`);
        continue;
      }

      throw lastError;
    }
  }
}

/**
 * 指定されたミリ秒待機
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

coordinator.on("status", (payload) => {
  if (mainWindow) {
    mainWindow.webContents.send("status-update", payload);
  }
});

coordinator.on("log", (payload) => {
  if (mainWindow) {
    mainWindow.webContents.send("log-update", payload);
  }
});

coordinator.on("error", (payload) => {
  if (mainWindow) {
    mainWindow.webContents.send("error-occurred", payload);
  }
});

// 画像が尽きた時の処理
coordinator.on("images-exhausted", async () => {
  logger.info("Images exhausted. Starting upscale workflow...");
  try {
    const config = configManager.loadConfig();

    // VastAIインスタンスのrunningが0になるのを待機して処理
    await monitorAndExecuteUpscale(config);
  } catch (error) {
    logger.error(`Upscale workflow error: ${String(error)}`);
  }
});

/**
 * VastAIインスタンスのキューサイズが0になるのを待ち、upscaleを実行してファイルをダウンロード
 */
async function monitorAndExecuteUpscale(config: Config): Promise<void> {
  const manager = getInstanceManager();
  let completedCount = 0;
  let emptyCount = 0;
  const MAX_EMPTY_COUNT = 1; // 1回で空なら完了とみなす（即時移行）
  const CHECK_INTERVAL_MS = 30000; // 30秒ごとにチェック
  let instances: Awaited<ReturnType<typeof manager.listInstances>> = [];

  // DEBUG: coordinator.workersの状態をログ
  logger.info(`[DEBUG] monitorAndExecuteUpscale開始時のcoordinator.workers.length: ${(coordinator as any).workers?.length ?? 0}`);
  for (const w of (coordinator as any).workers ?? []) {
    const status = w.getStatus();
    logger.info(`[DEBUG] worker: ${w.serverId}, url: ${w.url}, status: ${JSON.stringify(status)}`);
  }

  logger.info("Waiting for all queues to complete...");

  while (emptyCount < MAX_EMPTY_COUNT) {
    try {
      instances = await manager.listInstances();
      let totalRunning = 0;
      let totalPending = 0;

      logger.info(`[DEBUG] instances found: ${instances.length}, running status: ${instances.map(i => `${i.id}:${i.status}`).join(", ")}`);

      for (const instance of instances) {
        // VastAIのstatusがrunningかチェック
        // DEBUG: statusフィールドが空の場合もあるため、無条件でチェック
        const serverId = `vast-${instance.id}`;
        const worker = (coordinator as any).workers?.find((w: any) => w.serverId === serverId);
        logger.info(`[DEBUG] instance ${instance.id}: serverId=${serverId}, status="${instance.status}", worker found: ${!!worker}`);
        if (worker) {
          const status = worker.getStatus();
          logger.info(`[DEBUG] ${serverId}: status=${JSON.stringify(status)}`);
          totalRunning += status.running;
          totalPending += status.pending;
        } else {
          logger.warn(`[DEBUG] ${serverId}: worker not found in coordinator.workers!`);
        }
      }

      logger.info(`[DEBUG] totalRunning=${totalRunning}, totalPending=${totalPending}, emptyCount=${emptyCount}/${MAX_EMPTY_COUNT}`);

      if (totalRunning === 0 && totalPending === 0) {
        emptyCount++;
        logger.info(`Queue empty check ${emptyCount}/${MAX_EMPTY_COUNT}: running=${totalRunning}, pending=${totalPending}`);
        if (emptyCount >= MAX_EMPTY_COUNT) {
          break;
        }
      } else {
        emptyCount = 0;
        logger.info(`Queue status: running=${totalRunning}, pending=${totalPending}`);
      }

      await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL_MS));
    } catch (error) {
      logger.warn(`Queue check error: ${String(error)}`);
      await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL_MS));
    }
  }

  logger.info("All queues completed. Starting ComfyUI shutdown and upscale...");

  // ComfyUIを停止
  try {
    // whileループで最後に取得したinstancesを再利用（直後なので問題ない）
    // ComfyUI停止完了を待機
    for (const instance of instances) {
      if (instance.status === "running") {
        logger.info(`Stopping ComfyUI on instance ${instance.id}...`);
        try {
          // SSH接続してComfyUIを停止
          const vastConfig = vastConfigManager.getConfig();
          if (!vastConfig.sshPrivateKeyPath) {
            logger.warn("SSH private key not configured, skipping ComfyUI stop");
            continue;
          }
          const privateKey = fs.readFileSync(vastConfig.sshPrivateKeyPath, "utf-8");
          const host = instance.ssh_host;
          const port = instance.ssh_port;

          if (host && port) {
            const sshManager = new SSHManager(logger);
            try {
              await sshManager.connect({
                host,
                port,
                username: "root",
                privateKey
              });
              await sshManager.execCommand("bash -lc \"pkill -f ComfyUI\"");
              logger.info(`ComfyUI stopped on instance ${instance.id}`);
              sshManager.disconnect();
            } catch (error) {
              logger.warn(`Failed to stop ComfyUI on instance ${instance.id}: ${String(error)}`);
            }
          }
        } catch (error) {
          logger.error(`Error stopping ComfyUI: ${String(error)}`);
        }
      }
    }

    // ComfyUI停止完了を待機
    await new Promise(resolve => setTimeout(resolve, 5000));

    // upscale.shを実行
    logger.info("Executing upscale.sh script...");
    logger.info(`Found ${instances.length} instances, checking for running instances with SSH config...`);

    const upscaleTargets = instances.filter((instance) => {
      const hasSsh = Boolean(instance.ssh_host && instance.ssh_port);
      if (!hasSsh) {
        logger.debug(
          `[${instance.id}] Skipping: missing SSH config (host=${instance.ssh_host}, port=${instance.ssh_port}, status=${instance.status})`
        );
      }
      return hasSsh;
    });

    const vastConfig = vastConfigManager.getConfig();
    if (!vastConfig.sshPrivateKeyPath) {
      throw new Error("SSH private key path is not configured");
    }
    const privateKey = fs.readFileSync(vastConfig.sshPrivateKeyPath, "utf-8");

    logger.info(`Starting parallel upscale workflow for ${upscaleTargets.length} instances...`);

    const results = await Promise.all(
      upscaleTargets.map(async (instance) => {
        const host = instance.ssh_host!;
        const port = instance.ssh_port!;
        const serverId = `vast-${instance.id}`;

        logger.info(`[${instance.id}] Processing instance: status=${instance.status}, host=${host}:${port}`);

        let success = false;
        try {
          // 並列実行時のSSH競合を避けるため、ワークフローごとに専用Managerを使う
          const workflowManager = new InstanceManager(getVastClient(), new SSHManager(logger), {}, logger);
          await workflowManager.connectAndRunUpscaleWorkflow(
            instance.id,
            {
              host,
              port,
              username: "root",
              privateKey
            },
            config.output_dir
          );
          success = true;
        } catch (error) {
          logger.error(`[${instance.id}] Error during upscale/download: ${String(error)}`);
        } finally {
          try {
            logger.info(`[${instance.id}] Destroying instance immediately after workflow completion...`);
            await manager.destroyInstance(instance.id);
            coordinator.removeServer(serverId);
            logger.info(`[${instance.id}] Destroyed instance (${serverId})`);
          } catch (destroyError) {
            logger.error(`[${instance.id}] Failed to destroy instance: ${String(destroyError)}`);
          }
        }

        return { instanceId: instance.id, success };
      })
    );

    const processedCount = results.filter((r) => r.success).length;

    logger.info(`Upscale workflow completed successfully (processed ${processedCount}/${upscaleTargets.length} instances)`);

    // 最終クリーンアップ（通常は0件）
    logger.info("Running final cleanup for any remaining instances...");
    const instancesToDestroy = await manager.listInstances();
    let destroyedCount = 0;
    for (const instance of instancesToDestroy) {
      try {
        logger.info(`Final cleanup: destroying instance ${instance.id}...`);
        await manager.destroyInstance(instance.id);
        const serverId = `vast-${instance.id}`;
        coordinator.removeServer(serverId);
        logger.info(`Final cleanup destroyed instance ${instance.id} (${serverId})`);
        destroyedCount++;
      } catch (error) {
        logger.error(`Final cleanup failed to destroy instance ${instance.id}: ${String(error)}`);
      }
    }
    logger.info(`Final cleanup destroyed ${destroyedCount}/${instancesToDestroy.length} instances`);
  } catch (error) {
    logger.error(`Error in upscale workflow: ${String(error)}`);
    throw error;
  } finally {
    // coordinatorを停止
    logger.info("Stopping coordinator...");
    await coordinator.stop();
  }
}

app.whenReady().then(() => {
  coordinator.setTaskIssuedHook(async ({ serverId, promptId }) => {
    if (!serverId.startsWith("vast-")) {
      return;
    }

    await enqueueBeforeUpscaleSync(serverId, async () => {
      const config = configManager.loadConfig();
      if (!config.output_dir) {
        return;
      }

      const instanceId = Number(serverId.replace("vast-", ""));
      if (!Number.isFinite(instanceId)) {
        logger.warn(`[${serverId}] Invalid serverId for before-upscale sync`);
        return;
      }

      const manager = getInstanceManager();
      const instance = await manager.waitForInstanceReady(instanceId, 60_000);
      if (!instance.ssh_host || !instance.ssh_port) {
        logger.warn(`[${serverId}] Missing SSH info, skipping before-upscale sync`);
        return;
      }

      const vastConfig = vastConfigManager.getConfig();
      if (!vastConfig.sshPrivateKeyPath || !fs.existsSync(vastConfig.sshPrivateKeyPath)) {
        logger.warn(`[${serverId}] SSH private key missing, skipping before-upscale sync`);
        return;
      }

      const privateKey = fs.readFileSync(vastConfig.sshPrivateKeyPath, "utf-8");
      const syncManager = new InstanceManager(getVastClient(), new SSHManager(logger), {}, logger);
      try {
        await syncManager.connect({
          host: instance.ssh_host,
          port: instance.ssh_port,
          username: "root",
          privateKey
        });
        const result = await syncManager.downloadMissingBeforeUpscaleMp4Files(config.output_dir, {
          remoteOutputDir: "wan22/Output",
          localScopeDir: serverId
        });
        logger.info(
          `[${serverId}] before-upscale sync completed after prompt ${promptId} (found=${result.found}, downloaded=${result.downloaded}, skipped=${result.skipped})`
        );
      } catch (error) {
        logger.warn(`[${serverId}] before-upscale sync failed after prompt ${promptId}: ${String(error)}`);
      } finally {
        syncManager.disconnect();
      }
    });
  });

  createWindow();

  // アプリ起動時のVast.aiインスタンス初期化はrenderer側のrefresh()からIPC経由で行う

  ipcMain.handle("get-config", () => {
    logger.info("IPC get-config");
    return configManager.loadConfig();
  });

  ipcMain.handle("save-config", (_event, config: Config) => {
    logger.info("IPC save-config");
    configManager.saveConfig(config);
    return { success: true };
  });

  ipcMain.handle("get-lora-options", () => {
    logger.info("IPC get-lora-options");
    return loadLoraOptions();
  });

  ipcMain.handle("select-folder", async (_event, payload?: { initialPath?: string }) => {
    logger.info("IPC select-folder");
    const options: OpenDialogOptions = {
      properties: ["openDirectory"],
      defaultPath: payload?.initialPath || undefined
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle("select-file", async (_event, payload?: { initialPath?: string; filters?: OpenDialogOptions["filters"] }) => {
    logger.info("IPC select-file");
    const options: OpenDialogOptions = {
      properties: ["openFile"],
      defaultPath: payload?.initialPath || undefined,
      filters: payload?.filters
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle("start-processing", async () => {
    try {
      logger.info("IPC start-processing");

      // 処理開始前にVast.aiインスタンスの情報を取得してcoordinatorに追加
      // （既にupdateAllInstancesComfyUiAddressesは起動時に実行済みなので、listInstancesで十分）
      const manager = getInstanceManager();
      const instances = await manager.listInstances();
      let addedCount = 0;
      for (const instance of instances) {
        if (instance.comfyUiAddress) {
          const serverId = `vast-${instance.id}`;
          coordinator.addServer(serverId, instance.comfyUiAddress);
          addedCount++;
          logger.info(`[サーバー登録] ${serverId} -> ${instance.comfyUiAddress}`);
        } else {
          logger.warn(`[サーバー未登録] インスタンス ${instance.id} にComfyUIアドレスが設定されていません`);
        }
      }
      logger.info(`[サーバー登録完了] ${addedCount}件のサーバーを登録しました`);

      await coordinator.start();
      return { success: true };
    } catch (error) {
      logger.error(`IPC start-processing error: ${String(error)}`);
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle("stop-processing", async () => {
    try {
      logger.info("IPC stop-processing");
      await coordinator.stop();
      return { success: true };
    } catch (error) {
      logger.error(`IPC stop-processing error: ${String(error)}`);
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle("vast-get-config", () => {
    logger.info("IPC vast-get-config");
    return vastConfigManager.getConfig();
  });

  ipcMain.handle("vast-save-config", (_event, config: VastConfig) => {
    logger.info("IPC vast-save-config");
    vastConfigManager.saveConfig(config);
    vastClient = null;
    return { success: true };
  });

  ipcMain.handle("vast-get-search-params", () => {
    logger.info("IPC vast-get-search-params");
    return vastConfigManager.getSearchParams();
  });

  ipcMain.handle("vast-save-search-params", (_event, params: VastSearchParams) => {
    logger.info(`IPC vast-save-search-params params=${JSON.stringify(params)}`);
    vastConfigManager.saveSearchParams(params);
    return { success: true };
  });

  ipcMain.handle("vast-validate-key", async () => {
    logger.info("IPC vast-validate-key");
    const client = getVastClient();
    await client.listTemplates();
    return { success: true };
  });

  ipcMain.handle("vast-generate-ssh-key", async () => {
    logger.info("IPC vast-generate-ssh-key");
    const result = await generateSshKeyPair();
    const config = vastConfigManager.getConfig();
    vastConfigManager.saveConfig({
      ...config,
      sshPublicKey: result.publicKey,
      sshPrivateKeyPath: result.privateKeyPath
    });
    return result;
  });

  ipcMain.handle("vast-register-ssh-key", async () => {
    logger.info("IPC vast-register-ssh-key");
    const config = vastConfigManager.getConfig();
    if (!config.sshPublicKey) {
      throw new Error("SSH public key is missing");
    }
    const client = getVastClient();
    await client.registerSshKey(config.sshPublicKey);
    return { success: true };
  });

  ipcMain.handle("vast-list-templates", async (_event, filters?: Record<string, unknown>) => {
    logger.info(`IPC vast-list-templates filters=${JSON.stringify(filters ?? {})}`);
    const client = getVastClient();
    return client.listTemplates(filters ?? {});
  });

  ipcMain.handle("vast-list-instances", async () => {
    logger.info("IPC vast-list-instances");
    const manager = getInstanceManager();
    // 初回のみComfyUIアドレスを更新、2回目以降は単なるリスト取得
    if (!instancesInitialized) {
      instancesInitialized = true;
      const instances = await manager.updateAllInstancesComfyUiAddresses();

      // ComfyUIアドレスが設定されているインスタンスをcoordinatorに追加
      const activeInstanceIds = new Set<number>();
      for (const instance of instances) {
        if (instance.comfyUiAddress) {
          const serverId = `vast-${instance.id}`;
          coordinator.addServer(serverId, instance.comfyUiAddress);
          activeInstanceIds.add(instance.id);
          logger.info(`Added Vast instance to coordinator: ${serverId} -> ${instance.comfyUiAddress}`);
        }
      }

      // coordinatorに登録されているが、Vastに存在しないサーバーを削除
      const registeredServerIds = coordinator.getServerIds();
      for (const serverId of registeredServerIds) {
        if (serverId.startsWith("vast-")) {
          const instanceId = Number(serverId.replace("vast-", ""));
          if (!activeInstanceIds.has(instanceId)) {
            logger.info(`Removing stale Vast instance from coordinator: ${serverId} (instance ${instanceId} no longer exists)`);
            coordinator.removeServer(serverId);
          }
        }
      }

      return instances;
    }
    return manager.listInstances();
  });

  ipcMain.handle("vast-start-instance", async (_event, templateId: number | string, opts?: Record<string, unknown>) => {
    logger.info(`IPC vast-start-instance templateId=${String(templateId)}`);
    const manager = getInstanceManager();
    getAutoIntegration();
    const response = await manager.startInstance(templateId, opts ?? {});

    // デバッグ用：レスポンス全体をログ出力
    logger.info(`Response structure: ${JSON.stringify({
      hasInstance: !!response.instance,
      instanceId: response.instance?.id,
      newContract: response.new_contract,
      success: response.success
    })}`);

    // instanceIdを取得（response.instance.idがなければnew_contractを使用）
    const instanceId = Number(response.instance?.id ?? response.new_contract ?? 0);

    if (!instanceId) {
      logger.error(`Failed to extract instanceId from response. new_contract=${response.new_contract}, instance.id=${response.instance?.id}`);
      return response;
    }

    logger.info(`Instance ${instanceId} started. Running Vast setup...`);

    // 非同期でセットアップ実行（SSHエラー時は自動リトライ）
    runVastSetupOnInstance(instanceId).catch((error) => {
      logger.error(`Vast setup ultimately failed for instance ${instanceId} after all retries: ${String(error)}`);
    });

    return response;
  });

  ipcMain.handle("vast-stop-instance", async (_event, instanceId: number) => {
    logger.info(`IPC vast-stop-instance instanceId=${instanceId}`);
    const manager = getInstanceManager();
    await manager.stopInstance(instanceId);
    return { success: true };
  });

  ipcMain.handle("vast-destroy-instance", async (_event, instanceId: number) => {
    logger.info(`IPC vast-destroy-instance instanceId=${instanceId}`);
    const manager = getInstanceManager();

    // coordinatorからサーバーを削除
    const serverId = `vast-${instanceId}`;
    coordinator.removeServer(serverId);
    logger.info(`Removed Vast instance from coordinator: ${serverId}`);

    await manager.destroyInstance(instanceId);

    // インスタンス削除後にAPIを呼んでリストを更新
    try {
      await manager.listInstances();
      logger.info(`Instance list refreshed after destroying instance ${instanceId}`);
    } catch (error) {
      logger.warn(`Failed to refresh instance list after destroy: ${String(error)}`);
    }

    return { success: true };
  });

  ipcMain.handle("vast-reconfigure-ssh", async (_event, instanceId: number) => {
    logger.info(`IPC vast-reconfigure-ssh instanceId=${instanceId}`);
    try {
      await refreshComfyUiEndpointOnInstance(instanceId);
      logger.info(`ComfyUI endpoint refresh completed for instance ${instanceId}`);
      return { success: true };
    } catch (error) {
      logger.error(`IPC vast-reconfigure-ssh error for instance ${instanceId}: ${String(error)}`);
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle("vast-refresh-costs", async () => {
    logger.info("IPC vast-refresh-costs");
    const tracker = getCostTracker();
    return tracker.refresh();
  });

  ipcMain.handle("vast-export-costs", async () => {
    logger.info("IPC vast-export-costs");
    const tracker = getCostTracker();
    return tracker.exportCsvToDefault();
  });

  ipcMain.handle("ui-log", (_event, payload: { level: string; message: string }) => {
    logger.log(payload.level as "debug" | "info" | "warn" | "error", payload.message);
    return { success: true };
  });

  ipcMain.handle("get-crash-log-path", () => {
    const crashLogPath = path.join(getExecDir(), "crash.log");
    return {
      success: true,
      path: crashLogPath,
      exists: fs.existsSync(crashLogPath)
    };
  });

  ipcMain.handle("get-log-dir-path", () => {
    const logDir = path.join(getExecDir(), "logs");
    return {
      success: true,
      path: logDir,
      exists: fs.existsSync(logDir)
    };
  });

  ipcMain.handle("open-crash-log", async () => {
    const execDir = getExecDir();
    const crashLogPath = path.join(execDir, "crash.log");
    const logDir = path.join(execDir, "logs");

    // ログフォルダを開く（クラッシュログがなくてもlogsフォルダを開く）
    if (!fs.existsSync(logDir)) {
      // フォルダが存在しない場合は実行ファイルのディレクトリを開く
      if (process.platform === "win32") {
        execFile("explorer", [execDir]);
      } else if (process.platform === "darwin") {
        execFile("open", [execDir]);
      } else {
        execFile("xdg-open", [execDir]);
      }
      return { success: true, path: execDir };
    }

    try {
      if (process.platform === "win32") {
        execFile("explorer", [logDir]);
      } else if (process.platform === "darwin") {
        execFile("open", [logDir]);
      } else {
        execFile("xdg-open", [logDir]);
      }
      return { success: true, path: logDir };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
