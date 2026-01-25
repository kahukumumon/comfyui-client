import path from "path";
import fs from "fs";
import os from "os";
import { execFile } from "child_process";
import { app, BrowserWindow, dialog, ipcMain } from "electron";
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
import { Config, VastConfig, VastInstance } from "../shared/types";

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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, "preload.js")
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
    instanceManager = new InstanceManager(client, new SSHManager());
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
    autoIntegration = new AutoWorkflowIntegration(configManager, getInstanceManager(), coordinator);
    autoIntegration.register();
  }
  return autoIntegration;
}

function loadLoraOptions(): string[] {
  return getLoraOptions();
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function waitForInstanceReady(instanceId: number, timeoutMs = 10 * 60 * 1000): Promise<VastInstance> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const instance = await getVastClient().getInstance(instanceId);
    if (instance?.public_ip && instance?.ssh_port) {
      return instance;
    }
    await sleep(5000);
  }
  throw new Error(`Instance ${instanceId} did not become SSH ready within timeout`);
}

async function runLoraScriptOnInstance(instanceId: number): Promise<void> {
  const config = configManager.loadConfig();
  const selections = config.lora_selections ?? [];
  if (selections.length === 0) {
    logger.info("No Lora selections; skipping Lora script");
    return;
  }

  const script = buildLoraDownloadScript(selections);
  if (!script) {
    logger.info("No Lora commands matched selections; skipping Lora script");
    return;
  }

  const vastConfig = vastConfigManager.getConfig();
  if (!vastConfig.sshPrivateKeyPath) {
    throw new Error("SSH private key path is missing");
  }
  const privateKey = fs.readFileSync(vastConfig.sshPrivateKeyPath, "utf-8");
  const instance = await waitForInstanceReady(instanceId);
  const host = instance.public_ip;
  const port = instance.ssh_port;
  if (!host || !port) {
    throw new Error(`Instance ${instanceId} is missing SSH connection info`);
  }
  const manager = getInstanceManager();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-lora-"));
  const localPath = path.join(tempDir, `lora_${instanceId}.sh`);
  const remotePath = `/tmp/comfyui_lora_${instanceId}.sh`;

  fs.writeFileSync(localPath, script, "utf-8");

  try {
    await manager.setupInstance(instance, {
      host,
      port,
      username: "root",
      privateKey
    });
    await manager.uploadFile(localPath, remotePath);
    await manager.execCommand(`chmod +x ${remotePath}`);
    await manager.execCommand(`bash ${remotePath}`);
    await manager.execCommand(
      "bash -lc \"pgrep -f ComfyUI >/dev/null || (cd ~/ComfyUI && nohup ./run.sh >/tmp/comfyui_run.log 2>&1 &)\""
    );
    try {
      await manager.execCommand(
        "bash -lc \"for i in {1..60}; do curl -sf http://127.0.0.1:8188/queue >/dev/null && exit 0; sleep 5; done; exit 1\""
      );
      logger.info(`ComfyUI ready on instance ${instanceId}`);
    } catch (error) {
      logger.warn(`ComfyUI readiness check failed on instance ${instanceId}: ${String(error)}`);
    }
    logger.info(`Lora script executed on instance ${instanceId}`);
  } finally {
    manager.disconnect();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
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

app.whenReady().then(() => {
  createWindow();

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

  ipcMain.handle("vast-list-templates", async (_event, filters?: { gpuName?: string; rentable?: boolean }) => {
    const gpuName = (filters?.gpuName ?? DEFAULT_VAST_GPU).trim();
    const rentable = filters?.rentable ?? true;
    logger.info(`IPC vast-list-templates gpuName=${gpuName} rentable=${rentable}`);
    const client = getVastClient();
    return client.listTemplates({ gpuName, rentable });
  });

  ipcMain.handle("vast-list-instances", async () => {
    logger.info("IPC vast-list-instances");
    const manager = getInstanceManager();
    return manager.listInstances();
  });

  ipcMain.handle("vast-start-instance", async (_event, templateId: number | string, opts?: Record<string, unknown>) => {
    logger.info(`IPC vast-start-instance templateId=${String(templateId)}`);
    const manager = getInstanceManager();
    getAutoIntegration();
    const response = await manager.startInstance(templateId, opts ?? {});
    const instanceId = Number(response.instance?.id ?? response.new_contract ?? 0);
    if (instanceId) {
      void runLoraScriptOnInstance(instanceId).catch((error) => {
        logger.error(`Lora script failed for instance ${instanceId}: ${String(error)}`);
      });
    } else {
      logger.warn("Instance ID missing; skipping Lora script");
    }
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
    await manager.destroyInstance(instanceId);
    return { success: true };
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
