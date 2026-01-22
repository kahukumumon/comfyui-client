import { describe, it, expect, vi } from "vitest";

const { api, axiosCreate } = vi.hoisted(() => {
  const api = {
    get: vi.fn(),
    post: vi.fn(),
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
    api.get.mockResolvedValue({ data: { offers: [{ id: 1, gpu_name: "RTX 4090", rentable: true }] } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const result = await client.listTemplates({ gpuName: "RTX 4090", rentable: true });

    expect(api.get).toHaveBeenCalledOnce();
    const params = api.get.mock.calls[0][1]?.params;
    const parsedQuery = JSON.parse(params?.q ?? "{}");
    expect(parsedQuery.gpu_name).toEqual({ eq: "RTX 4090" });
    expect(parsedQuery.rentable).toEqual({ eq: true });
    expect(parsedQuery.verified).toEqual({ eq: true });
    expect(result[0].gpu_name).toBe("RTX 4090");
  });

  it("creates instances", async () => {
    api.post.mockResolvedValue({ data: { id: 123 } });
    const client = new VastAPIClient("key", { debug: vi.fn() } as any);

    const created = await client.createInstance(123, { test: true });

    expect(api.post).toHaveBeenCalledOnce();
    expect(created.id).toBe(123);
  });
});
