import { describe, it, expect, vi } from "vitest";

const { api, axiosCreate } = vi.hoisted(() => {
  const api = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    defaults: { params: { api_key: "key" } },
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() }
    }
  };
  const axiosCreate = vi.fn(() => api);
  return { api, axiosCreate };
});

vi.mock("axios", () => ({
  __esModule: true,
  default: { create: axiosCreate },
  create: axiosCreate
}));

import { VastAPIClient } from "../src/main/VastAPIClient";

describe("VastAPIClient", () => {
  it("lists templates with gpu and rentable filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, gpu_name: "RTX 4090", rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ gpuName: "RTX 4090", rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.gpu_name).toEqual({ eq: "RTX 4090" });
    expect(body.rentable).toEqual({ eq: true });
    expect(body.verified).toEqual({ eq: true });
    expect(result[0].gpu_name).toBe("RTX 4090");
  });

  it("lists templates with cpu_ram filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, cpu_ram: 32, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minCpuRam: 16, maxCpuRam: 64, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.cpu_ram).toEqual({ min: 16, max: 64 });
    expect(result[0].cpu_ram).toBe(32);
  });

  it("lists templates with cpu_cores filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, cpu_cores_effective: 8, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minCpuCores: 4, maxCpuCores: 16, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.cpu_cores_effective).toEqual({ min: 4, max: 16 });
    expect(result[0].cpu_cores_effective).toBe(8);
  });

  it("lists templates with gpu_ram filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, gpu_ram: 24, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minGpuRam: 16, maxGpuRam: 32, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.gpu_ram).toEqual({ min: 16, max: 32 });
    expect(result[0].gpu_ram).toBe(24);
  });

  it("lists templates with dph_base filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, dph_base: 0.15, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minDphBase: 0.1, maxDphBase: 0.2, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.dph_base).toEqual({ min: 0.1, max: 0.2 });
    expect(result[0].dph_base).toBe(0.15);
  });

  it("lists templates with inet_down and inet_up filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, inet_down: 500, inet_up: 500, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minInetDown: 100, maxInetDown: 1000, minInetUp: 100, maxInetUp: 1000, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.inet_down).toEqual({ min: 100, max: 1000 });
    expect(body.inet_up).toEqual({ min: 100, max: 1000 });
    expect(result[0].inet_down).toBe(500);
    expect(result[0].inet_up).toBe(500);
  });

  it("lists templates with storage_cost filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, storage_cost: 0.5, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minStorageCost: 0.1, maxStorageCost: 1.0, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.storage_cost).toEqual({ min: 0.1, max: 1.0 });
    expect(result[0].storage_cost).toBe(0.5);
  });

  it("lists templates with inet_up_cost and inet_down_cost filter", async () => {
    api.post.mockResolvedValue({ data: { offers: [{ id: 1, inet_up_cost: 0.1, inet_down_cost: 0.05, rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ minInetUpCost: 0.01, maxInetUpCost: 0.2, minInetDownCost: 0.01, maxInetDownCost: 0.1, rentable: true });

    expect(api.post).toHaveBeenCalledOnce();
    const body = api.post.mock.calls[0][1];
    expect(body.inet_up_cost).toEqual({ min: 0.01, max: 0.2 });
    expect(body.inet_down_cost).toEqual({ min: 0.01, max: 0.1 });
    expect(result[0].inet_up_cost).toBe(0.1);
    expect(result[0].inet_down_cost).toBe(0.05);
  });

  it("creates instances", async () => {
    api.put.mockResolvedValue({ data: { id: 123 } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const created = await client.createInstance(123, { test: true });

    expect(api.put).toHaveBeenCalledOnce();
    expect(created.id).toBe(123);
  });
});
