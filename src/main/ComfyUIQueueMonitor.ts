import { ComfyUIServerWorker } from "./ComfyUIServerWorker";
import { QueueStatus, WorkflowGraph, ExtraPngInfo } from "../shared/types";

class Mutex {
  private current: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const start = this.current;
    let release!: () => void;
    this.current = new Promise<void>((resolve) => {
      release = resolve;
    });
    await start;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export class ComfyUIQueueMonitor {
  private workers: ComfyUIServerWorker[];
  private mutex = new Mutex();

  constructor(workers: ComfyUIServerWorker[]) {
    this.workers = workers;
  }

  async getStatuses(): Promise<Record<string, QueueStatus>> {
    return this.mutex.runExclusive(() => {
      const statuses: Record<string, QueueStatus> = {};
      for (const worker of this.workers) {
        statuses[worker.serverId] = worker.getStatus();
      }
      return statuses;
    });
  }

  async findAvailableServer(): Promise<ComfyUIServerWorker | null> {
    return this.mutex.runExclusive(() => {
      for (const worker of this.workers) {
        const status = worker.getStatus();
        if (status.pending === 0 && status.running <= 1) {
          return worker;
        }
      }
      return null;
    });
  }

  async submitToServer(
    worker: ComfyUIServerWorker,
    workflow: WorkflowGraph,
    extraPngInfo?: ExtraPngInfo
  ): Promise<string> {
    const payload: Record<string, unknown> = {
      prompt: workflow,
      client_id: worker.clientId
    };

    if (extraPngInfo && Object.keys(extraPngInfo).length > 0) {
      payload.extra_data = { extra_pnginfo: extraPngInfo };
    }

    const response = await worker.api.post("/prompt", payload);
    const promptId = response.data?.prompt_id as string;

    await this.mutex.runExclusive(() => {
      worker.bumpRunningIfIdle();
      return Promise.resolve();
    });

    return promptId;
  }
}
