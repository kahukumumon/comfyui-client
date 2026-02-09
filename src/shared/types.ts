export interface ServerConfig {
  id: string;
  url: string;
}

export interface Config {
  input_dir: string;
  workflow: string;
  loop: number;
  servers: ServerConfig[];
  lora_selections?: string[];
  ssh_upload_dir?: string;
  lora_command?: string;
  civitai_api_key?: string;
  vast_api_key?: string;
  output_dir?: string;
}

export interface QueueStatus {
  pending: number;
  running: number;
}

export interface WorkflowNode {
  class_type: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  [key: string]: unknown;
}

export type WorkflowGraph = Record<string, WorkflowNode>;

export interface ModelLoaderGroup {
  subgraph_id: string;
  trigger_folder_name: string[];
  node_ids: string[];
}

export type ExtraPngInfo = Record<string, unknown>;

export type LogEntry = { level: string; message: string };

export interface VastSearchParams {
  minCpuCores?: number;
  minCpuRam?: number;
  minInetDown?: number;
  minInetUp?: number;
  maxDphBase?: number;
  maxStorageCost?: number;
  maxInetUpCost?: number;
  maxInetDownCost?: number;
}

export interface VastConfig {
  apiKey: string;
  costLimitUsd: number;
  sshPublicKey?: string;
  sshPrivateKeyPath?: string;
  autoStopOnLimit?: boolean;
  searchParams?: VastSearchParams;
}

export interface VastPortMapping {
  HostIp: string;
  HostPort: string;
}

export interface VastInstancePorts {
  [key: string]: VastPortMapping[];
}

export interface VastInstance {
  id: number;
  machine_id?: number;
  status: string;
  hostname?: string;
  public_ip?: string;
  ssh_host?: string;
  ssh_port?: number;
  ports?: VastInstancePorts;
  comfyUiAddress?: string;
  total_hour?: number;
  totalHour?: number;
  uptime_seconds?: number;
  disk?: number;
  hourly_cost?: number;
  instanceStatus?: 'preparing' | 'ready' | 'error';
}

export interface VastTemplateFilter {
  gpuName?: string;
  rentable?: boolean;
  minCpuRam?: number;
  maxCpuRam?: number;
  minCpuCores?: number;
  maxCpuCores?: number;
  minGpuRam?: number;
  maxGpuRam?: number;
  minDphBase?: number;
  maxDphBase?: number;
  minDisk?: number;
  maxDisk?: number;
  minInetDown?: number;
  maxInetDown?: number;
  minInetUp?: number;
  maxInetUp?: number;
  minStorageCost?: number;
  maxStorageCost?: number;
  minInetUpCost?: number;
  maxInetUpCost?: number;
  minInetDownCost?: number;
  maxInetDownCost?: number;
}

export interface VastTemplate {
  id: number;
  machine_id?: number;
  gpu_name?: string;
  num_gpus?: number;
  gpus?: number;
  gpu_ram?: number;
  cpu_cores_effective?: number;
  cpu_cores?: number;
  cpu_ram?: number;
  hourly_cost?: number;
  dph_total?: number;
  dph_base?: number;
  storage_cost?: number;
  storage_total_cost?: number;
  inet_down?: number;
  inet_up?: number;
  inet_down_cost?: number;
  inet_up_cost?: number;
  dlperf?: number;
  reliability?: number;
  verification?: string;
  geolocation?: string;
  bundle_id?: number;
  ask_contract_id?: number;
  rentable?: boolean;
}

export interface VastInstanceCreateResponse {
  success: boolean;
  new_contract: number;
  instance_api_key: string;
  instance?: VastInstance;
}

export interface CostHistory {
  date: string;
  amount: number;
  ingress?: number;
  egress?: number;
  instance_id?: number;
}

export interface MachineStatus {
  id: number;
  status: string;
  running: boolean;
  uptimeSeconds?: number;
}
