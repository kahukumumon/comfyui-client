import axios, { AxiosInstance } from "axios";
import { VAST_API_BASE_URL, HTTP_TIMEOUT_MS } from "../shared/constants";
import { VastInstance, VastTemplate, VastTemplateFilter, CostHistory, VastInstanceCreateResponse } from "../shared/types";
import { AppLogger } from "./Logger";

export class VastAPIClient {
  private api: AxiosInstance;
  private logger: AppLogger;

  constructor(apiKey: string, logger: AppLogger) {
    this.logger = logger;
    this.api = axios.create({
      baseURL: VAST_API_BASE_URL,
      timeout: HTTP_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${apiKey}`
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
    const body: Record<string, unknown> = {
      limit: 192,
      type: "on-demand",
      verified: { eq: true },
      rented: { eq: false },
      num_gpus: { eq: 1 }
    };
    if (filters.rentable !== false) {
      body.rentable = { eq: true };
    }
    const gpuName = filters.gpuName?.trim();
    if (gpuName) {
      body.gpu_name = { eq: gpuName };
    }

    // CPU RAM フィルタ
    if (filters.minCpuRam !== undefined || filters.maxCpuRam !== undefined) {
      const cpuRamFilter: Record<string, unknown> = {};
      if (filters.minCpuRam !== undefined) {
        cpuRamFilter.gte = filters.minCpuRam;
      }
      if (filters.maxCpuRam !== undefined) {
        cpuRamFilter.lte = filters.maxCpuRam;
      }
      body.cpu_ram = cpuRamFilter;
    }

    // CPU cores フィルタ
    if (filters.minCpuCores !== undefined || filters.maxCpuCores !== undefined) {
      const cpuCoresFilter: Record<string, unknown> = {};
      if (filters.minCpuCores !== undefined) {
        cpuCoresFilter.gte = filters.minCpuCores;
      }
      if (filters.maxCpuCores !== undefined) {
        cpuCoresFilter.lte = filters.maxCpuCores;
      }
      body.cpu_cores_effective = cpuCoresFilter;
    }

    // GPU RAM フィルタ
    if (filters.minGpuRam !== undefined || filters.maxGpuRam !== undefined) {
      const gpuRamFilter: Record<string, unknown> = {};
      if (filters.minGpuRam !== undefined) {
        gpuRamFilter.gte = filters.minGpuRam;
      }
      if (filters.maxGpuRam !== undefined) {
        gpuRamFilter.lte = filters.maxGpuRam;
      }
      body.gpu_ram = gpuRamFilter;
    }

    // 価格フィルタ
    if (filters.minDphBase !== undefined || filters.maxDphBase !== undefined) {
      const dphFilter: Record<string, unknown> = {};
      if (filters.minDphBase !== undefined) {
        dphFilter.gte = filters.minDphBase;
      }
      if (filters.maxDphBase !== undefined) {
        dphFilter.lte = filters.maxDphBase;
      }
      body.dph_base = dphFilter;
    }

    // ディスク容量フィルタ
    if (filters.minDisk !== undefined || filters.maxDisk !== undefined) {
      const diskFilter: Record<string, unknown> = {};
      if (filters.minDisk !== undefined) {
        diskFilter.gte = filters.minDisk;
      }
      if (filters.maxDisk !== undefined) {
        diskFilter.lte = filters.maxDisk;
      }
      body.disk = diskFilter;
    }

    // ネットワーク帯域フィルタ（ダウンロード）
    if (filters.minInetDown !== undefined || filters.maxInetDown !== undefined) {
      const inetDownFilter: Record<string, unknown> = {};
      if (filters.minInetDown !== undefined) {
        inetDownFilter.gte = filters.minInetDown;
      }
      if (filters.maxInetDown !== undefined) {
        inetDownFilter.lte = filters.maxInetDown;
      }
      body.inet_down = inetDownFilter;
    }

    // ネットワーク帯域フィルタ（アップロード）
    if (filters.minInetUp !== undefined || filters.maxInetUp !== undefined) {
      const inetUpFilter: Record<string, unknown> = {};
      if (filters.minInetUp !== undefined) {
        inetUpFilter.gte = filters.minInetUp;
      }
      if (filters.maxInetUp !== undefined) {
        inetUpFilter.lte = filters.maxInetUp;
      }
      body.inet_up = inetUpFilter;
    }

    // ストレージコストフィルタ
    if (filters.minStorageCost !== undefined || filters.maxStorageCost !== undefined) {
      const storageCostFilter: Record<string, unknown> = {};
      if (filters.minStorageCost !== undefined) {
        storageCostFilter.gte = filters.minStorageCost;
      }
      if (filters.maxStorageCost !== undefined) {
        storageCostFilter.lte = filters.maxStorageCost;
      }
      body.storage_cost = storageCostFilter;
    }

    // ネットワークアップロードコストフィルタ
    if (filters.minInetUpCost !== undefined || filters.maxInetUpCost !== undefined) {
      const inetUpCostFilter: Record<string, unknown> = {};
      if (filters.minInetUpCost !== undefined) {
        inetUpCostFilter.gte = filters.minInetUpCost;
      }
      if (filters.maxInetUpCost !== undefined) {
        inetUpCostFilter.lte = filters.maxInetUpCost;
      }
      body.inet_up_cost = inetUpCostFilter;
    }

    // ネットワークダウンロードコストフィルタ
    if (filters.minInetDownCost !== undefined || filters.maxInetDownCost !== undefined) {
      const inetDownCostFilter: Record<string, unknown> = {};
      if (filters.minInetDownCost !== undefined) {
        inetDownCostFilter.gte = filters.minInetDownCost;
      }
      if (filters.maxInetDownCost !== undefined) {
        inetDownCostFilter.lte = filters.maxInetDownCost;
      }
      body.inet_down_cost = inetDownCostFilter;
    }

    const response = await this.api.post("/bundles/", body);
    const offers = Array.isArray(response.data?.offers)
      ? response.data.offers
      : Array.isArray(response.data)
        ? response.data
        : [];
    return offers.map((offer: Record<string, unknown>) => ({
      id: Number(offer.id ?? offer.ask_contract_id ?? offer.bundle_id ?? 0),
      machine_id: offer.machine_id as number | undefined,
      gpu_name: offer.gpu_name as string | undefined,
      num_gpus: offer.num_gpus as number | undefined,
      gpu_ram: offer.gpu_ram as number | undefined,
      cpu_cores_effective: offer.cpu_cores_effective as number | undefined,
      cpu_cores: offer.cpu_cores as number | undefined,
      cpu_ram: offer.cpu_ram as number | undefined,
      hourly_cost: offer.dph_base as number | undefined,
      dph_total: offer.dph_total as number | undefined,
      dph_base: offer.dph_base as number | undefined,
      storage_cost: offer.storage_cost as number | undefined,
      storage_total_cost: offer.storage_total_cost as number | undefined,
      inet_down: offer.inet_down as number | undefined,
      inet_up: offer.inet_up as number | undefined,
      inet_down_cost: offer.inet_down_cost as number | undefined,
      inet_up_cost: offer.inet_up_cost as number | undefined,
      dlperf: offer.dlperf as number | undefined,
      reliability: offer.reliability as number | undefined,
      verification: offer.verification as string | undefined,
      geolocation: offer.geolocation as string | undefined,
      bundle_id: offer.bundle_id as number | undefined,
      rentable: typeof offer.rentable === "boolean" ? offer.rentable : Boolean(offer.rentable)
    }));
  }

  async listInstances(): Promise<VastInstance[]> {
    const response = await this.api.get("/instances/");
    const instances = response.data?.instances ?? response.data ?? [];
    return instances.map((instance: Record<string, unknown>) => {
      const nestedInstance = instance.instance as Record<string, unknown> | undefined;
      const nestedSearch = instance.search as Record<string, unknown> | undefined;
      return {
        id: Number(instance.id ?? 0),
        machine_id: instance.machine_id as number | undefined,
        status: String(instance.status ?? ""),
        hostname: instance.hostname as string | undefined,
        public_ip: instance.public_ipaddr as string | undefined,
        ssh_host: instance.ssh_host as string | undefined,
        ssh_port: instance.ssh_port as number | undefined,
        ports: instance.ports as VastInstance["ports"] | undefined,
        total_hour: nestedInstance?.totalHour ?? nestedSearch?.totalHour ?? instance.total_hour ?? instance.totalHour as number | undefined,
        uptime_seconds: instance.uptime_seconds ?? instance.uptimeSeconds as number | undefined,
        disk: instance.disk as number | undefined,
        hourly_cost: nestedInstance?.gpuCostPerHour ?? instance.hourly_cost ?? instance.hourlyCost as number | undefined,
        instanceStatus: instance.instanceStatus as VastInstance["instanceStatus"]
      };
    });
  }

  async createInstance(templateId: number | string, opts: Record<string, unknown> = {}): Promise<VastInstanceCreateResponse> {
    const response = await this.api.put(`/asks/${templateId}/`, { template_id: templateId, ...opts });
    return response.data as VastInstanceCreateResponse;
  }

  async getInstance(instanceId: number): Promise<VastInstance> {
    const response = await this.api.get(`/instances/${instanceId}/`);
    const instance = response.data?.instances ?? response.data;
    const nestedInstance = instance.instance as Record<string, unknown> | undefined;
    const nestedSearch = instance.search as Record<string, unknown> | undefined;
    return {
      id: Number(instance.id ?? 0),
      machine_id: instance.machine_id as number | undefined,
      status: String(instance.status ?? ""),
      hostname: instance.hostname as string | undefined,
      public_ip: instance.public_ipaddr as string | undefined,
      ssh_host: instance.ssh_host as string | undefined,
      ssh_port: instance.ssh_port as number | undefined,
      ports: instance.ports as VastInstance["ports"] | undefined,
      total_hour: nestedInstance?.totalHour ?? nestedSearch?.totalHour ?? instance.total_hour ?? instance.totalHour as number | undefined,
      uptime_seconds: instance.uptime_seconds ?? instance.uptimeSeconds as number | undefined,
      disk: instance.disk as number | undefined,
      hourly_cost: nestedInstance?.gpuCostPerHour ?? instance.hourly_cost ?? instance.hourlyCost as number | undefined,
      instanceStatus: instance.instanceStatus as VastInstance["instanceStatus"]
    };
  }

  async stopInstance(instanceId: number): Promise<void> {
    await this.api.post(`/instances/${instanceId}/stop/`);
  }

  async destroyInstance(instanceId: number): Promise<void> {
    await this.api.delete(`/instances/${instanceId}/`);
  }

  async getCostHistory(): Promise<CostHistory[]> {
    const response = await this.api.get("/costs/");
    return response.data?.costs ?? response.data ?? [];
  }

  async registerSshKey(publicKey: string): Promise<void> {
    await this.api.post("/ssh/", { ssh_key: publicKey });
  }
}
