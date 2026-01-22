import { EventEmitter } from "events";
import { describe, it, expect, vi, beforeEach } from "vitest";

const hoisted = vi.hoisted(() => {
  const execBehavior: { stdout?: string; stderr?: string; code?: number } = {};
  const sftpBehavior: { putError?: Error | null; getError?: Error | null } = {};

  class FakeClient {
    private handlers: Record<string, () => void> = {};

    on(event: string, handler: () => void) {
      this.handlers[event] = handler;
      return this;
    }

    connect() {
      this.handlers.ready?.();
    }

    end() {
      return undefined;
    }

    exec(_command: string, cb: (err: Error | null, stream?: EventEmitter) => void) {
      const stream = new EventEmitter() as EventEmitter & { stderr: EventEmitter };
      stream.stderr = new EventEmitter();
      cb(null, stream);
      queueMicrotask(() => {
        if (execBehavior.stdout) {
          stream.emit("data", Buffer.from(execBehavior.stdout));
        }
        if (execBehavior.stderr) {
          stream.stderr.emit("data", Buffer.from(execBehavior.stderr));
        }
        stream.emit("close", execBehavior.code ?? 0);
        stream.stderr.emit("close", execBehavior.code ?? 0);
      });
    }

    sftp(cb: (err: Error | null, sftp?: { fastPut: Function; fastGet: Function }) => void) {
      cb(null, {
        fastPut: (_local: string, _remote: string, done: (err?: Error | null) => void) => {
          done(sftpBehavior.putError ?? null);
        },
        fastGet: (_remote: string, _local: string, done: (err?: Error | null) => void) => {
          done(sftpBehavior.getError ?? null);
        }
      });
    }
  }

  return { FakeClient, execBehavior, sftpBehavior };
});

vi.mock("ssh2", () => ({
  Client: hoisted.FakeClient
}));

import { SSHManager } from "../src/main/SSHManager";

describe("SSHManager", () => {
  beforeEach(() => {
    delete hoisted.execBehavior.stdout;
    delete hoisted.execBehavior.stderr;
    delete hoisted.execBehavior.code;
    delete hoisted.sftpBehavior.putError;
    delete hoisted.sftpBehavior.getError;
  });

  it("connects and executes commands", async () => {
    const manager = new SSHManager();
    await manager.connect({ host: "1.2.3.4", port: 22, username: "root", privateKey: "key" });

    hoisted.execBehavior.stdout = "ok";
    const output = await manager.execCommand("echo ok");
    expect(output).toBe("ok");
  });

  it("rejects on non-zero exit", async () => {
    const manager = new SSHManager();
    await manager.connect({ host: "1.2.3.4", port: 22, username: "root", privateKey: "key" });

    hoisted.execBehavior.stderr = "fail";
    hoisted.execBehavior.code = 1;
    await expect(manager.execCommand("false")).rejects.toThrow("fail");
  });

  it("uploads and downloads files", async () => {
    const manager = new SSHManager();
    await manager.connect({ host: "1.2.3.4", port: 22, username: "root", privateKey: "key" });

    await expect(manager.uploadFile("local", "remote")).resolves.toBeUndefined();
    await expect(manager.downloadFile("remote", "local")).resolves.toBeUndefined();
  });
});
