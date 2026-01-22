import { EventEmitter } from "events";
import { describe, it, expect } from "vitest";
import { AutoWorkflowIntegration } from "../src/main/AutoWorkflowIntegration";
import { Config } from "../src/shared/types";

class InMemoryConfigManager {
  private config: Config;

  constructor() {
    this.config = {
      input_dir: "C:/images",
      workflow: "C:/workflow.json",
      loop: 1,
      servers: []
    };
  }

  loadConfig(): Config {
    return { ...this.config, servers: [...this.config.servers] };
  }

  saveConfig(config: Config): void {
    this.config = { ...config, servers: [...config.servers] };
  }
}

describe("AutoWorkflowIntegration", () => {
  it("adds and removes servers on instance events", () => {
    const configManager = new InMemoryConfigManager();
    const instanceManager = new EventEmitter();
    const coordinator = new EventEmitter();
    const integration = new AutoWorkflowIntegration(configManager as any, instanceManager as any, coordinator as any);

    const added = new EventEmitter();
    integration.on("server-added", (payload) => added.emit("server-added", payload));
    integration.on("server-removed", (payload) => added.emit("server-removed", payload));

    integration.register();
    instanceManager.emit("instance-started", { id: 10, public_ip: "1.2.3.4", ssh_port: 22 });

    const afterAdd = configManager.loadConfig();
    expect(afterAdd.servers).toHaveLength(1);
    expect(afterAdd.servers[0].id).toBe("vast-10");

    instanceManager.emit("instance-destroyed", { id: 10 });
    const afterRemove = configManager.loadConfig();
    expect(afterRemove.servers).toHaveLength(0);
  });

  it("forwards coordinator status", () => {
    const configManager = new InMemoryConfigManager();
    const instanceManager = new EventEmitter();
    const coordinator = new EventEmitter();
    const integration = new AutoWorkflowIntegration(configManager as any, instanceManager as any, coordinator as any);

    let seen = false;
    integration.on("status", () => {
      seen = true;
    });

    integration.register();
    coordinator.emit("status", { serverStatus: {}, processedImages: 0 });

    expect(seen).toBe(true);
  });
});
