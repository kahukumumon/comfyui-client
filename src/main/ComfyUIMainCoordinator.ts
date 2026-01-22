import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import { AppLogger } from "./Logger";
import { ComfyUIConfigManager } from "./ComfyUIConfigManager";
import { ComfyUIServerWorker } from "./ComfyUIServerWorker";
import { ComfyUIQueueMonitor } from "./ComfyUIQueueMonitor";
import { ImageManager } from "./ImageManager";
import { WorkflowBuilder } from "./WorkflowBuilder";
import { Config, ExtraPngInfo, QueueStatus } from "../shared/types";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class ComfyUIMainCoordinator extends EventEmitter {
  private configManager: ComfyUIConfigManager;
  private logger: AppLogger;
  private imageManager: ImageManager;
  private workflowBuilder: WorkflowBuilder | null = null;
  private workers: ComfyUIServerWorker[] = [];
  private queueMonitor: ComfyUIQueueMonitor | null = null;
  private running = false;
  private extraPngInfo: ExtraPngInfo = {};

  constructor(configManager: ComfyUIConfigManager, logger: AppLogger) {
    super();
    this.configManager = configManager;
    this.logger = logger;
    this.imageManager = new ImageManager();

    this.logger.on("log", (payload) => {
      this.emit("log", payload);
    });
  }

  async start(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;

    const config = this.configManager.loadConfig();
    this.extraPngInfo = this.loadExtraPngInfo();
    this.workflowBuilder = new WorkflowBuilder({
      workflowPath: config.workflow,
      modelLoaderGroupsPath: path.resolve("out", "model_loader_groups.json")
    });

    this.workers = config.servers.map((server) => {
      const worker = new ComfyUIServerWorker(server.id, server.url);
      worker.on("status", () => this.emitStatus(config));
      worker.on("error", (payload) => {
        this.logger.error(`[${server.id}] queue status error: ${String(payload.error)}`);
      });
      worker.start();
      return worker;
    });

    this.queueMonitor = new ComfyUIQueueMonitor(this.workers);
    this.logger.info(`Started workers: ${this.workers.length}`);
    void this.runLoop(config);
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const worker of this.workers) {
      worker.stop();
    }
    this.logger.info("Stopped workers");
  }

  private async runLoop(config: Config): Promise<void> {
    let loopCount = 0;

    while (this.running) {
      loopCount += 1;
      this.logger.info(`Loop ${loopCount} start`);

      const images = await this.imageManager.collectImages(config.input_dir);
      if (images.length === 0) {
        this.logger.info("No images found, stopping");
        break;
      }

      for (const [index, imagePath] of images.entries()) {
        if (!this.running) {
          break;
        }
        this.logger.info(`Processing ${index + 1}/${images.length}: ${imagePath}`);
        await this.processImage(config, imagePath);
      }
    }

    await this.stop();
  }

  private async processImage(config: Config, imagePath: string): Promise<void> {
    if (!this.queueMonitor || !this.workflowBuilder) {
      throw new Error("Queue monitor or workflow builder not initialized");
    }

    let successCount = 0;
    while (this.running && successCount < config.loop) {
      const worker = await this.waitForAvailableServer();
      if (!worker) {
        continue;
      }
      try {
        const uploadedName = await this.imageManager.uploadImage(worker.url, imagePath);
        const workflow = this.workflowBuilder.build(uploadedName, imagePath);
        const promptId = await this.queueMonitor.submitToServer(
          worker,
          workflow,
          this.extraPngInfo
        );
        this.logger.info(`[${worker.serverId}] prompt submitted: ${promptId}`);
        successCount += 1;
        this.emitStatus(config);
      } catch (error) {
        const message = `[${worker.serverId}] submit failed: ${String(error)}`;
        this.logger.error(message);
        this.emit("error", { error: message });
        await sleep(1000);
      }
    }

    if (this.running) {
      await this.imageManager.moveToOldFolder(config.input_dir, imagePath);
    }
  }

  private async waitForAvailableServer(): Promise<ComfyUIServerWorker | null> {
    if (!this.queueMonitor) {
      return null;
    }
    while (this.running) {
      const available = await this.queueMonitor.findAvailableServer();
      if (available) {
        return available;
      }
      await sleep(1000);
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
