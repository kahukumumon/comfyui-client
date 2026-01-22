import { describe, it, expect, vi } from "vitest";
import { ComfyUIQueueMonitor } from "../src/main/ComfyUIQueueMonitor";

class FakeWorker {
  serverId: string;
  clientId: string;
  api: { post: ReturnType<typeof vi.fn> };
  private status: { pending: number; running: number };
  bumpCalled = false;

  constructor(id: string, pending: number, running: number) {
    this.serverId = id;
    this.clientId = `client-${id}`;
    this.status = { pending, running };
    this.api = { post: vi.fn().mockResolvedValue({ data: { prompt_id: `prompt-${id}` } }) };
  }

  getStatus() {
    return { ...this.status };
  }

  bumpRunningIfIdle() {
    this.bumpCalled = true;
  }
}

describe("ComfyUIQueueMonitor", () => {
  it("finds an available server", async () => {
    const w1 = new FakeWorker("a", 1, 2);
    const w2 = new FakeWorker("b", 0, 1);
    const monitor = new ComfyUIQueueMonitor([w1 as any, w2 as any]);

    const available = await monitor.findAvailableServer();
    expect(available?.serverId).toBe("b");
  });

  it("returns worker statuses", async () => {
    const w1 = new FakeWorker("a", 2, 0);
    const w2 = new FakeWorker("b", 0, 1);
    const monitor = new ComfyUIQueueMonitor([w1 as any, w2 as any]);

    const statuses = await monitor.getStatuses();

    expect(statuses.a).toEqual({ pending: 2, running: 0 });
    expect(statuses.b).toEqual({ pending: 0, running: 1 });
  });

  it("submits a prompt and bumps running", async () => {
    const worker = new FakeWorker("a", 0, 0);
    const monitor = new ComfyUIQueueMonitor([worker as any]);

    const promptId = await monitor.submitToServer(worker as any, { test: {} }, { extra: "data" });

    expect(promptId).toBe("prompt-a");
    expect(worker.bumpCalled).toBe(true);
    expect(worker.api.post).toHaveBeenCalledOnce();
    const payload = worker.api.post.mock.calls[0][1];
    expect(payload).toMatchObject({
      prompt: { test: {} },
      client_id: worker.clientId,
      extra_data: { extra_pnginfo: { extra: "data" } }
    });
  });
});
