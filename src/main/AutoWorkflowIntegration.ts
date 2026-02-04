import { EventEmitter } from "events";
import { InstanceManager } from "./InstanceManager";
import { ComfyUIMainCoordinator } from "./ComfyUIMainCoordinator";

export class AutoWorkflowIntegration extends EventEmitter {
  private instanceManager: InstanceManager;
  private coordinator: ComfyUIMainCoordinator;

  constructor(
    instanceManager: InstanceManager,
    coordinator: ComfyUIMainCoordinator
  ) {
    super();
    this.instanceManager = instanceManager;
    this.coordinator = coordinator;
  }

  register(): void {
    // インスタンス準備完了イベント: ComfyUIサーバーをcoordinatorに追加
    this.instanceManager.on("instance-ready", (instance) => {
      if (!instance.comfyUiAddress) {
        return;
      }
      const serverId = `vast-${instance.id}`;
      this.coordinator.addServer(serverId, instance.comfyUiAddress);
      this.emit("server-added", { id: serverId, url: instance.comfyUiAddress });
    });

    // インスタンス破棄イベント: ComfyUIサーバーをcoordinatorから削除
    this.instanceManager.on("instance-destroyed", (payload) => {
      const serverId = `vast-${payload.id}`;
      this.coordinator.removeServer(serverId);
      this.emit("server-removed", { id: serverId });
    });

    this.coordinator.on("status", (status) => {
      this.emit("status", status);
    });
  }
}
