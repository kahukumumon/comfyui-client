import fs from "fs";
import path from "path";
import os from "os";
import { describe, it, expect, vi, beforeEach } from "vitest";

const { axiosPost, globMock } = vi.hoisted(() => ({
  axiosPost: vi.fn(),
  globMock: vi.fn()
}));

vi.mock("axios", () => ({
  __esModule: true,
  default: { post: axiosPost },
  post: axiosPost
}));

vi.mock("glob", () => ({
  glob: globMock
}));

import { ImageManager } from "../src/main/ImageManager";

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-client-"));

const writeFile = (filePath: string): void => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, "data", "utf-8");
};

describe("ImageManager", () => {
  beforeEach(() => {
    axiosPost.mockReset();
    globMock.mockReset();
  });

  it("collects supported image files", async () => {
    const dir = makeTempDir();
    writeFile(path.join(dir, "a.png"));
    writeFile(path.join(dir, "b.jpg"));
    writeFile(path.join(dir, "c.jpeg"));
    writeFile(path.join(dir, "nested", "d.png"));
    writeFile(path.join(dir, "ignored.txt"));

    globMock.mockImplementation(async (pattern: string) => {
      if (pattern.endsWith("*.png")) {
        return [path.join(dir, "a.png"), path.join(dir, "nested", "d.png")];
      }
      if (pattern.endsWith("*.jpg")) {
        return [path.join(dir, "b.jpg")];
      }
      if (pattern.endsWith("*.jpeg")) {
        return [path.join(dir, "c.jpeg")];
      }
      return [];
    });

    const manager = new ImageManager();
    const images = await manager.collectImages(dir);

    expect(images).toHaveLength(4);
    expect(images.every((p) => p.endsWith(".png") || p.endsWith(".jpg") || p.endsWith(".jpeg"))).toBe(true);
  });

  it("moves files to the old folder", async () => {
    const dir = makeTempDir();
    const source = path.join(dir, "sub", "image.png");
    writeFile(source);

    const manager = new ImageManager();
    const dest = await manager.moveToOldFolder(dir, source);

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.existsSync(dest)).toBe(true);
    expect(dest).toContain(`${dir}_old`);
  });

  it("uploads image and returns server name", async () => {
    axiosPost.mockResolvedValue({ data: { name: "server.png" } });
    const dir = makeTempDir();
    const imagePath = path.join(dir, "upload.png");
    writeFile(imagePath);

    const manager = new ImageManager();
    const name = await manager.uploadImage("http://localhost:8188", imagePath);

    expect(name).toBe("server.png");
    expect(axiosPost).toHaveBeenCalledOnce();
  });
});
