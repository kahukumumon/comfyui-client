import { EventEmitter } from "events";
import { VastAPIClient } from "./VastAPIClient";
import { SSHManager } from "./SSHManager";
import { VastInstance } from "../shared/types";

export interface InstanceManagerOptions {
  comfyUiStartCommand?: string;
  comfyUiStopCommand?: string;
}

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

  async startInstance(templateId: number | string, opts: Record<string, unknown> = {}): Promise<VastInstance> {
    const instance = await this.client.createInstance(templateId, opts);
    this.emit("instance-started", instance);
    return instance;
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
}
