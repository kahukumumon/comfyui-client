import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";
import { VastAPIClient } from "./VastAPIClient";
import { SSHManager } from "./SSHManager";
import { VastInstance, VastInstanceCreateResponse } from "../shared/types";
import { AppLogger } from "./Logger";

export interface InstanceManagerOptions {
  comfyUiStartCommand?: string;
  comfyUiStopCommand?: string;
}

// テンプレート情報
const IMAGE = "vastai/comfy";
const TAG = "@vastai-automatic-tag";
const DISK_SIZE = 120; // GB
const DEFAULT_REMOTE_DIR = "/notebooks";

export class InstanceManager extends EventEmitter {
  private client: VastAPIClient;
  private sshManager: SSHManager;
  private options: InstanceManagerOptions;
  private logger?: AppLogger;
  // インスタンスステータスを管理するマップ（APIレスポンスには含まれないため）
  private instanceStatusMap: Map<number, VastInstance["instanceStatus"]> = new Map();
  private comfyUiAddressMap: Map<number, string> = new Map();

  constructor(
    client: VastAPIClient,
    sshManager: SSHManager,
    options: InstanceManagerOptions = {},
    logger?: AppLogger
  ) {
    super();
    this.client = client;
    this.sshManager = sshManager;
    this.options = options;
    this.logger = logger;
  }

  async listInstances(): Promise<VastInstance[]> {
    const instances = await this.client.listInstances();
    // 管理マップからステータスを復元
    return instances.map(instance => ({
      ...instance,
      comfyUiAddress: this.resolveComfyUiAddress(instance),
      instanceStatus: this.instanceStatusMap.get(instance.id) ?? instance.instanceStatus
    }));
  }

  async updateAllInstancesComfyUiAddresses(): Promise<VastInstance[]> {
    this.logInfo("Updating ComfyUI addresses for all instances...");
    try {
      // listInstances() で既に全インスタンスの情報を取得済みなので再利用
      const instances = await this.listInstances();
      const updatedInstances: VastInstance[] = [];
      let updatedCount = 0;
      for (const instance of instances) {
        // 取得済みのインスタンス情報を使用してアドレスを設定
        const updatedInstance = await this.setComfyUiAddress(instance);
        updatedInstances.push(updatedInstance);
        if (updatedInstance.comfyUiAddress) {
          updatedCount++;
        }
      }
      this.logInfo(`Updated ComfyUI addresses for ${updatedCount}/${instances.length} instances`);
      return updatedInstances;
    } catch (error) {
      this.logWarn(`Failed to update ComfyUI addresses: ${String(error)}`);
      return [];
    }
  }

  async waitForInstanceReady(instanceId: number, timeoutMs = 10 * 60 * 1000): Promise<VastInstance> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const instance = await this.client.getInstance(instanceId);
      if (instance?.ssh_host && instance?.ssh_port) {
        return instance;
      }
      await this.sleep(20000);
    }
    throw new Error(`Instance ${instanceId} did not become SSH ready within timeout`);
  }

  async startInstance(offerId: number | string, opts: Record<string, unknown> = {}): Promise<VastInstanceCreateResponse> {
    const payload = {
      template_id: "321555",
      client_id: "me",
      image: `${IMAGE}:${TAG}`,
      env: {
        "-p 1111:1111": "1",
        "-p 8080:8080": "1",
        "-p 8384:8384": "1",
        "-p 72299:72299": "1",
        "-p 8188:8188": "1",
        "-p 8288:8288": "1",
        COMFYUI_VERSION: "latest",
        COMFYUI_ARGS: "--disable-auto-launch --port 18188 --enable-cors-header --disable-xformers",
        COMFYUI_API_BASE: "http://localhost:18188",
        PROVISIONING_SCRIPT: "https://raw.githubusercontent.com/vast-ai/base-image/refs/heads/main/derivatives/pytorch/derivatives/comfyui/provisioning_scripts/default.sh",
        PORTAL_CONFIG: "localhost:1111:11111:/:Instance Portal|localhost:8188:18188:/:ComfyUI|localhost:8288:18288:/docs:API Wrapper|localhost:8188:18188:/:ComfyUI|localhost:8080:18080:/:Jupyter|localhost:8080:8080:/terminals/1:Jupyter Terminal|localhost:8384:18384:/:Syncthing",
        OPEN_BUTTON_PORT: "1111",
        JUPYTER_DIR: "/",
        DATA_DIRECTORY: "/notebooks/",
        OPEN_BUTTON_TOKEN: "1"
      },
      args_str: "",
      onstart: "entrypoint.sh",
      runtype: "ssh ssh_direc ssh_proxy",
      image_login: null,
      use_jupyter_lab: false,
      jupyter_dir: null,
      python_utf8: null,
      lang_utf8: null,
      disk: DISK_SIZE,
      last_known_min_bid: 0.16666666666666666,
      min_duration: 259200,
      ...opts
    };
    const result = await this.client.createInstance(offerId, payload);
    
    // インスタンス情報にステータスを設定
    if (result.instance) {
      result.instance.instanceStatus = 'preparing';
      this.instanceStatusMap.set(Number(result.instance.id), 'preparing');
      this.emit("instance-started", result);
    }
    
    return result;
  }

  async stopInstance(instanceId: number): Promise<void> {
    await this.client.stopInstance(instanceId);
    this.emit("instance-stopped", { id: instanceId });
  }

  async destroyInstance(instanceId: number): Promise<void> {
    await this.client.destroyInstance(instanceId);
    this.instanceStatusMap.delete(instanceId);
    this.comfyUiAddressMap.delete(instanceId);
    this.emit("instance-destroyed", { id: instanceId });
  }

  async setupInstance(instance: VastInstance, sshConfig: { host: string; port: number; username: string; privateKey: string }): Promise<void> {
    const MAX_RETRY_ATTEMPTS = 10; // 最大10回のリトライ（約10分）
    const INITIAL_WAIT_MS = 60 * 1000; // 最初に1分待機
    const RETRY_WAIT_MS = 60 * 1000; // リトライ間隔も1分

    this.logInfo(`Waiting ${INITIAL_WAIT_MS / 1000}s before initial SSH connection attempt...`);
    await this.sleep(INITIAL_WAIT_MS);

    let attempt = 0;
    let lastError: Error | null = null;
    while (attempt < MAX_RETRY_ATTEMPTS) {
      attempt++;
      this.logInfo(`SSH connection attempt ${attempt}/${MAX_RETRY_ATTEMPTS} for instance ${instance.id}`);

      const portsToTry = [sshConfig.port, sshConfig.port + 1];

      for (const port of portsToTry) {
        try {
          this.logInfo(`Attempting SSH connection on port ${port}...`);
          await this.sshManager.connect({
            host: sshConfig.host,
            port,
            username: sshConfig.username,
            privateKey: sshConfig.privateKey
          });
          await this.ensureNotebooksDir();
          this.emit("ssh-connected", { id: instance.id });
          this.logInfo(`SSH connection successful on port ${port}`);
          return;
        } catch (error) {
          lastError = error instanceof Error ? error : new Error(String(error));
          this.logInfo(`SSH connection failed on port ${port}: ${lastError.message}`);
        }
      }

      // 両方のポートで失敗した場合、リトライ可能なら待機して続行
      if (attempt < MAX_RETRY_ATTEMPTS) {
        this.logInfo(`Both ports failed. Waiting ${RETRY_WAIT_MS / 1000}s before retry...`);
        await this.sleep(RETRY_WAIT_MS);
      }
    }

    // SSH接続が全て失敗した場合、インスタンスを破棄
    this.logError(`SSH connection failed after ${MAX_RETRY_ATTEMPTS} attempts. Destroying instance ${instance.id}...`);
    try {
      await this.destroyInstance(instance.id);
      this.logError(`Instance ${instance.id} destroyed due to SSH connection failure`);
      // インスタンス破棄イベントを発行してUIを更新させる
      this.emit("instance-destroyed-by-ssh-failure", { id: instance.id });
    } catch (destroyError) {
      this.logError(`Failed to destroy instance ${instance.id}: ${String(destroyError)}`);
    }

    throw new Error(`SSH connection failed after ${MAX_RETRY_ATTEMPTS} attempts on ports ${sshConfig.port} and ${sshConfig.port + 1}. Instance destroyed. Last error: ${lastError?.message}`);
  }

  async runVastSetup(
    instanceId: number,
    options: {
      sshUploadDir?: string;
      civitaiApiKey?: string;
      runCommands?: string;
      loraScript?: string;
      sshUsername?: string;
      privateKey: string;
    }
  ): Promise<VastInstance> {
    this.logInfo(`runVastSetup starting for instance ${instanceId}`);
    const instance = await this.waitForInstanceReady(instanceId);
    this.logInfo(`Instance ${instanceId} is ready: ssh_host=${instance.ssh_host}, ssh_port=${instance.ssh_port}`);
    
    // ステータスをpreparingに設定
    instance.instanceStatus = 'preparing';
    this.instanceStatusMap.set(instanceId, 'preparing');
    this.emit("instance-status-changed", { id: instanceId, status: 'preparing' });
    
    const host = instance.ssh_host;
    const port = instance.ssh_port;
    if (!host || !port) {
      throw new Error(`Instance ${instanceId} is missing SSH connection info`);
    }
    this.logInfo(`SSH connection params: host=${host}, port=${port}, username=${options.sshUsername ?? "root"}`);

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-vast-"));
    const tempFiles: string[] = [];
    const civitaiApiKey = options.civitaiApiKey?.trim() ?? "";
    const loraScript = options.loraScript?.trim() ?? "";
    const runCommands = this.parseRunCommands(options.runCommands);

    let civitaiLocalPath = "";
    if (civitaiApiKey) {
      civitaiLocalPath = path.join(tempDir, "CivitaiApiKey.txt");
      fs.writeFileSync(civitaiLocalPath, civitaiApiKey, "utf-8");
      tempFiles.push(civitaiLocalPath);
    }

    let loraLocalPath = "";
    let loraRemotePath = "";
    if (loraScript) {
      loraLocalPath = path.join(tempDir, `lora_${instanceId}.sh`);
      loraRemotePath = `/notebooks/comfyui_lora_${instanceId}.sh`;
      fs.writeFileSync(loraLocalPath, loraScript, "utf-8");
      tempFiles.push(loraLocalPath);
    }

    try {
      await this.setupInstance(instance, {
        host,
        port,
        username: options.sshUsername ?? "root",
        privateKey: options.privateKey
      });

      // SSH upload directoryのアップロード（ディレクトリ作成を含む）
      const sshUploadDir = options.sshUploadDir?.trim() ?? "";
      if (sshUploadDir) {
        if (fs.existsSync(sshUploadDir) && fs.statSync(sshUploadDir).isDirectory()) {
          this.logInfo(`Uploading SSH directory: ${sshUploadDir} (${fs.readdirSync(sshUploadDir).length} items)`);
          await this.uploadDirectory(sshUploadDir, "/notebooks");
          this.logInfo(`SSH upload folder uploaded: ${sshUploadDir}`);
        } else {
          this.logWarn(`SSH upload folder missing or invalid: ${sshUploadDir}`);
        }
      }

      // Civitai APIキーのアップロード
      if (civitaiLocalPath) {
        this.logInfo(`Uploading Civitai API key...`);
        await this.uploadFile(civitaiLocalPath, "CivitaiApiKey.txt");
        this.logInfo("CivitaiApiKey.txt uploaded");
      }

      // Loraスクリプトのアップロード（コマンド実行前）
      if (loraLocalPath && loraRemotePath) {
        this.logInfo(`Uploading Lora script (${fs.statSync(loraLocalPath).size} bytes)...`);
        await this.uploadFile(loraLocalPath, loraRemotePath);
        await this.execCommand(`chmod +x ${loraRemotePath}`);
        this.logInfo(`Lora script uploaded: ${loraRemotePath}`);
      }

      // 追加コマンドの実行
      for (const command of runCommands) {
        this.logInfo(`Executing custom command: ${command.substring(0, 50)}...`);
        await this.execCommand(command);
      }
      if (runCommands.length > 0) {
        this.logInfo("Run command steps executed");
      }

      // Loraスクリプトの実行（コマンド実行後）
      if (loraLocalPath && loraRemotePath) {
        this.logInfo(`Executing Lora script...`);
        await this.execCommand(`bash ${loraRemotePath}`);
        this.logInfo(`Lora script executed on instance ${instanceId}`);
      } else {
        this.logInfo("No Lora selections; skipping Lora script execution");
      }

      // ComfyUIの起動
      this.logInfo(`Starting ComfyUI...`);
      await this.execCommand("bash -lc \"nohup ./run-comfy.sh >/tmp/comfyui_run.log 2>&1 &\"");
      await this.waitForComfyUiReady();
      
      // ComfyUI起動完了後に、ポート情報が確立するのを待ってアドレス設定
      // 既にwaitForInstanceReadyで取得済みのinstanceを渡す（ポート情報なければ再取得）
      const finalInstance = await this.setComfyUiAddressWithRetry(instance);
      if (finalInstance) {
        // ステータスをreadyに設定
        finalInstance.instanceStatus = 'ready';
        this.instanceStatusMap.set(instanceId, 'ready');
        this.emitInstanceReady(finalInstance);
        this.emit("instance-status-changed", { id: instanceId, status: 'ready' });
        this.logInfo(`ComfyUI ready and registered on instance ${instanceId}. Address: ${finalInstance.comfyUiAddress}`);
      } else {
        this.logWarn(`ComfyUI ready but address not set for instance ${instanceId}`);
        this.emitInstanceReady(instance);
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logError(`Vast setup failed for instance ${instanceId}: ${errorMsg}`);
      // ステータスをerrorに設定
      this.instanceStatusMap.set(instanceId, 'error');
      this.emit("instance-status-changed", { id: instanceId, status: 'error' });
      throw error;
    } finally {
      this.disconnect();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }

    return instance;
  }

  async prepareComfyUiServer(instanceId: number, timeoutMs = 10 * 60 * 1000): Promise<VastInstance> {
    this.logInfo(`prepareComfyUiServer starting for instance ${instanceId}`);
    this.instanceStatusMap.set(instanceId, "preparing");
    this.emit("instance-status-changed", { id: instanceId, status: "preparing" });

    const intervalMs = 10000;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      const instance = await this.client.getInstance(instanceId);
      instance.instanceStatus = this.instanceStatusMap.get(instanceId) ?? instance.instanceStatus;

      const publicIp = instance.public_ip;
      const port8080 = instance.ports?.["8080/tcp"]?.[0]?.HostPort;
      if (publicIp && port8080) {
        instance.comfyUiAddress = `http://${publicIp}:${port8080}`;
        this.logInfo(`Instance ${instance.id}: ComfyUI address set to ${instance.comfyUiAddress}`);
        this.instanceStatusMap.set(instanceId, "ready");
        instance.instanceStatus = "ready";
        this.emit("instance-status-changed", { id: instanceId, status: "ready" });
        this.emitInstanceReady(instance);
        return instance;
      }

      this.logInfo(
        `Instance ${instanceId}: waiting for ComfyUI endpoint info (public_ip=${publicIp ?? "-"}, port=${port8080 ?? "-"})`
      );
      await this.sleep(intervalMs);
    }

    this.instanceStatusMap.set(instanceId, "error");
    this.emit("instance-status-changed", { id: instanceId, status: "error" });
    throw new Error(`Instance ${instanceId} did not expose ComfyUI endpoint within timeout`);
  }

  emitInstanceReady(instance: VastInstance): void {
    this.emit("instance-ready", instance);
  }

  async setComfyUiAddress(instance: VastInstance): Promise<VastInstance> {
    const publicIp = instance.public_ip;
    const port8080 = instance.ports?.["8080/tcp"]?.[0]?.HostPort;
    
    if (!publicIp) {
      this.logWarn(`Instance ${instance.id}: public_ip not found, cannot set ComfyUI address`);
      return instance;
    }
    if (!port8080) {
      this.logWarn(`Instance ${instance.id}: ports.8080/tcp not found, cannot set ComfyUI address`);
      return instance;
    }

    instance.comfyUiAddress = `http://${publicIp}:${port8080}`;
    this.comfyUiAddressMap.set(instance.id, instance.comfyUiAddress);
    this.logInfo(`Instance ${instance.id}: ComfyUI address set to ${instance.comfyUiAddress}`);
    return instance;
  }

  async setComfyUiAddressWithRetry(instanceOrId: VastInstance | number, maxRetries = 5, retryDelayMs = 5000): Promise<VastInstance | null> {
    let instance: VastInstance | null = null;
    let instanceId: number;

    // 引数の型を判定
    if (typeof instanceOrId === 'number') {
      instanceId = instanceOrId;
    } else {
      instance = instanceOrId;
      instanceId = instance.id;
    }

    for (let i = 0; i < maxRetries; i++) {
      // instanceが渡されていない、または2回目以降のリトライの場合はAPIを呼ぶ
      if (!instance) {
        instance = await this.client.getInstance(instanceId);
      }
      // 管理マップからステータスを復元
      instance.instanceStatus = this.instanceStatusMap.get(instanceId) ?? instance.instanceStatus;
      
      const publicIp = instance.public_ip;
      const port8080 = instance.ports?.["8080/tcp"]?.[0]?.HostPort;
      
      if (publicIp && port8080) {
        instance.comfyUiAddress = `http://${publicIp}:${port8080}`;
        this.comfyUiAddressMap.set(instance.id, instance.comfyUiAddress);
        this.logInfo(`Instance ${instance.id}: ComfyUI address set to ${instance.comfyUiAddress}`);
        return instance;
      }
      
      this.logInfo(`Instance ${instanceId}: Waiting for port info... (${i + 1}/${maxRetries})`);
      await this.sleep(retryDelayMs);
      // 次のループで再度APIを呼ぶため、instanceをクリア
      instance = null;
    }
    
    this.logWarn(`Instance ${instanceId}: ports.8080/tcp not found after ${maxRetries} retries`);
    return null;
  }

  async startComfyUI(): Promise<void> {
    const cmd = this.options.comfyUiStartCommand ?? "./run-comfy.sh";
    await this.execCommand(cmd);
    this.emit("comfyui-started");
  }

  async stopComfyUI(): Promise<void> {
    const cmd = this.options.comfyUiStopCommand ?? "pkill -f ComfyUI";
    await this.execCommand(cmd);
    this.emit("comfyui-stopped");
  }

  async runUpscaleScript(): Promise<void> {
    this.logInfo("Killing ComfyUI process before upscale...");
    try {
      await this.execCommand("kill $(ps aux | grep '[p]ython main.py --listen 0.0.0.0 --port 8080' | awk '{print $2}')");
      this.logInfo("ComfyUI process killed");
    } catch (error) {
      this.logWarn(`Failed to kill ComfyUI process (may not be running): ${String(error)}`);
    }

    this.logInfo("Starting upscale script in /notebooks: ./upscale.sh wan22/Output output");
    try {
      await this.execCommand("chmod +x upscale.sh && ./upscale.sh wan22/Output output");
      this.logInfo("Upscale script completed successfully");
    } catch (error) {
      this.logWarn(`Upscale script execution failed: ${String(error)}`);
      throw error;
    }
  }

  private async downloadUpscaledMp4Snapshot(
    localOutputDir: string,
    options: { includeLatest: boolean; downloadedSet?: Set<string> }
  ): Promise<{ found: number; downloaded: number; skipped: number; latestExcluded: boolean }> {
    const remoteOutputDir = "output";
    const includeLatest = options.includeLatest;
    const downloadedSet = options.downloadedSet;

    const findResult = await this.execCommand(
      "find output -type f \\( -iname '*.mp4' \\) -printf '%T@\\t%p\\n'"
    );
    const candidates = findResult
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => {
        const sepIndex = line.indexOf("\t");
        if (sepIndex < 0) {
          return null;
        }
        const mtimeRaw = line.slice(0, sepIndex);
        const remotePath = line.slice(sepIndex + 1).trim();
        const mtime = Number(mtimeRaw);
        if (!remotePath || Number.isNaN(mtime)) {
          return null;
        }
        return { remotePath, mtime };
      })
      .filter((item): item is { remotePath: string; mtime: number } => item !== null)
      .sort((a, b) => a.mtime - b.mtime);

    if (candidates.length === 0) {
      return { found: 0, downloaded: 0, skipped: 0, latestExcluded: false };
    }

    const latestRemotePath = candidates[candidates.length - 1].remotePath;
    const targets = includeLatest
      ? candidates
      : candidates.filter((item) => item.remotePath !== latestRemotePath);

    let downloaded = 0;
    let skipped = 0;
    for (const target of targets) {
      const normalizedRemotePath = path.posix.normalize(target.remotePath);
      const relativePath = path.posix.relative(remoteOutputDir, normalizedRemotePath);
      if (!relativePath || relativePath.startsWith("..")) {
        skipped += 1;
        continue;
      }

      if (downloadedSet?.has(normalizedRemotePath)) {
        skipped += 1;
        continue;
      }

      const localPath = path.join(localOutputDir, ...relativePath.split("/"));
      if (fs.existsSync(localPath)) {
        downloadedSet?.add(normalizedRemotePath);
        skipped += 1;
        continue;
      }

      const remoteAbsolutePath = path.posix.join("/notebooks", normalizedRemotePath);
      await this.sshManager.downloadFile(remoteAbsolutePath, localPath);
      downloadedSet?.add(normalizedRemotePath);
      downloaded += 1;
    }

    return {
      found: candidates.length,
      downloaded,
      skipped,
      latestExcluded: !includeLatest && candidates.length > 0
    };
  }

  private async monitorUpscaleOutputAndDownload(
    localOutputDir: string,
    upscalePromise: Promise<void>,
    intervalMs = 5 * 60 * 1000
  ): Promise<void> {
    const downloadedSet = new Set<string>();

    while (true) {
      try {
        const snapshot = await this.downloadUpscaledMp4Snapshot(localOutputDir, {
          includeLatest: false,
          downloadedSet
        });
        this.logInfo(
          `[upscale-monitor] snapshot: found=${snapshot.found}, downloaded=${snapshot.downloaded}, skipped=${snapshot.skipped}, latestExcluded=${snapshot.latestExcluded}`
        );
      } catch (error) {
        this.logWarn(`[upscale-monitor] periodic download failed: ${String(error)}`);
      }

      const marker = await Promise.race([
        upscalePromise.then(() => "done").catch(() => "done"),
        this.sleep(intervalMs).then(() => "tick")
      ]);

      if (marker === "done") {
        break;
      }
    }

    const finalSnapshot = await this.downloadUpscaledMp4Snapshot(localOutputDir, {
      includeLatest: true,
      downloadedSet
    });
    this.logInfo(
      `[upscale-monitor] final snapshot: found=${finalSnapshot.found}, downloaded=${finalSnapshot.downloaded}, skipped=${finalSnapshot.skipped}, latestExcluded=${finalSnapshot.latestExcluded}`
    );
  }

  async downloadOutputFiles(localOutputDir: string): Promise<void> {
    this.logInfo(`Downloading output files from /notebooks/output to ${localOutputDir}`);
    try {
      await this.sshManager.downloadDirectory("/notebooks/output", localOutputDir);
      this.logInfo(`Output files downloaded successfully to ${localOutputDir}`);
    } catch (error) {
      this.logWarn(`Output download failed: ${String(error)}`);
      throw error;
    }
  }

  async downloadMissingBeforeUpscaleMp4Files(
    localOutputDir: string,
    options: { remoteOutputDir?: string; localScopeDir?: string } = {}
  ): Promise<{ found: number; downloaded: number; skipped: number }> {
    const remoteOutputDir = (options.remoteOutputDir ?? "wan22/Output").trim() || "wan22/Output";
    const localScopeDir = (options.localScopeDir ?? "").trim();
    const localBeforeUpscaleBaseDir = path.join(localOutputDir, "before_upscale");
    const localBeforeUpscaleDir = localScopeDir
      ? path.join(localBeforeUpscaleBaseDir, localScopeDir)
      : localBeforeUpscaleBaseDir;
    this.logInfo(`Syncing before-upscale mp4 files from /notebooks/${remoteOutputDir} to ${localBeforeUpscaleDir}`);

    try {
      const escapedRemoteOutputDir = remoteOutputDir.replace(/'/g, "'\"'\"'");
      const findResult = await this.execCommand(
        `find '${escapedRemoteOutputDir}' -type f -path '${escapedRemoteOutputDir}/*/*.mp4' -print0`
      );
      const remotePaths = findResult
        .split("\0")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);

      if (remotePaths.length === 0) {
        this.logInfo(`No before-upscale mp4 files found in /notebooks/${remoteOutputDir}`);
        return { found: 0, downloaded: 0, skipped: 0 };
      }

      let downloaded = 0;
      let skipped = 0;
      for (const remotePath of remotePaths) {
        const normalizedRemotePath = path.posix.normalize(remotePath);
        const relativePath = path.posix.relative(remoteOutputDir, normalizedRemotePath);
        if (!relativePath || relativePath.startsWith("..")) {
          this.logWarn(`Skip invalid before-upscale path: ${remotePath}`);
          skipped += 1;
          continue;
        }

        const localPath = path.join(localBeforeUpscaleDir, ...relativePath.split("/"));
        if (fs.existsSync(localPath)) {
          skipped += 1;
          continue;
        }

        const remoteAbsolutePath = path.posix.join("/notebooks", normalizedRemotePath);
        await this.sshManager.downloadFile(remoteAbsolutePath, localPath);
        downloaded += 1;
      }

      this.logInfo(
        `Before-upscale mp4 sync completed (found=${remotePaths.length}, downloaded=${downloaded}, skipped=${skipped})`
      );
      return { found: remotePaths.length, downloaded, skipped };
    } catch (error) {
      this.logWarn(`Before-upscale mp4 sync failed: ${String(error)}`);
      throw error;
    }
  }

  async connectAndRunUpscaleWorkflow(
    instanceId: number,
    sshConfig: { host: string; port: number; username: string; privateKey: string },
    localOutputDir?: string
  ): Promise<void> {
    this.logInfo(`[${instanceId}] Starting upscale workflow...`);
    try {
      // SSH接続
      this.logInfo(`[${instanceId}] Connecting to ${sshConfig.host}:${sshConfig.port}...`);
      await this.sshManager.connect(sshConfig);
      this.logInfo(`[${instanceId}] Connected successfully`);

      // upscaleスクリプト実行 + 実行中の5分間隔ダウンロード（最新ファイルは除外）
      const upscalePromise = this.runUpscaleScript();
      if (localOutputDir) {
        await this.monitorUpscaleOutputAndDownload(localOutputDir, upscalePromise);
      }
      await upscalePromise;

      // ファイルダウンロード
      if (localOutputDir) {
        this.logInfo(`[${instanceId}] Downloading output files to ${localOutputDir}...`);
        await this.downloadOutputFiles(localOutputDir);
        this.logInfo(`[${instanceId}] Output files downloaded successfully`);
      } else {
        this.logWarn(`[${instanceId}] No output directory specified, skipping download`);
      }

      // 切断
      this.disconnect();
      this.logInfo(`[${instanceId}] Upscale workflow completed`);
    } catch (error) {
      this.logError(`[${instanceId}] Upscale workflow failed: ${String(error)}`);
      this.disconnect();
      throw error;
    }
  }

  async execCommand(command: string): Promise<string> {
    return this.sshManager.execCommand(this.withNotebooksDir(command));
  }

  async connect(sshConfig: { host: string; port: number; username: string; privateKey: string }): Promise<void> {
    await this.sshManager.connect(sshConfig);
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    // ディレクトリ作成は呼び出し元の責任で行うため、ここでは行わない
    // （チャネル使用量削減のため）
    const targetPath = this.resolveRemotePath(localPath, remotePath);
    await this.sshManager.uploadFile(localPath, targetPath);
  }

  async uploadDirectory(localDir: string, remoteDir: string = DEFAULT_REMOTE_DIR): Promise<void> {
    const entries = await this.listFilesRecursively(localDir);
    if (entries.length === 0) {
      return;
    }
    
    const normalizedRemoteDir = path.posix.normalize(remoteDir);
    
    // チャネル使用量を削減するため、まず全ディレクトリパスを収集
    const remoteDirs = new Set<string>([normalizedRemoteDir]);
    const uploadTasks: Array<{ local: string; remote: string }> = [];
    
    for (const localPath of entries) {
      const relativePath = path.relative(localDir, localPath).split(path.sep).join(path.posix.sep);
      const remotePath = path.posix.join(normalizedRemoteDir, relativePath);
      const remoteParent = path.posix.dirname(remotePath);
      
      remoteDirs.add(remoteParent);
      uploadTasks.push({ local: localPath, remote: remotePath });
    }
    
    // 全ディレクトリを一度に作成（チャネル1回のみ）
    this.logInfo(`Creating ${remoteDirs.size} directories with 1 command...`);
    const dirsArray = Array.from(remoteDirs);
    const mkdirCommand = `mkdir -p ${dirsArray.join(" ")}`;
    await this.sshManager.execCommand(mkdirCommand);
    
    // 全ファイルをバッチアップロード（1つのSFTPセッションを使い回す）
    this.logInfo(`Uploading ${uploadTasks.length} files in batch mode...`);
    await this.sshManager.uploadBatch(uploadTasks);
    this.logInfo(`Batch upload completed for ${uploadTasks.length} files`);
  }

  disconnect(): void {
    this.sshManager.disconnect();
  }

  private async ensureNotebooksDir(): Promise<void> {
    await this.sshManager.execCommand(`mkdir -p ${DEFAULT_REMOTE_DIR}`);
  }

  private withNotebooksDir(command: string): string {
    const trimmed = command.trim();
    if (!trimmed) {
      return `cd ${DEFAULT_REMOTE_DIR}`;
    }
    return `cd ${DEFAULT_REMOTE_DIR} && ${command}`;
  }

  private resolveRemotePath(localPath: string, remotePath: string): string {
    const baseName = path.posix.basename(remotePath || localPath);
    return path.posix.join(DEFAULT_REMOTE_DIR, baseName);
  }

  private parseRunCommands(raw?: string): string[] {
    if (!raw) {
      return [];
    }
    return raw
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  private async waitForComfyUiReady(timeoutMs = 10 * 60 * 1000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        await this.execCommand("bash -lc \"grep -q 'http://0.0.0.0:18188' /tmp/comfyui_run.log\"");
        return;
      } catch {
        await this.sleep(20000);
      }
    }
    throw new Error("ComfyUI did not report http://0.0.0.0:18188 within timeout");
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private logInfo(message: string): void {
    this.logger?.info(message);
  }

  private logWarn(message: string): void {
    this.logger?.warn(message);
  }

  private logError(message: string): void {
    this.logger?.error(message);
  }

  private async listFilesRecursively(dir: string): Promise<string[]> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    const results: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...(await this.listFilesRecursively(fullPath)));
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
    return results;
  }

  private resolveComfyUiAddress(instance: VastInstance): string | undefined {
    const publicIp = instance.public_ip;
    const port8080 = instance.ports?.["8080/tcp"]?.[0]?.HostPort;

    if (publicIp && port8080) {
      const address = `http://${publicIp}:${port8080}`;
      this.comfyUiAddressMap.set(instance.id, address);
      return address;
    }

    return instance.comfyUiAddress ?? this.comfyUiAddressMap.get(instance.id);
  }
}
