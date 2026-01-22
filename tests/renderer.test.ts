// @vitest-environment jsdom
import fs from "fs";
import path from "path";
import { describe, it, expect, vi, beforeEach } from "vitest";

const html = fs.readFileSync(path.resolve(__dirname, "../src/renderer/index.html"), "utf-8");

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("renderer", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = html;
  });

  it("defaults to RTX 4090 and requests rentable templates", async () => {
    const vastListTemplates = vi.fn().mockResolvedValue([]);
    (window as any).api = {
      getConfig: vi.fn().mockResolvedValue({ input_dir: "", workflow: "", loop: 1, servers: [] }),
      saveConfig: vi.fn(),
      startProcessing: vi.fn().mockResolvedValue({ success: true }),
      stopProcessing: vi.fn().mockResolvedValue({ success: true }),
      onStatusUpdate: vi.fn(),
      onLogUpdate: vi.fn(),
      onError: vi.fn(),
      vastGetConfig: vi.fn().mockResolvedValue({ apiKey: "", costLimitUsd: 0 }),
      vastSaveConfig: vi.fn().mockResolvedValue({ success: true }),
      vastValidateKey: vi.fn().mockResolvedValue({ success: true }),
      vastGenerateSshKey: vi.fn().mockResolvedValue({ publicKey: "", privateKeyPath: "" }),
      vastRegisterSshKey: vi.fn().mockResolvedValue({ success: true }),
      vastListTemplates,
      vastListInstances: vi.fn().mockResolvedValue([]),
      vastStartInstance: vi.fn().mockResolvedValue({}),
      vastStopInstance: vi.fn().mockResolvedValue({ success: true }),
      vastDestroyInstance: vi.fn().mockResolvedValue({ success: true }),
      vastRefreshCosts: vi.fn().mockResolvedValue([]),
      vastExportCosts: vi.fn().mockResolvedValue(""),
      logToFile: vi.fn().mockResolvedValue({ success: true })
    };

    vi.resetModules();
    await import("../src/renderer/renderer");
    await flushPromises();

    const filter = document.querySelector("#vast-gpu-filter") as HTMLSelectElement;
    expect(filter.value).toBe("RTX 4090");
    expect(vastListTemplates).toHaveBeenCalledWith({ gpuName: "RTX 4090", rentable: true });
  });

  it("renders template list entries", async () => {
    const vastListTemplates = vi.fn().mockResolvedValue([
      { id: 1, gpu_name: "RTX 4090", num_gpus: 1, rentable: true },
      { id: 2, gpu_name: "RTX 4090", num_gpus: 2, rentable: true }
    ]);

    (window as any).api = {
      getConfig: vi.fn().mockResolvedValue({ input_dir: "", workflow: "", loop: 1, servers: [] }),
      saveConfig: vi.fn(),
      startProcessing: vi.fn().mockResolvedValue({ success: true }),
      stopProcessing: vi.fn().mockResolvedValue({ success: true }),
      onStatusUpdate: vi.fn(),
      onLogUpdate: vi.fn(),
      onError: vi.fn(),
      vastGetConfig: vi.fn().mockResolvedValue({ apiKey: "", costLimitUsd: 0 }),
      vastSaveConfig: vi.fn().mockResolvedValue({ success: true }),
      vastValidateKey: vi.fn().mockResolvedValue({ success: true }),
      vastGenerateSshKey: vi.fn().mockResolvedValue({ publicKey: "", privateKeyPath: "" }),
      vastRegisterSshKey: vi.fn().mockResolvedValue({ success: true }),
      vastListTemplates,
      vastListInstances: vi.fn().mockResolvedValue([]),
      vastStartInstance: vi.fn().mockResolvedValue({}),
      vastStopInstance: vi.fn().mockResolvedValue({ success: true }),
      vastDestroyInstance: vi.fn().mockResolvedValue({ success: true }),
      vastRefreshCosts: vi.fn().mockResolvedValue([]),
      vastExportCosts: vi.fn().mockResolvedValue(""),
      logToFile: vi.fn().mockResolvedValue({ success: true })
    };

    vi.resetModules();
    await import("../src/renderer/renderer");
    await flushPromises();

    const list = document.querySelector("#vast-templates") as HTMLDivElement;
    expect(list.children.length).toBe(1);
  });
});
