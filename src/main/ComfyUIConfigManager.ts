import fs from "fs";
import path from "path";
import { Config } from "../shared/types";

export class ComfyUIConfigManager {
  private configPath: string;

  constructor(configPath?: string) {
    this.configPath = configPath ?? path.resolve("config.json");
  }

  getConfigPath(): string {
    return this.configPath;
  }

  loadConfig(): Config {
    const raw = fs.readFileSync(this.configPath, "utf-8");
    const parsed = JSON.parse(raw) as Config;
    this.validateConfig(parsed);
    return parsed;
  }

  saveConfig(config: Config): void {
    const normalized = this.normalizeConfig(config);
    this.validateConfig(normalized);
    fs.writeFileSync(this.configPath, JSON.stringify(normalized, null, 2), "utf-8");
  }

  updateConfig(partial: Partial<Config>): Config {
    const current = this.loadConfig();
    const merged = { ...current, ...partial } as Config;
    this.saveConfig(merged);
    return merged;
  }

  private validateConfig(config: Config): void {
    if (!config.input_dir || typeof config.input_dir !== "string") {
      throw new Error("input_dir must be a string");
    }
    if (!config.workflow || typeof config.workflow !== "string") {
      throw new Error("workflow must be a string");
    }
    if (!Number.isInteger(config.loop) || config.loop < 1) {
      throw new Error("loop must be an integer >= 1");
    }
    if (!Array.isArray(config.servers)) {
      throw new Error("servers must be an array");
    }
    for (const server of config.servers) {
      if (!server.id || typeof server.id !== "string") {
        throw new Error("server.id must be a string");
      }
      if (!server.url || typeof server.url !== "string") {
        throw new Error("server.url must be a string");
      }
    }
    if (config.lora_selections !== undefined) {
      if (!Array.isArray(config.lora_selections)) {
        throw new Error("lora_selections must be an array");
      }
      for (const entry of config.lora_selections) {
        if (typeof entry !== "string") {
          throw new Error("lora_selections entries must be strings");
        }
      }
    }
    if (config.ssh_upload_dir !== undefined && typeof config.ssh_upload_dir !== "string") {
      throw new Error("ssh_upload_dir must be a string");
    }
    if (config.lora_command !== undefined && typeof config.lora_command !== "string") {
      throw new Error("lora_command must be a string");
    }
    if (config.civitai_api_key !== undefined && typeof config.civitai_api_key !== "string") {
      throw new Error("civitai_api_key must be a string");
    }
    if (config.vast_api_key !== undefined && typeof config.vast_api_key !== "string") {
      throw new Error("vast_api_key must be a string");
    }
  }

  private normalizeConfig(config: Config): Config {
    return {
      ...config,
      servers: config.servers.map((server) => ({
        ...server,
        url: this.normalizeServerUrl(server.url)
      }))
    };
  }

  private normalizeServerUrl(url: string): string {
    return url.trim().replace(/\/+$/u, "");
  }
}
