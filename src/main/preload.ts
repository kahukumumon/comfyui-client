import { contextBridge, ipcRenderer } from "electron";
import { Config, VastConfig, VastSearchParams } from "../shared/types";

contextBridge.exposeInMainWorld("api", {
  getConfig: (): Promise<Config> => ipcRenderer.invoke("get-config"),
  saveConfig: (config: Config): Promise<{ success: boolean }> =>
    ipcRenderer.invoke("save-config", config),
  startProcessing: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke("start-processing"),
  stopProcessing: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke("stop-processing"),
  onStatusUpdate: (callback: (payload: unknown) => void) =>
    ipcRenderer.on("status-update", (_event, payload) => callback(payload)),
  onLogUpdate: (callback: (payload: unknown) => void) =>
    ipcRenderer.on("log-update", (_event, payload) => callback(payload)),
  onError: (callback: (payload: unknown) => void) =>
    ipcRenderer.on("error-occurred", (_event, payload) => callback(payload)),
  onVastInstanceDestroyed: (callback: (payload: unknown) => void) =>
    ipcRenderer.on("vast-instance-destroyed", (_event, payload) => callback(payload)),
  vastGetConfig: (): Promise<VastConfig> => ipcRenderer.invoke("vast-get-config"),
  vastSaveConfig: (config: VastConfig): Promise<{ success: boolean }> =>
    ipcRenderer.invoke("vast-save-config", config),
  vastGetSearchParams: (): Promise<VastSearchParams> => ipcRenderer.invoke("vast-get-search-params"),
  vastSaveSearchParams: (params: VastSearchParams): Promise<{ success: boolean }> =>
    ipcRenderer.invoke("vast-save-search-params", params),
  vastValidateKey: (): Promise<{ success: boolean }> => ipcRenderer.invoke("vast-validate-key"),
  vastGenerateSshKey: (): Promise<{ publicKey: string; privateKeyPath: string }> =>
    ipcRenderer.invoke("vast-generate-ssh-key"),
  vastRegisterSshKey: (): Promise<{ success: boolean }> =>
    ipcRenderer.invoke("vast-register-ssh-key"),
  vastListTemplates: (filters?: { gpuName?: string }) =>
    ipcRenderer.invoke("vast-list-templates", filters),
  vastListInstances: () => ipcRenderer.invoke("vast-list-instances"),
  vastStartInstance: (templateId: number, opts?: Record<string, unknown>) =>
    ipcRenderer.invoke("vast-start-instance", templateId, opts),
  vastStopInstance: (instanceId: number) => ipcRenderer.invoke("vast-stop-instance", instanceId),
  vastDestroyInstance: (instanceId: number) => ipcRenderer.invoke("vast-destroy-instance", instanceId),
  vastReconfigureSsh: (instanceId: number) => ipcRenderer.invoke("vast-reconfigure-ssh", instanceId),
  vastRefreshCosts: () => ipcRenderer.invoke("vast-refresh-costs"),
  vastExportCosts: () => ipcRenderer.invoke("vast-export-costs"),
  getLoraOptions: (): Promise<string[]> => ipcRenderer.invoke("get-lora-options"),
  selectFolder: (initialPath?: string): Promise<string | null> =>
    ipcRenderer.invoke("select-folder", { initialPath }),
  selectFile: (initialPath?: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null> =>
    ipcRenderer.invoke("select-file", { initialPath, filters }),
  logToFile: (level: string, message: string) =>
    ipcRenderer.invoke("ui-log", { level, message }),
  getCrashLogPath: (): Promise<{ success: boolean; path: string; exists: boolean }> =>
    ipcRenderer.invoke("get-crash-log-path"),
  getLogDirPath: (): Promise<{ success: boolean; path: string; exists: boolean }> =>
    ipcRenderer.invoke("get-log-dir-path"),
  openCrashLog: (): Promise<{ success: boolean; path?: string; error?: string }> =>
    ipcRenderer.invoke("open-crash-log")
});
