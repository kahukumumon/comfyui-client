import { EventEmitter } from "events";
import { v4 as uuidv4 } from "uuid";
import axios, { AxiosInstance } from "axios";
import { QueueStatus } from "../shared/types";
import { QUEUE_POLL_INTERVAL_MS, HTTP_TIMEOUT_MS } from "../shared/constants";

export class ComfyUIServerWorker extends EventEmitter {
  readonly serverId: string;
  url: string;
  readonly clientId: string;
  api: AxiosInstance;

  private timer: NodeJS.Timeout | null = null;
  private queueStatus: QueueStatus = { pending: 1, running: 1 };
  private logger?: { info: (msg: string) => void; error: (msg: string) => void };

  constructor(serverId: string, url: string, logger?: { info: (msg: string) => void; error: (msg: string) => void }) {
    super();
    this.serverId = serverId;
    this.url = url;
    this.clientId = uuidv4();
    this.logger = logger;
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

  updateUrl(newUrl: string): void {
    this.url = newUrl;
    this.api = axios.create({
      baseURL: newUrl,
      timeout: HTTP_TIMEOUT_MS
    });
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
      const oldPending = this.queueStatus.pending;
      const oldRunning = this.queueStatus.running;
      this.queueStatus.pending = Array.isArray(data.queue_pending)
        ? data.queue_pending.length
        : 0;
      this.queueStatus.running = Array.isArray(data.queue_running)
        ? data.queue_running.length
        : 0;
      
      // DEBUG: キュー状態の変化をログ
      if (oldPending !== this.queueStatus.pending || oldRunning !== this.queueStatus.running) {
        this.logger?.info(
          `[${this.serverId}] キュー状態変化: 待機 ${oldPending}->${this.queueStatus.pending}, 実行中 ${oldRunning}->${this.queueStatus.running}`
        );
      }
      
      // キュー状態をログ出力
      this.logger?.info(
        `[${this.serverId}] キュー状態確認: 待機=${this.queueStatus.pending}, 実行中=${this.queueStatus.running}`
      );
      
      this.emit("status", { serverId: this.serverId, status: this.getStatus() });
    } catch (error) {
      this.logger?.error(
        `[${this.serverId}] キュー状態確認失敗: ${String(error)}`
      );
      this.emit("error", { serverId: this.serverId, error });
    }
  }

  bumpPending(): void {
    this.queueStatus.pending += 1;
  }

  bumpRunningIfIdle(): void {
    // 実行中=0ならrunningを+1、そうでなければpendingを+1（キュー待機）
    const oldRunning = this.queueStatus.running;
    const oldPending = this.queueStatus.pending;
    
    if (this.queueStatus.running === 0) {
      this.queueStatus.running += 1;
    } else {
      this.queueStatus.pending += 1;
    }
    
    // DEBUG: タスク発行による状態変化をログ
    this.logger?.info(
      `[${this.serverId}] bumpRunningIfIdle: 待機 ${oldPending}->${this.queueStatus.pending}, 実行中 ${oldRunning}->${this.queueStatus.running}`
    );
  }
}
