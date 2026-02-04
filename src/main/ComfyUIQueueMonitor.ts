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
  private workers: ComfyUIServerWorker[] = [];
  private mutex = new Mutex();
  private logger?: { debug: (msg: string) => void; info: (msg: string) => void; error: (msg: string) => void };

  constructor(workers: ComfyUIServerWorker[] = [], logger?: { debug: (msg: string) => void; info: (msg: string) => void; error: (msg: string) => void }) {
    this.workers = [...workers];
    this.logger = logger;
  }

  addWorker(worker: ComfyUIServerWorker): void {
    this.workers.push(worker);
  }

  removeWorker(serverId: string): void {
    this.workers = this.workers.filter((w) => w.serverId !== serverId);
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
        // 実行中<=1 && 待機中<1の時のみタスク発行可能
        if (status.running <= 1 && status.pending < 1) {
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

    this.logger?.debug(
      `[${worker.serverId}] タスク発行開始: URL=${worker.url}, ` +
      `clientId=${worker.clientId}, ` +
      `extra_pnginfo=${extraPngInfo ? 'あり' : 'なし'}`
    );

    // DEBUG: タスク発行前のworker状態をログ
    const statusBefore = worker.getStatus();
    this.logger?.info(
      `[${worker.serverId}] タスク発行前の状態: pending=${statusBefore.pending}, running=${statusBefore.running}`
    );

    try {
      const response = await worker.api.post("/prompt", payload);
      const promptId = response.data?.prompt_id as string;
      
      this.logger?.debug(
        `[${worker.serverId}] タスク発行成功: ` +
        `promptId=${promptId}, ` +
        `status=${response.status}, ` +
        `responseData=${JSON.stringify(response.data).substring(0, 200)}`
      );

      await this.mutex.runExclusive(() => {
        // DEBUG: bumpRunningIfIdle呼び出し前の状態をログ
        const statusBeforeBump = worker.getStatus();
        worker.bumpRunningIfIdle();
        const statusAfterBump = worker.getStatus();
        this.logger?.info(
          `[${worker.serverId}] bumpRunningIfIdle: ${JSON.stringify(statusBeforeBump)} -> ${JSON.stringify(statusAfterBump)}`
        );
        return Promise.resolve();
      });

      return promptId;
    } catch (error) {
      // AxiosErrorから詳細情報を抽出
      let errorDetails = String(error);
      let responseStatus = '';
      let responseData = '';
      
      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { status?: number; data?: unknown }; request?: unknown };
        if (axiosError.response?.status) {
          responseStatus = `status=${axiosError.response.status}`;
        }
        if (axiosError.response?.data) {
          responseData = `response=${JSON.stringify(axiosError.response.data).substring(0, 500)}`;
        }
      }
      
      this.logger?.error(
        `[${worker.serverId}] タスク発行失敗: ${errorDetails} ` +
        `${responseStatus} ${responseData} ` +
        `url=${worker.url}/prompt ` +
        `payload_size=${JSON.stringify(payload).length}bytes`
      );
      throw error;
    }
  }
}
