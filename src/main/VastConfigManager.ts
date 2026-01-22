import Store from "electron-store";
import { VastConfig } from "../shared/types";

export class VastConfigManager {
  private store: Store<VastConfig>;

  constructor() {
    this.store = new Store<VastConfig>({
      defaults: {
        apiKey: "",
        costLimitUsd: 0,
        autoStopOnLimit: false
      }
    });
  }

  getConfig(): VastConfig {
    return {
      apiKey: this.store.get("apiKey", ""),
      costLimitUsd: this.store.get("costLimitUsd", 0),
      sshPublicKey: this.store.get("sshPublicKey"),
      sshPrivateKeyPath: this.store.get("sshPrivateKeyPath"),
      autoStopOnLimit: this.store.get("autoStopOnLimit")
    };
  }

  saveConfig(config: VastConfig): void {
    this.store.set("apiKey", config.apiKey);
    this.store.set("costLimitUsd", config.costLimitUsd);
    if (config.sshPublicKey) {
      this.store.set("sshPublicKey", config.sshPublicKey);
    }
    if (config.sshPrivateKeyPath) {
      this.store.set("sshPrivateKeyPath", config.sshPrivateKeyPath);
    }
    if (typeof config.autoStopOnLimit === "boolean") {
      this.store.set("autoStopOnLimit", config.autoStopOnLimit);
    }
  }
}
