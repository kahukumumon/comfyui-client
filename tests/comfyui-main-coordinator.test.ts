import { EventEmitter } from "events";
import { describe, it, expect, vi } from "vitest";

let createdWorker: any;
const availableWorker = {
  serverId: "s1",
  url: "http://s1",
  clientId: "client-s1",
  api: { post: vi.fn().mockResolvedValue({ data: { prompt_id: "prompt-1" } }) },
  bumpRunningIfIdle: vi.fn()
};

const collectImages = vi.fn().mockResolvedValueOnce(["C:/images/one.png"]).mockResolvedValue([]);
const uploadImage = vi.fn().mockResolvedValue("uploaded.png");
const moveToOldFolder = vi.fn().mockResolvedValue("C:/images_old/one.png");

vi.mock("../src/main/ImageManager", () => ({
  ImageManager: class {
    collectImages = collectImages;
    uploadImage = uploadImage;
    moveToOldFolder = moveToOldFolder;
  }
}));

vi.mock("../src/main/WorkflowBuilder", () => ({
  WorkflowBuilder: class {
    constructor() {}
    build() {
      return { graph: true };
    }
  }
}));

vi.mock("../src/main/ComfyUIServerWorker", async () => {
  const { EventEmitter } = await import("events");
  return {
    ComfyUIServerWorker: class extends EventEmitter {
      serverId: string;
      url: string;
      start = vi.fn();
      stop = vi.fn();
      getStatus = vi.fn().mockReturnValue({ pending: 0, running: 0 });

      constructor(serverId: string, url: string) {
        super();
        this.serverId = serverId;
        this.url = url;
        createdWorker = this;
      }
    }
  };
});

vi.mock("../src/main/ComfyUIQueueMonitor", () => ({
  ComfyUIQueueMonitor: class {
    constructor() {}
    findAvailableServer() {
      return Promise.resolve(availableWorker as any);
    }
    submitToServer() {
      return Promise.resolve("prompt-1");
    }
  }
}));

import { ComfyUIMainCoordinator } from "../src/main/ComfyUIMainCoordinator";
import { ComfyUIConfigManager } from "../src/main/ComfyUIConfigManager";

class FakeConfigManager extends ComfyUIConfigManager {
  loadConfig() {
    return {
      input_dir: "C:/images",
      workflow: "C:/workflow.json",
      loop: 1,
      servers: [{ id: "s1", url: "http://s1" }]
    } as any;
  }
}

class FakeLogger extends EventEmitter {
  info = vi.fn();
  error = vi.fn();
  warn = vi.fn();
}

describe("ComfyUIMainCoordinator", () => {
  it("starts workers without running the loop", async () => {
    const coordinator = new ComfyUIMainCoordinator(new FakeConfigManager(), new FakeLogger() as any);
    (coordinator as any).runLoop = vi.fn();

    await coordinator.start();
    expect(createdWorker.start).toHaveBeenCalled();
  });

  it("processes a single image", async () => {
    const coordinator = new ComfyUIMainCoordinator(new FakeConfigManager(), new FakeLogger() as any);
    (coordinator as any).workflowBuilder = { build: vi.fn().mockReturnValue({ graph: true }) };
    (coordinator as any).queueMonitor = {
      findAvailableServer: vi.fn().mockResolvedValue(availableWorker),
      submitToServer: vi.fn().mockResolvedValue("prompt-1")
    };
    (coordinator as any).running = true;

    await (coordinator as any).processImage(
      {
        input_dir: "C:/images",
        workflow: "C:/workflow.json",
        loop: 1,
        servers: [{ id: "s1", url: "http://s1" }]
      },
      "C:/images/one.png"
    );

    expect(uploadImage).toHaveBeenCalled();
    expect(moveToOldFolder).toHaveBeenCalledOnce();
  });
});
