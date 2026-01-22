import path from "path";
import { EventEmitter } from "events";
import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { LOG_RETENTION_DAYS } from "../shared/constants";

export type LogLevel = "debug" | "info" | "warn" | "error";

export class AppLogger extends EventEmitter {
  private logger: winston.Logger;

  constructor(logDir?: string) {
    super();
    const resolvedDir = logDir ?? path.resolve("logs");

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
