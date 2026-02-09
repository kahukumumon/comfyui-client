import fs from "fs";
import path from "path";
import os from "os";
import { describe, it, expect } from "vitest";
import { ComfyUIConfigManager } from "../src/main/ComfyUIConfigManager";
import { Config } from "../src/shared/types";

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-client-"));

const makeConfig = (): Config => ({
  input_dir: "C:/images",
  workflow: "C:/workflow.json",
  loop: 2,
  servers: [{ id: "s1", url: "http://localhost:8188" }]
});

describe("ComfyUIConfigManager", () => {
  it("loads and saves config", () => {
    const dir = makeTempDir();
    const configPath = path.join(dir, "config.json");
    const manager = new ComfyUIConfigManager(configPath);
    const config = makeConfig();

    manager.saveConfig(config);
    const loaded = manager.loadConfig();

    expect(loaded).toEqual(config);
  });

  it("updates config partially", () => {
    const dir = makeTempDir();
    const configPath = path.join(dir, "config.json");
    const manager = new ComfyUIConfigManager(configPath);
    manager.saveConfig(makeConfig());

    const updated = manager.updateConfig({ loop: 5 });
    expect(updated.loop).toBe(5);
    expect(updated.input_dir).toBe("C:/images");
  });

  it("normalizes server URL trailing slash on save", () => {
    const dir = makeTempDir();
    const configPath = path.join(dir, "config.json");
    const manager = new ComfyUIConfigManager(configPath);
    const config = makeConfig();
    config.servers = [{ id: "s1", url: "https://example.com/" }];

    manager.saveConfig(config);
    const loaded = manager.loadConfig();

    expect(loaded.servers[0].url).toBe("https://example.com");
  });

  it("rejects invalid config", () => {
    const dir = makeTempDir();
    const configPath = path.join(dir, "config.json");
    const manager = new ComfyUIConfigManager(configPath);
    const badConfig = {
      input_dir: "",
      workflow: "",
      loop: 0,
      servers: []
    } as Config;

    expect(() => manager.saveConfig(badConfig)).toThrow("input_dir must be a string");
  });
});
