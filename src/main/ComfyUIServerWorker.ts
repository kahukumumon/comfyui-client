import { EventEmitter } from "events";
import { v4 as uuidv4 } from "uuid";
import axios, { AxiosInstance } from "axios";
import { QueueStatus } from "../shared/types";
import { QUEUE_POLL_INTERVAL_MS, HTTP_TIMEOUT_MS } from "../shared/constants";

export class ComfyUIServerWorker extends EventEmitter {
  readonly serverId: string;
  readonly url: string;
  readonly clientId: string;
  readonly api: AxiosInstance;

  private timer: NodeJS.Timeout | null = null;
  private queueStatus: QueueStatus = { pending: 100, running: 1 };

  constructor(serverId: string, url: string) {
    super();
    this.serverId = serverId;
    this.url = url;
    this.clientId = uuidv4();
    this.api = axios.create({
      baseURL: url,
      timeout: HTTP_TIMEOUT_MS
    });
  }

  getStatus(): QueueStatus {
    return { ...this.queueStatus };
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.updateQueueStatus();
    }, QUEUE_POLL_INTERVAL_MS);
    void this.updateQueueStatus();
    this.emit("started", { serverId: this.serverId });
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.emit("stopped", { serverId: this.serverId });
  }

  async updateQueueStatus(): Promise<void> {
    try {
      const response = await this.api.get("/queue");
      const data = response.data as {
        queue_pending?: unknown[];
        queue_running?: unknown[];
      };
      this.queueStatus.pending = Array.isArray(data.queue_pending)
        ? data.queue_pending.length
        : 0;
      this.queueStatus.running = Array.isArray(data.queue_running)
        ? data.queue_running.length
        : 0;
      this.emit("status", { serverId: this.serverId, status: this.getStatus() });
    } catch (error) {
      this.emit("error", { serverId: this.serverId, error });
    }
  }

  bumpPending(): void {
    this.queueStatus.pending += 1;
  }

  bumpRunningIfIdle(): void {
    if (this.queueStatus.running === 0) {
      this.queueStatus.running += 1;
    } else {
      this.queueStatus.pending += 1;
    }
  }
}
