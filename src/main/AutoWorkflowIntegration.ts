import { EventEmitter } from "events";
import { ComfyUIConfigManager } from "./ComfyUIConfigManager";
import { InstanceManager } from "./InstanceManager";
import { ComfyUIMainCoordinator } from "./ComfyUIMainCoordinator";
import { ServerConfig } from "../shared/types";

export class AutoWorkflowIntegration extends EventEmitter {
  private configManager: ComfyUIConfigManager;
  private instanceManager: InstanceManager;
  private coordinator: ComfyUIMainCoordinator;

  constructor(
    configManager: ComfyUIConfigManager,
    instanceManager: InstanceManager,
    coordinator: ComfyUIMainCoordinator
  ) {
    super();
    this.configManager = configManager;
    this.instanceManager = instanceManager;
    this.coordinator = coordinator;
  }

  register(): void {
    this.instanceManager.on("instance-started", (instance) => {
      if (!instance.public_ip || !instance.ssh_port) {
        return;
      }
      const server: ServerConfig = {
        id: `vast-${instance.id}`,
        url: `http://${instance.public_ip}:8188`
      };
      const config = this.configManager.loadConfig();
      const servers = config.servers.filter((s) => s.id !== server.id);
      servers.push(server);
      this.configManager.saveConfig({ ...config, servers });
      this.emit("server-added", server);
    });

    this.instanceManager.on("instance-destroyed", (payload) => {
      const config = this.configManager.loadConfig();
      const servers = config.servers.filter((s) => s.id !== `vast-${payload.id}`);
      this.configManager.saveConfig({ ...config, servers });
      this.emit("server-removed", { id: `vast-${payload.id}` });
    });

    this.coordinator.on("status", (status) => {
      this.emit("status", status);
    });
  }
}
