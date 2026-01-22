import { describe, it, expect, vi } from "vitest";

vi.mock("electron-store", () => ({
  default: class {
    private store: Record<string, unknown>;
    constructor(opts: { defaults: Record<string, unknown> }) {
      this.store = { ...(opts.defaults || {}) };
    }
    get(key: string, fallback?: unknown) {
      return this.store[key] ?? fallback;
    }
    set(key: string, value: unknown) {
      this.store[key] = value;
    }
  }
}));

import { VastConfigManager } from "../src/main/VastConfigManager";

describe("VastConfigManager", () => {
  it("returns defaults and saves config", () => {
    const manager = new VastConfigManager();
    const initial = manager.getConfig();

    expect(initial.apiKey).toBe("");
    expect(initial.costLimitUsd).toBe(0);

    manager.saveConfig({ apiKey: "key", costLimitUsd: 10, autoStopOnLimit: true });
    const updated = manager.getConfig();

    expect(updated.apiKey).toBe("key");
    expect(updated.costLimitUsd).toBe(10);
    expect(updated.autoStopOnLimit).toBe(true);
  });
});
