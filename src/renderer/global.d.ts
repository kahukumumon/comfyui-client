type Api = {
  getConfig: () => Promise<{ input_dir: string; workflow: string; loop: number; servers: { id: string; url: string }[] }>;
  saveConfig: (config: { input_dir: string; workflow: string; loop: number; servers: { id: string; url: string }[] }) => Promise<{ success: boolean }>;
  startProcessing: () => Promise<{ success: boolean; error?: string }>;
  stopProcessing: () => Promise<{ success: boolean; error?: string }>;
  onStatusUpdate: (callback: (payload: { serverStatus: Record<string, { pending: number; running: number }>; processedImages: number }) => void) => void;
  onLogUpdate: (callback: (payload: { level: string; message: string }) => void) => void;
  onError: (callback: (payload: { error: string }) => void) => void;
  vastGetConfig: () => Promise<{ apiKey: string; costLimitUsd: number; autoStopOnLimit?: boolean }>;
  vastSaveConfig: (config: { apiKey: string; costLimitUsd: number; autoStopOnLimit?: boolean }) => Promise<{ success: boolean }>;
  vastValidateKey: () => Promise<{ success: boolean }>;
  vastGenerateSshKey: () => Promise<{ publicKey: string; privateKeyPath: string }>;
  vastRegisterSshKey: () => Promise<{ success: boolean }>;
  vastListTemplates: (filters?: { gpuName?: string; rentable?: boolean }) => Promise<unknown[]>;
  vastListInstances: () => Promise<unknown[]>;
  vastStartInstance: (templateId: number | string, opts?: Record<string, unknown>) => Promise<unknown>;
  vastStopInstance: (instanceId: number) => Promise<{ success: boolean }>;
  vastDestroyInstance: (instanceId: number) => Promise<{ success: boolean }>;
  vastRefreshCosts: () => Promise<unknown[]>;
  vastExportCosts: () => Promise<string>;
  logToFile: (level: string, message: string) => Promise<{ success: boolean }>;
};

interface Window {
  api: Api;
}
