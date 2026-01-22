import axios, { AxiosInstance } from "axios";
import { VAST_API_BASE_URL, HTTP_TIMEOUT_MS } from "../shared/constants";
import { VastInstance, VastTemplate, VastTemplateFilter, CostHistory } from "../shared/types";
import { AppLogger } from "./Logger";

export class VastAPIClient {
  private api: AxiosInstance;
  private logger: AppLogger;

  constructor(apiKey: string, logger: AppLogger) {
    this.logger = logger;
    this.api = axios.create({
      baseURL: VAST_API_BASE_URL,
      timeout: HTTP_TIMEOUT_MS,
      params: {
        api_key: apiKey
      }
    });

    const safeStringify = (value: unknown): string => {
      if (value === undefined) {
        return "undefined";
      }
      if (value === null) {
        return "null";
      }
      if (typeof value === "string") {
        return value;
      }
      try {
        return JSON.stringify(value, null, 2);
      } catch {
        return String(value);
      }
    };

    // リクエストインターセプター: リクエスト情報をログ出力
    this.api.interceptors.request.use((config) => {
      this.logger.debug('=== VastAPI Request ===');
      this.logger.debug(`Method: ${(config.method ?? "GET").toUpperCase()}`);
      this.logger.debug(`URL: ${config.baseURL ?? ""}${config.url ?? ""}`);
      const defaultParams = (this.api.defaults.params ?? {}) as Record<string, unknown>;
      const requestParams = (config.params ?? {}) as Record<string, unknown>;
      this.logger.debug(`Query Params: ${safeStringify({ ...defaultParams, ...requestParams })}`);
      this.logger.debug(`Payload: ${safeStringify(config.data ?? {})}`);
      this.logger.debug('=====================');
      return config;
    });

    // レスポンスインターセプター: レスポンス情報をログ出力
    this.api.interceptors.response.use((response) => {
      this.logger.debug('=== VastAPI Response ===');
      this.logger.debug(`Status: ${response.status} ${response.statusText}`);
      this.logger.debug(`Data: ${safeStringify(response.data)}`);
      this.logger.debug('=======================');
      return response;
    }, (error) => {
      this.logger.debug('=== VastAPI Error ===');
      this.logger.debug(`Status: ${error.response?.status} ${error.response?.statusText}`);
      if (error.response?.data) {
        this.logger.debug(`Error Data: ${safeStringify(error.response.data)}`);
      }
      this.logger.debug(`Message: ${error.message}`);
      this.logger.debug('====================');
      return Promise.reject(error);
    });
  }

  async listTemplates(filters: VastTemplateFilter = {}): Promise<VastTemplate[]> {
    const baseQuery: Record<string, unknown> = {
      gpu_name: {
        in: [
          "RTX 4080",
          "RTX 4080S",
          "RTX 4090",
          "RTX 4090D",
          "RTX 5080",
          "RTX 5090"
        ]
      },
      disk_space: {
        gte: 100
      },
      allocated_storage: 100,
      duration: {
        gte: 259200
      },
      rentable: {
        eq: true
      },
      verified: {
        eq: true
      },
      cpu_ram: {
        gte: 40000
      },
      inet_down: {
        gte: 500
      },
      inet_up: {
        gte: 500
      },
      reliability2: {
        gte: 0.9
      },
      num_gpus: {
        gte: 1,
        lte: 1
      },
      inet_down_cost: {
        lte: 0.001
      },
      inet_up_cost: {
        lte: 0.001
      },
      image_tag: {
        eq: "vastai/comfy:@vastai-automatic-tag"
      },
      direct_port_count: {
        gte: 2
      },
      cuda_max_good: {
        gte: 12.4
      },
      compute_cap: {
        gte: 750
      },
      order: [
        ["dph_total", "asc"],
        ["total_flops", "asc"]
      ],
      sort_option: {
        "0": ["dph_total", "asc"],
        "1": ["total_flops", "asc"]
      },
      limit: 192,
      resource_type: "gpu"
    };

    const query: Record<string, unknown> = { ...baseQuery };
    const gpuName = filters.gpuName?.trim();
    if (gpuName) {
      query.gpu_name = { eq: gpuName };
    }
    const params = Object.keys(query).length > 0 ? { q: JSON.stringify(query) } : undefined;
    const response = await this.api.get("/bundles", { params });
    const offers = response.data?.offers ?? response.data ?? [];
    return offers.map((offer: Record<string, unknown>) => ({
      id: Number(offer.id ?? offer.ask_contract_id ?? offer.bundle_id ?? 0),
      gpu_name: offer.gpu_name as string | undefined,
      num_gpus: offer.num_gpus as number | undefined,
      gpu_ram: offer.gpu_ram as number | undefined,
      cpu_cores: offer.cpu_cores as number | undefined,
      cpu_ram: offer.cpu_ram as number | undefined,
      hourly_cost: offer.dph_total as number | undefined,
      dlperf: offer.dlperf as number | undefined,
      reliability: offer.reliability as number | undefined,
      verification: offer.verification as string | undefined,
      geolocation: offer.geolocation as string | undefined,
      bundle_id: offer.bundle_id as number | undefined,
      rentable: typeof offer.rentable === "boolean" ? offer.rentable : Boolean(offer.rentable)
    }));
  }

  async listInstances(): Promise<VastInstance[]> {
    const response = await this.api.get("/instances");
    return response.data?.instances ?? response.data ?? [];
  }

  async createInstance(templateId: number | string, opts: Record<string, unknown> = {}): Promise<VastInstance> {
    const response = await this.api.post("/instances", { template_id: templateId, ...opts });
    return response.data as VastInstance;
  }

  async getInstance(instanceId: number): Promise<VastInstance> {
    const response = await this.api.get(`/instances/${instanceId}`);
    return response.data as VastInstance;
  }

  async stopInstance(instanceId: number): Promise<void> {
    await this.api.post(`/instances/${instanceId}/stop`);
  }

  async destroyInstance(instanceId: number): Promise<void> {
    await this.api.delete(`/instances/${instanceId}`);
  }

  async getCostHistory(): Promise<CostHistory[]> {
    const response = await this.api.get("/costs");
    return response.data?.costs ?? response.data ?? [];
  }

  async registerSshKey(publicKey: string): Promise<void> {
    await this.api.post("/ssh_keys", { key: publicKey });
  }
}
