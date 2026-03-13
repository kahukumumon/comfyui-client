import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import { AppLogger } from "./Logger";
import { ComfyUIConfigManager } from "./ComfyUIConfigManager";
import { ComfyUIServerWorker } from "./ComfyUIServerWorker";
import { ComfyUIQueueMonitor } from "./ComfyUIQueueMonitor";
import { ImageManager } from "./ImageManager";
import { WorkflowBuilder } from "./WorkflowBuilder";
import { Config, ExtraPngInfo, QueueStatus, VastInstance } from "../shared/types";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type TaskIssuedPayload = {
  serverId: string;
  promptId: string;
};

export class ComfyUIMainCoordinator extends EventEmitter {
  private configManager: ComfyUIConfigManager;
  private logger: AppLogger;
  private imageManager: ImageManager;
  private workflowBuilder: WorkflowBuilder | null = null;
  private workers: ComfyUIServerWorker[] = [];
  private queueMonitor: ComfyUIQueueMonitor | null = null;
  private running = false;
  private extraPngInfo: ExtraPngInfo = {};
  private vastInstanceId: number | null = null;
  private instanceManager: any = null; // InstanceManager (circular dependency workaround)
  private processingCompleted = false; // 画像処理完了フラグ
  private onTaskIssued: ((payload: TaskIssuedPayload) => Promise<void>) | null = null;

  constructor(configManager: ComfyUIConfigManager, logger: AppLogger) {
    super();
    this.configManager = configManager;
    this.logger = logger;
    this.imageManager = new ImageManager({
      debug: (msg: string) => this.logger.debug(msg),
      info: (msg: string) => this.logger.info(msg)
    });

    this.logger.on("log", (payload) => {
      this.emit("log", payload);
    });
  }

  async start(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    this.processingCompleted = false;

    const config = this.configManager.loadConfig();
    this.extraPngInfo = this.loadExtraPngInfo();
    this.workflowBuilder = new WorkflowBuilder({
      workflowPath: config.workflow
    });

    // 既存のworkersを保持しつつ、config.serversに基づいて追加
    const existingServerIds = new Set(this.workers.map(w => w.serverId));
    
    for (const server of config.servers) {
      if (!existingServerIds.has(server.id)) {
        const worker = new ComfyUIServerWorker(
          server.id, 
          server.url,
          { info: (msg: string) => this.logger.info(msg), error: (msg: string) => this.logger.error(msg) }
        );
        worker.on("status", () => this.emitStatus(config));
        worker.on("error", (payload) => {
          this.logger.error(`[${server.id}] queue status error: ${String(payload.error)}`);
        });
        worker.start();
        this.workers.push(worker);
        this.logger.info(`[configからサーバー追加] ${server.id}: ${server.url}`);
      }
    }

    this.queueMonitor = new ComfyUIQueueMonitor(
      this.workers,
      {
        debug: (msg: string) => this.logger.debug(msg),
        info: (msg: string) => this.logger.info(msg),
        error: (msg: string) => this.logger.error(msg)
      }
    );
    
    // サーバー一覧をログ出力
    this.logger.info(`[サーバー一覧] 登録済みサーバー数: ${this.workers.length}件`);
    for (const worker of this.workers) {
      this.logger.info(`  - ${worker.serverId}: ${worker.url}`);
    }
    
    void this.runLoop(config);
  }

  addServer(id: string, url: string): void {
    // 既存のサーバーかチェック
    const existingWorker = this.workers.find((w) => w.serverId === id);
    if (existingWorker) {
      this.logger.info(`Server ${id} already exists, updating URL to ${url}`);
      existingWorker.updateUrl(url);
      return;
    }

    // 新しいサーバーを追加
    const worker = new ComfyUIServerWorker(
      id, 
      url,
      { info: (msg: string) => this.logger.info(msg), error: (msg: string) => this.logger.error(msg) }
    );
    worker.on("status", () => {
      const config = this.configManager.loadConfig();
      this.emitStatus(config);
    });
    worker.on("error", (payload) => {
      this.logger.error(`[${id}] queue status error: ${String(payload.error)}`);
    });
    worker.start();
    this.workers.push(worker);
    
    // キューモニターを更新
    if (this.queueMonitor) {
      this.queueMonitor.addWorker(worker);
    }
    
    this.logger.info(`Added server: ${id} (${url})`);
  }

  removeServer(id: string): void {
    const index = this.workers.findIndex((w) => w.serverId === id);
    if (index === -1) {
      this.logger.warn(`Server ${id} not found, cannot remove`);
      return;
    }

    const worker = this.workers[index];
    worker.stop();
    this.workers.splice(index, 1);
    
    // キューモニターから削除
    if (this.queueMonitor) {
      this.queueMonitor.removeWorker(id);
    }
    
    this.logger.info(`Removed server: ${id}`);
  }

  getServerIds(): string[] {
    return this.workers.map(w => w.serverId);
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const worker of this.workers) {
      worker.stop();
    }
    this.logger.info("Stopped workers");
  }

  setTaskIssuedHook(handler: ((payload: TaskIssuedPayload) => Promise<void>) | null): void {
    this.onTaskIssued = handler;
  }

  private async runLoop(config: Config): Promise<void> {
    let loopCount = 0;

    while (this.running) {
      loopCount += 1;
      this.logger.info(`Loop ${loopCount} start`);

      const images = await this.imageManager.collectImages(config.input_dir);
      if (images.length === 0) {
        this.logger.info("No images found, stopping");
        this.processingCompleted = true;
        
        // DEBUG: images-exhausted発火時のworkers状態をログ
        this.logger.info(`[DEBUG] images-exhausted発火時: workers.length=${this.workers.length}`);
        for (const w of this.workers) {
          const status = w.getStatus();
          this.logger.info(`[DEBUG] worker: ${w.serverId}, status=${JSON.stringify(status)}`);
        }
        
        this.emit("images-exhausted"); // 画像尽きイベント
        break;
      }

      for (const [index, imagePath] of images.entries()) {
        if (!this.running) {
          break;
        }
        this.logger.info(`[処理開始] 画像 ${index + 1}/${images.length}: ${imagePath}`);
        await this.processImage(config, imagePath, index, images.length);
      }
    }
    
    // DEBUG: runLoop終了時のworkers状態をログ
    this.logger.info(`[DEBUG] runLoop終了時: workers.length=${this.workers.length}, running=${this.running}`);
    for (const w of this.workers) {
      const status = w.getStatus();
      this.logger.info(`[DEBUG] worker: ${w.serverId}, status=${JSON.stringify(status)}`);
    }
    // stop()は呼び出し元（monitorAndExecuteUpscale）で実行するため、ここでは呼ばない
  }

  private async processImage(config: Config, imagePath: string, imageIndex: number, totalImages: number): Promise<void> {
    if (!this.queueMonitor || !this.workflowBuilder) {
      throw new Error("Queue monitor or workflow builder not initialized");
    }

    let successCount = 0;
    while (this.running && successCount < config.loop) {
      const worker = await this.waitForAvailableServer(imageIndex, totalImages, successCount, config.loop);
      if (!worker) {
        continue;
      }

      // タスク発行前にキュー状況を出力
      const queueStatuses = await this.queueMonitor.getStatuses();
      const queueInfo = Object.entries(queueStatuses)
        .map(([serverId, status]) => `${serverId}(pending:${status.pending}, running:${status.running})`)
        .join(", ");
      this.logger.info(`[タスク残件] ${queueInfo}`);

      try {
        const uploadedName = await this.imageManager.uploadImage(worker.url, imagePath);
        const workflow = this.workflowBuilder.build(uploadedName, imagePath);
        const promptId = await this.queueMonitor.submitToServer(
          worker,
          workflow,
          this.extraPngInfo
        );

        // タスク発行成功時に詳細な状況を出力
        this.logger.info(
          `[${worker.serverId}] タスク発行成功 (画像: ${imageIndex + 1}/${totalImages}, ` +
          `ループ: ${successCount + 1}/${config.loop}, プロンプトID: ${promptId})`
        );
        if (this.onTaskIssued) {
          void this.onTaskIssued({ serverId: worker.serverId, promptId }).catch((hookError) => {
            this.logger.warn(
              `[${worker.serverId}] task-issued hook failed (promptId=${promptId}): ${String(hookError)}`
            );
          });
        }
        successCount += 1;
        this.emitStatus(config);
      } catch (error) {
        const message = `[${worker.serverId}] タスク発行失敗: ${String(error)}`;
        this.logger.error(message);
        this.emit("error", { error: message });
        await sleep(1000);
      }
    }

    if (this.running) {
      await this.imageManager.moveToOldFolder(config.input_dir, imagePath);
      this.logger.info(`[完了] 画像 ${imageIndex + 1}/${totalImages} の処理完了 (${successCount}/${config.loop} タスク発行成功)`);
    }
  }

  private async waitForAvailableServer(imageIndex: number, totalImages: number, successCount: number, maxLoop: number): Promise<ComfyUIServerWorker | null> {
    if (!this.queueMonitor) {
      return null;
    }
    let waitCount = 0;
    while (this.running) {
      // 利用可能なサーバーがない場合、状況をログに出力
      waitCount += 1;

      // ログ出力前に全サーバーのキュー状態を最新に更新
      this.logger.info(`[サーバー待機] ${waitCount}回目 - キュー状態確認中...`);
      await Promise.all(this.workers.map(w => w.updateQueueStatus()));

      const available = await this.queueMonitor.findAvailableServer();
      if (available) {
        return available;
      }

      const queueStatuses = await this.queueMonitor.getStatuses();
      const serverDetails = Object.entries(queueStatuses)
        .map(([serverId, status]) => `${serverId}(待機:${status.pending}, 実行中:${status.running})`)
        .join(", ");
      this.logger.info(
        `[サーバー待機] ${waitCount}回目 (画像:${imageIndex + 1}/${totalImages}, ` +
        `ループ:${successCount + 1}/${maxLoop}) - 全サーバー稼働中: ${serverDetails}`
      );
      await sleep(60000); // 60秒待機
    }
    return null;
  }

  private emitStatus(config: Config): void {
    const statuses: Record<string, QueueStatus> = {};
    for (const worker of this.workers) {
      statuses[worker.serverId] = worker.getStatus();
    }
    this.emit("status", {
      serverStatus: statuses,
      processedImages: this.countProcessedImages(config.input_dir)
    });
  }

  private countProcessedImages(inputDir: string): number {
    const oldDir = `${inputDir}_old`;
    if (!fs.existsSync(oldDir)) {
      return 0;
    }
    const stack = [oldDir];
    let count = 0;
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) {
        continue;
      }
      const entries = fs.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else {
          count += 1;
        }
      }
    }
    return count;
  }

  private loadExtraPngInfo(): ExtraPngInfo {
    const filePath = path.resolve("extra_pnginfo.json");
    if (!fs.existsSync(filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(raw) as ExtraPngInfo;
    } catch (error) {
      this.logger.warn(`extra_pnginfo.json load failed: ${String(error)}`);
      return {};
    }
  }
}
