import { describe, it, expect, vi } from "vitest";

const { axiosCreate } = vi.hoisted(() => ({
  axiosCreate: vi.fn()
}));

vi.mock("axios", () => ({
  __esModule: true,
  default: { create: axiosCreate },
  create: axiosCreate
}));

import { ComfyUIServerWorker } from "../src/main/ComfyUIServerWorker";

describe("ComfyUIServerWorker", () => {
  it("updates queue status from server", async () => {
    const get = vi.fn().mockResolvedValue({ data: { queue_pending: [1], queue_running: [2, 3] } });
    axiosCreate.mockReturnValue({ get });

    const worker = new ComfyUIServerWorker("s1", "http://localhost:8188");
    const statusListener = vi.fn();
    worker.on("status", statusListener);

    await worker.updateQueueStatus();

    expect(worker.getStatus()).toEqual({ pending: 1, running: 2 });
    expect(statusListener).toHaveBeenCalledOnce();
  });

  it("emits error when queue fetch fails", async () => {
    const get = vi.fn().mockRejectedValue(new Error("fail"));
    axiosCreate.mockReturnValue({ get });

    const worker = new ComfyUIServerWorker("s1", "http://localhost:8188");
    const errorListener = vi.fn();
    worker.on("error", errorListener);

    await worker.updateQueueStatus();

    expect(errorListener).toHaveBeenCalledOnce();
  });

  it("bumps pending or running based on state", () => {
    const get = vi.fn().mockResolvedValue({ data: { queue_pending: [], queue_running: [] } });
    axiosCreate.mockReturnValue({ get });

    const worker = new ComfyUIServerWorker("s1", "http://localhost:8188");
    worker.bumpPending();
    expect(worker.getStatus().pending).toBeGreaterThan(0);

    worker.bumpRunningIfIdle();
    expect(worker.getStatus().running).toBeGreaterThan(0);
  });

  it("starts and stops polling", () => {
    const get = vi.fn().mockResolvedValue({ data: { queue_pending: [], queue_running: [] } });
    axiosCreate.mockReturnValue({ get });

    const worker = new ComfyUIServerWorker("s1", "http://localhost:8188");
    worker.start();
    worker.stop();

    expect(worker.getStatus()).toEqual({ pending: 100, running: 1 });
  });
});
