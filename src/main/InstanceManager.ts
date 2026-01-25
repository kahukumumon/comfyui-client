import { EventEmitter } from "events";
import { VastAPIClient } from "./VastAPIClient";
import { SSHManager } from "./SSHManager";
import { VastInstance, VastInstanceCreateResponse } from "../shared/types";

export interface InstanceManagerOptions {
  comfyUiStartCommand?: string;
  comfyUiStopCommand?: string;
}

// テンプレート情報
const TEMPLATE_ID = 325864;
const TEMPLATE_NAME = "ComfyUI";
const IMAGE = "vastai/comfy";
const TAG = "@vastai-automatic-tag";
const DISK_SIZE = 100; // GB

export class InstanceManager extends EventEmitter {
  private client: VastAPIClient;
  private sshManager: SSHManager;
  private options: InstanceManagerOptions;

  constructor(client: VastAPIClient, sshManager: SSHManager, options: InstanceManagerOptions = {}) {
    super();
    this.client = client;
    this.sshManager = sshManager;
    this.options = options;
  }

  async listInstances(): Promise<VastInstance[]> {
    return this.client.listInstances();
  }

  async startInstance(offerId: number | string, opts: Record<string, unknown> = {}): Promise<VastInstanceCreateResponse> {
    const payload = {
      template_id: TEMPLATE_ID,
      image: `${IMAGE}:${TAG}`,
      disk: DISK_SIZE,
      label: `${TEMPLATE_NAME}_Instance_${Date.now()}`,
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
    await this.sshManager.connect({
      host: sshConfig.host,
      port: sshConfig.port,
      username: sshConfig.username,
      privateKey: sshConfig.privateKey
    });
    this.emit("ssh-connected", { id: instance.id });
  }

  async startComfyUI(): Promise<void> {
    const cmd = this.options.comfyUiStartCommand ?? "cd ~/ComfyUI && ./run.sh";
    await this.sshManager.execCommand(cmd);
    this.emit("comfyui-started");
  }

  async stopComfyUI(): Promise<void> {
    const cmd = this.options.comfyUiStopCommand ?? "pkill -f ComfyUI";
    await this.sshManager.execCommand(cmd);
    this.emit("comfyui-stopped");
  }

  async execCommand(command: string): Promise<string> {
    return this.sshManager.execCommand(command);
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    await this.sshManager.uploadFile(localPath, remotePath);
  }

  disconnect(): void {
    this.sshManager.disconnect();
  }
}
