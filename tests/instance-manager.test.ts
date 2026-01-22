import { describe, it, expect, vi } from "vitest";
import { InstanceManager } from "../src/main/InstanceManager";

const makeClient = () => ({
  listInstances: vi.fn().mockResolvedValue([{ id: 1 }]),
  createInstance: vi.fn().mockResolvedValue({ id: 2 }),
  stopInstance: vi.fn().mockResolvedValue(undefined),
  destroyInstance: vi.fn().mockResolvedValue(undefined)
});

const makeSsh = () => ({
  connect: vi.fn().mockResolvedValue(undefined),
  execCommand: vi.fn().mockResolvedValue("ok")
});

describe("InstanceManager", () => {
  it("starts instances and emits events", async () => {
    const client = makeClient();
    const ssh = makeSsh();
    const manager = new InstanceManager(client as any, ssh as any);
    const listener = vi.fn();
    manager.on("instance-started", listener);

    const instance = await manager.startInstance(123);

    expect(instance.id).toBe(2);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("stops and destroys instances", async () => {
    const client = makeClient();
    const ssh = makeSsh();
    const manager = new InstanceManager(client as any, ssh as any);

    await manager.stopInstance(1);
    await manager.destroyInstance(2);

    expect(client.stopInstance).toHaveBeenCalledWith(1);
    expect(client.destroyInstance).toHaveBeenCalledWith(2);
  });

  it("connects via SSH and runs commands", async () => {
    const client = makeClient();
    const ssh = makeSsh();
    const manager = new InstanceManager(client as any, ssh as any);

    await manager.setupInstance({ id: 1 } as any, {
      host: "1.2.3.4",
      port: 22,
      username: "root",
      privateKey: "key"
    });
    await manager.startComfyUI();
    await manager.stopComfyUI();

    expect(ssh.connect).toHaveBeenCalledOnce();
    expect(ssh.execCommand).toHaveBeenCalledTimes(2);
  });
});
