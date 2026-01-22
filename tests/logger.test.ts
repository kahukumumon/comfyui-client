import { describe, it, expect, vi } from "vitest";

const loggerSpy = vi.fn();

vi.mock("winston", () => {
  const mocked = {
    format: {
      combine: (...args: unknown[]) => args,
      timestamp: () => ({}) as any,
      printf: (fn: (info: { timestamp: string; level: string; message: string }) => string) => fn
    },
    transports: {
      Console: class {
        constructor(_opts: unknown) {}
      }
    },
    createLogger: () => ({
      log: loggerSpy
    })
  };
  return { ...mocked, default: mocked };
});

vi.mock("winston-daily-rotate-file", () => ({
  default: class {
    constructor(_opts: unknown) {}
  }
}));

import { AppLogger } from "../src/main/Logger";

describe("AppLogger", () => {
  it("emits log events and writes to logger", () => {
    const logger = new AppLogger(".");
    const listener = vi.fn();
    logger.on("log", listener);

    logger.info("hello");

    expect(listener).toHaveBeenCalledWith({ level: "info", message: "hello" });
    expect(loggerSpy).toHaveBeenCalled();
  });
});
