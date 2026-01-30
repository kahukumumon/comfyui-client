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
const DISK_SIZE = 100; // GB
const DEFAULT_REMOTE_DIR = "/notebooks";

export class InstanceManager extends EventEmitter {
  private client: VastAPIClient;
  private sshManager: SSHManager;
  private options: InstanceManagerOptions;
  private logger?: AppLogger;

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
    return this.client.listInstances();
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
      onstart: "",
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
    this.emit("instance-started", result);
    return result;
  }

  async stopInstance(instanceId: number): Promise<void> {
    await this.client.stopInstance(instanceId);
    this.emit("instance-stopped", { id: instanceId });
  }

  async destroyInstance(instanceId: number): Promise<void> {
    await this.client.destroyInstance(instanceId);
    this.emit("instance-destroyed", { id: instanceId });
  }

  async setupInstance(instance: VastInstance, sshConfig: { host: string; port: number; username: string; privateKey: string }): Promise<void> {
    let lastError: Error | null = null;
    
    // 最初は指定されたポートで試す
    try {
      await this.sshManager.connect({
        host: sshConfig.host,
        port: sshConfig.port,
        username: sshConfig.username,
        privateKey: sshConfig.privateKey
      });
      await this.ensureNotebooksDir();
      this.emit("ssh-connected", { id: instance.id });
      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      this.logInfo(`SSH connection failed on port ${sshConfig.port}: ${lastError.message}`);
    }
    
    // 失敗したらポート+1でリトライ
    const retryPort = sshConfig.port + 1;
    this.logInfo(`Retrying SSH connection on port ${retryPort}...`);
    try {
      await this.sshManager.connect({
        host: sshConfig.host,
        port: retryPort,
        username: sshConfig.username,
        privateKey: sshConfig.privateKey
      });
      await this.ensureNotebooksDir();
      this.emit("ssh-connected", { id: instance.id });
      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      this.logInfo(`SSH connection failed on port ${retryPort}: ${lastError.message}`);
    }
    
    // 両方失敗したらエラーを投げる
    throw new Error(`SSH connection failed on both port ${sshConfig.port} and ${sshConfig.port + 1}: ${lastError?.message}`);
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

      const sshUploadDir = options.sshUploadDir?.trim() ?? "";
      if (sshUploadDir) {
        if (fs.existsSync(sshUploadDir) && fs.statSync(sshUploadDir).isDirectory()) {
          await this.uploadDirectory(sshUploadDir, "/notebooks");
          this.logInfo(`SSH upload folder uploaded: ${sshUploadDir}`);
        } else {
          this.logWarn(`SSH upload folder missing or invalid: ${sshUploadDir}`);
        }
      }

      if (civitaiLocalPath) {
        await this.uploadFile(civitaiLocalPath, "CivitaiApiKey.txt");
        this.logInfo("CivitaiApiKey.txt uploaded");
      }

      for (const command of runCommands) {
        await this.execCommand(command);
      }
      if (runCommands.length > 0) {
        this.logInfo("Run command steps executed");
      }

      if (loraLocalPath && loraRemotePath) {
        await this.uploadFile(loraLocalPath, loraRemotePath);
        await this.execCommand(`chmod +x ${loraRemotePath}`);
        await this.execCommand(`bash ${loraRemotePath}`);
        this.logInfo(`Lora script executed on instance ${instanceId}`);
      } else {
        this.logInfo("No Lora selections; skipping Lora script");
      }

      await this.execCommand("bash -lc \"nohup ./run-comfy.sh >/tmp/comfyui_run.log 2>&1 &\"");
      await this.waitForComfyUiReady();
      this.emitInstanceReady(instance);
      this.logInfo(`ComfyUI ready and registered on instance ${instanceId}`);
    } finally {
      this.disconnect();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }

    return instance;
  }

  emitInstanceReady(instance: VastInstance): void {
    this.emit("instance-ready", instance);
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

  async execCommand(command: string): Promise<string> {
    return this.sshManager.execCommand(this.withNotebooksDir(command));
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    await this.ensureNotebooksDir();
    const targetPath = this.resolveRemotePath(localPath, remotePath);
    await this.sshManager.uploadFile(localPath, targetPath);
  }

  async uploadDirectory(localDir: string, remoteDir: string = DEFAULT_REMOTE_DIR): Promise<void> {
    const entries = await this.listFilesRecursively(localDir);
    if (entries.length === 0) {
      return;
    }
    const normalizedRemoteDir = path.posix.normalize(remoteDir);
    await this.sshManager.execCommand(`mkdir -p ${normalizedRemoteDir}`);
    for (const localPath of entries) {
      const relativePath = path.relative(localDir, localPath).split(path.sep).join(path.posix.sep);
      const remotePath = path.posix.join(normalizedRemoteDir, relativePath);
      const remoteParent = path.posix.dirname(remotePath);
      await this.sshManager.execCommand(`mkdir -p ${remoteParent}`);
      await this.sshManager.uploadFile(localPath, remotePath);
    }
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
}
