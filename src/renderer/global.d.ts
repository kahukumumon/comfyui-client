// API型定義（型はshared/types.tsに定義）

type Api = {
  getConfig: () => Promise<{
    input_dir: string;
    workflow: string;
    loop: number;
    servers: { id: string; url: string }[];
    lora_selections?: string[];
    ssh_upload_dir?: string;
    output_dir?: string;
    lora_command?: string;
    civitai_api_key?: string;
  }>;
  saveConfig: (config: {
    input_dir: string;
    workflow: string;
    loop: number;
    servers: { id: string; url: string }[];
    lora_selections?: string[];
    ssh_upload_dir?: string;
    output_dir?: string;
    lora_command?: string;
    civitai_api_key?: string;
  }) => Promise<{ success: boolean }>;
  startProcessing: () => Promise<{ success: boolean; error?: string }>;
  stopProcessing: () => Promise<{ success: boolean; error?: string }>;
  onStatusUpdate: (callback: (payload: { serverStatus: Record<string, { pending: number; running: number }>; processedImages: number }) => void) => void;
  onLogUpdate: (callback: (payload: { level: string; message: string }) => void) => void;
  onError: (callback: (payload: { error: string }) => void) => void;
  onVastInstanceDestroyed: (callback: (payload: { id: number }) => void) => void;
  vastGetConfig: () => Promise<{ apiKey: string; costLimitUsd: number; autoStopOnLimit?: boolean }>;
  vastSaveConfig: (config: { apiKey: string; costLimitUsd: number; autoStopOnLimit?: boolean }) => Promise<{ success: boolean }>;
  vastGetSearchParams: () => Promise<import("../shared/types").VastSearchParams>;
  vastSaveSearchParams: (params: import("../shared/types").VastSearchParams) => Promise<{ success: boolean }>;
  vastValidateKey: () => Promise<{ success: boolean }>;
  vastGenerateSshKey: () => Promise<{ publicKey: string; privateKeyPath: string }>;
  vastRegisterSshKey: () => Promise<{ success: boolean }>;
  vastListTemplates: (filters?: { gpuName?: string; rentable?: boolean }) => Promise<import("../shared/types").VastTemplate[]>;
  vastListInstances: () => Promise<import("../shared/types").VastInstance[]>;
  vastStartInstance: (templateId: number | string, opts?: Record<string, unknown>) => Promise<unknown>;
  vastStopInstance: (instanceId: number) => Promise<{ success: boolean }>;
  vastDestroyInstance: (instanceId: number) => Promise<{ success: boolean }>;
  vastReconfigureSsh: (instanceId: number) => Promise<{ success: boolean; error?: string }>;
  vastRefreshCosts: () => Promise<import("../shared/types").CostHistory[]>;
  vastExportCosts: () => Promise<string>;
  getLoraOptions: () => Promise<string[]>;
  selectFolder: (initialPath?: string) => Promise<string | null>;
  selectFile: (initialPath?: string, filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  logToFile: (level: string, message: string) => Promise<{ success: boolean }>;
  getCrashLogPath: () => Promise<{ success: boolean; path: string; exists: boolean }>;
  getLogDirPath: () => Promise<{ success: boolean; path: string; exists: boolean }>;
  openCrashLog: () => Promise<{ success: boolean; path?: string; error?: string }>;
};

interface Window {
  api: Api;
}
