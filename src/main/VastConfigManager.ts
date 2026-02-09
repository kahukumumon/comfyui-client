import Store from "electron-store";
import { VastConfig, VastTemplateFilter } from "../shared/types";
import { ComfyUIConfigManager } from "./ComfyUIConfigManager";

export class VastConfigManager {
  private store: Store<VastConfig>;
  private comfyConfigManager: ComfyUIConfigManager;

  constructor() {
    this.store = new Store<VastConfig>({
      defaults: {
        apiKey: "",
        costLimitUsd: 0,
        autoStopOnLimit: false
      }
    });
    this.comfyConfigManager = new ComfyUIConfigManager();
  }

  getConfig(): VastConfig {
    const config = this.comfyConfigManager.loadConfig();
    return {
      apiKey: config.vast_api_key || this.store.get("apiKey", ""),
      costLimitUsd: this.store.get("costLimitUsd", 0),
      sshPublicKey: this.store.get("sshPublicKey"),
      sshPrivateKeyPath: this.store.get("sshPrivateKeyPath"),
      autoStopOnLimit: this.store.get("autoStopOnLimit"),
      searchParams: this.store.get("searchParams")
    };
  }

  saveConfig(config: VastConfig): void {
    // vast_api_keyはComfyUIConfigManager経由でconfig.jsonに保存
    const comfyConfig = this.comfyConfigManager.loadConfig();
    comfyConfig.vast_api_key = config.apiKey;
    this.comfyConfigManager.saveConfig(comfyConfig);
    
    // その他の設定は既存のstoreに保存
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
    if (config.searchParams) {
      this.store.set("searchParams", config.searchParams);
    }
  }

  getSearchParams(): VastTemplateFilter {
    return this.store.get("searchParams", {
      minCpuCores: 8,
      minCpuRam: 32,
      minInetDown: 600,
      minInetUp: 600,
      maxDphBase: 0.8,
      maxStorageCost: 0.1,
      maxInetUpCost: 1,
      maxInetDownCost: 1
    });
  }

  saveSearchParams(params: VastTemplateFilter): void {
    this.store.set("searchParams", params);
  }
}
