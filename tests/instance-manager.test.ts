import { describe, expect, it, vi } from "vitest";
import { InstanceManager } from "../src/main/InstanceManager";

describe("InstanceManager", () => {
  it("keeps comfyUiAddress visible after refresh", async () => {
    const listInstances = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 1,
          status: "running",
          public_ip: "1.2.3.4",
          ports: { "8080/tcp": [{ HostIp: "0.0.0.0", HostPort: "18188" }] }
        }
      ])
      .mockResolvedValueOnce([
        {
          id: 1,
          status: "running",
          public_ip: "1.2.3.4",
          ports: { "8080/tcp": [{ HostIp: "0.0.0.0", HostPort: "18188" }] }
        }
      ]);

    const manager = new InstanceManager(
      { listInstances } as never,
      {} as never
    );

    const initial = await manager.updateAllInstancesComfyUiAddresses();
    const refresh = await manager.listInstances();

    expect(initial[0]?.comfyUiAddress).toBe("http://1.2.3.4:18188");
    expect(refresh[0]?.comfyUiAddress).toBe("http://1.2.3.4:18188");
  });

  it("falls back to cached comfyUiAddress when refresh payload is incomplete", async () => {
    const listInstances = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 1,
          status: "running",
          public_ip: "1.2.3.4",
          ports: { "8080/tcp": [{ HostIp: "0.0.0.0", HostPort: "18188" }] }
        }
      ])
      .mockResolvedValueOnce([
        {
          id: 1,
          status: "running"
        }
      ]);

    const manager = new InstanceManager(
      { listInstances } as never,
      {} as never
    );

    await manager.updateAllInstancesComfyUiAddresses();
    const refresh = await manager.listInstances();

    expect(refresh[0]?.comfyUiAddress).toBe("http://1.2.3.4:18188");
  });
});
