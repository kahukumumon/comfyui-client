import path from "path";
import fs from "fs";
import { EventEmitter } from "events";
import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { LOG_RETENTION_DAYS } from "../shared/constants";

export type LogLevel = "debug" | "info" | "warn" | "error";

/**
 * 実行ファイルと同じディレクトリを取得
 */
function getExecDir(): string {
  // パッケージ版は実行ファイルのディレクトリ、開発版はカレントディレクトリ
  if (process.env.NODE_ENV === "development" || !process.execPath) {
    return path.resolve("logs");
  }
  return path.join(path.dirname(process.execPath), "logs");
}

export class AppLogger extends EventEmitter {
  private logger: winston.Logger;

  constructor(logDir?: string) {
    super();
    const resolvedDir = logDir ?? getExecDir();

    // ログディレクトリが存在しない場合は作成
    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true });
    }

    const formats = winston.format.combine(
      winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
      winston.format.printf(({ timestamp, level, message }) => {
        return `${timestamp} ${level.toUpperCase()} ${message}`;
      })
    );

    const envLevel =
      process.env.LOG_LEVEL && ["debug", "info", "warn", "error"].includes(process.env.LOG_LEVEL)
        ? process.env.LOG_LEVEL
        : "debug";

    const consoleTransport = new winston.transports.Console({
      level: envLevel,
      format: formats
    });

    const fileTransport = new DailyRotateFile({
      dirname: resolvedDir,
      filename: "loop-%DATE%.log",
      datePattern: "YYYY-MM-DD",
      maxFiles: `${LOG_RETENTION_DAYS}d`,
      level: "debug",
      format: formats
    });

    this.logger = winston.createLogger({
      level: "debug",
      transports: [consoleTransport, fileTransport]
    });
  }

  debug(message: string): void {
    this.log("debug", message);
  }

  info(message: string): void {
    this.log("info", message);
  }

  warn(message: string): void {
    this.log("warn", message);
  }

  error(message: string): void {
    this.log("error", message);
  }

  log(level: LogLevel, message: string): void {
    this.logger.log({ level, message });
    this.emit("log", { level, message });
  }
}
