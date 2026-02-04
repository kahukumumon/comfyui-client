/// <reference path="./global.d.ts" />

import { TabManager } from "./components/TabManager";
import { LogPanel } from "./components/LogPanel";
import { ServerList } from "./components/ServerList";
import { LoraManager } from "./components/LoraManager";
import { StatusPanel } from "./components/StatusPanel";
import { InstanceList } from "./components/VastPanel/InstanceList";
import { TemplateList } from "./components/VastPanel/TemplateList";
import { CostList } from "./components/VastPanel/CostList";
import type { ServerConfig } from "../shared/types";

const inputDir = document.getElementById("input-dir") as HTMLInputElement;
const workflow = document.getElementById("workflow") as HTMLInputElement;
const loopInput = document.getElementById("loop") as HTMLInputElement;
const sshUploadDir = document.getElementById("ssh-upload-dir") as HTMLInputElement;
const sshUploadBrowse = document.getElementById("ssh-upload-browse") as HTMLButtonElement;
const outputDir = document.getElementById("output-dir") as HTMLInputElement;
const outputDirBrowse = document.getElementById("output-dir-browse") as HTMLButtonElement;
const civitaiApiKey = document.getElementById("civitai-api-key") as HTMLInputElement;
const inputDirBrowse = document.getElementById("input-dir-browse") as HTMLButtonElement;
const workflowBrowse = document.getElementById("workflow-browse") as HTMLButtonElement;
const loraCommand = document.getElementById("lora-command") as HTMLTextAreaElement;

const vastApiKey = document.getElementById("vast-api-key") as HTMLInputElement;
const vastCostLimit = document.getElementById("vast-cost-limit") as HTMLInputElement;
const vastAutoStop = document.getElementById("vast-auto-stop") as HTMLInputElement;

const logPanel = new LogPanel("log-output", "log-filter", (entry, source) => {
  if (source === "ui") {
    void window.api.logToFile(entry.level, entry.message);
  }
});

const serverList = new ServerList("server-list");
const loraManager = new LoraManager("lora-list");
const statusPanel = new StatusPanel("status-list", "processed-count");
const instanceList = new InstanceList("vast-instances", (entry) => logPanel.append(entry));
const templateList = new TemplateList("vast-templates", "vast-gpu-filter", (entry) => logPanel.append(entry), async () => {
  // インスタンス起動後にインスタンスリストを更新
  await instanceList.refresh();
});
const costList = new CostList("vast-costs", (entry) => logPanel.append(entry));

const tabManager = new TabManager();

async function loadConfig(): Promise<void> {
  try {
    const config = await window.api.getConfig() as any;
    inputDir.value = config.input_dir ?? "";
    workflow.value = config.workflow ?? "";
    loopInput.value = String(config.loop ?? 1);
    loraManager.setSelections(config.lora_selections ?? []);
    sshUploadDir.value = config.ssh_upload_dir ?? "";
    outputDir.value = config.output_dir ?? "";
    loraCommand.value = config.lora_command ?? "";
    civitaiApiKey.value = config.civitai_api_key ?? "";

    const servers = (config.servers ?? []) as ServerConfig[];
    serverList.loadServers(servers);
  } catch (error) {
    // config.jsonが存在しない場合はデフォルト値を使用
    logPanel.append({ level: "warn", message: `Config file not found, using defaults: ${String(error)}` });
    inputDir.value = "";
    workflow.value = "";
    loopInput.value = "1";
    loraManager.setSelections([]);
    sshUploadDir.value = "";
    outputDir.value = "";
    loraCommand.value = "";
    civitaiApiKey.value = "";
    serverList.loadServers([]);
  }
}

async function saveConfig(): Promise<void> {
  const servers = serverList.getServers();
  await window.api.saveConfig({
    input_dir: inputDir.value,
    workflow: workflow.value,
    loop: Number(loopInput.value || 1),
    servers,
    lora_selections: loraManager.getSelections(),
    ssh_upload_dir: sshUploadDir.value,
    output_dir: outputDir.value,
    lora_command: loraCommand.value,
    civitai_api_key: civitaiApiKey.value
  });
  logPanel.append({ level: "info", message: "Config saved" });
}

async function loadLoraOptions(): Promise<void> {
  try {
    const options = await window.api.getLoraOptions();
    loraManager.renderOptions(options);
  } catch (error) {
    loraManager.showError("Failed to load trigger_folder_names.txt");
    logPanel.append({ level: "error", message: `Lora list load failed: ${String(error)}` });
  }
}

async function loadVastConfig(): Promise<void> {
  try {
    const config = await window.api.vastGetConfig();
    vastApiKey.value = config.apiKey ?? "";
    vastCostLimit.value = String(config.costLimitUsd ?? 0);
    vastAutoStop.checked = Boolean(config.autoStopOnLimit);
  } catch (error) {
    logPanel.append({ level: "warn", message: `Vast config not found, using defaults: ${String(error)}` });
    vastApiKey.value = "";
    vastCostLimit.value = "0";
    vastAutoStop.checked = false;
  }
}

async function saveVastConfig(): Promise<void> {
  logPanel.append({ level: "debug", message: "Clicked: Vast Save" });
  await window.api.vastSaveConfig({
    apiKey: vastApiKey.value,
    costLimitUsd: Number(vastCostLimit.value || 0),
    autoStopOnLimit: vastAutoStop.checked
  });
  logPanel.append({ level: "info", message: "Vast config saved" });
  await instanceList.refresh();
  await costList.refresh();
}

document.getElementById("add-server")?.addEventListener("click", () => {
  serverList.addServer();
});

document.getElementById("save-config")?.addEventListener("click", async () => {
  await saveConfig();
});

sshUploadBrowse?.addEventListener("click", async () => {
  const selected = await window.api.selectFolder(sshUploadDir.value.trim() || undefined);
  if (selected) {
    sshUploadDir.value = selected;
  }
});

outputDirBrowse?.addEventListener("click", async () => {
  const selected = await window.api.selectFolder(outputDir.value.trim() || undefined);
  if (selected) {
    outputDir.value = selected;
  }
});

inputDirBrowse?.addEventListener("click", async () => {
  const selected = await window.api.selectFolder(inputDir.value.trim() || undefined);
  if (selected) {
    inputDir.value = selected;
  }
});

workflowBrowse?.addEventListener("click", async () => {
  const selected = await window.api.selectFile(workflow.value.trim() || undefined, [
    { name: "JSON", extensions: ["json"] }
  ]);
  if (selected) {
    workflow.value = selected;
  }
});

const startButton = document.getElementById("start-processing") as HTMLButtonElement | null;
const stopButton = document.getElementById("stop-processing") as HTMLButtonElement | null;

startButton?.addEventListener("click", async () => {
  // 二重クリック防止
  if (startButton.disabled) return;
  startButton.disabled = true;

  try {
    const result = await window.api.startProcessing();
    if (!result.success) {
      logPanel.append({ level: "error", message: result.error ?? "Start failed" });
    }
  } finally {
    // 処理完了後にボタンを再有効化
    setTimeout(() => {
      startButton.disabled = false;
    }, 1000);
  }
});

stopButton?.addEventListener("click", async () => {
  // 二重クリック防止
  if (stopButton.disabled) return;
  stopButton.disabled = true;

  try {
    const result = await window.api.stopProcessing();
    if (!result.success) {
      logPanel.append({ level: "error", message: result.error ?? "Stop failed" });
    }
  } finally {
    // 処理完了後にボタンを再有効化
    setTimeout(() => {
      stopButton.disabled = false;
    }, 1000);
  }
});

document.getElementById("vast-save")?.addEventListener("click", async () => {
  await saveVastConfig();
});

document.getElementById("vast-validate")?.addEventListener("click", async () => {
  try {
    logPanel.append({ level: "debug", message: "Clicked: Vast Validate" });
    await window.api.vastValidateKey();
    logPanel.append({ level: "info", message: "Vast API key validated" });
  } catch (error) {
    logPanel.append({ level: "error", message: `Vast validate failed: ${String(error)}` });
  }
});

document.getElementById("vast-generate-key")?.addEventListener("click", async () => {
  try {
    logPanel.append({ level: "debug", message: "Clicked: SSH Generate Key" });
    await window.api.vastGenerateSshKey();
    logPanel.append({ level: "info", message: "SSH key generated" });
  } catch (error) {
    logPanel.append({ level: "error", message: `SSH key generation failed: ${String(error)}` });
  }
});

document.getElementById("vast-register-key")?.addEventListener("click", async () => {
  try {
    logPanel.append({ level: "debug", message: "Clicked: SSH Register Key" });
    await window.api.vastRegisterSshKey();
    logPanel.append({ level: "info", message: "SSH key registered" });
  } catch (error) {
    logPanel.append({ level: "error", message: `SSH key register failed: ${String(error)}` });
  }
});

document.getElementById("vast-refresh-instances")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "Clicked: Refresh Instances" });
  await instanceList.refresh();
});

document.getElementById("vast-search")?.addEventListener("click", async () => {
  const query = (document.getElementById("vast-template-search") as HTMLInputElement)?.value;
  logPanel.append({ level: "debug", message: `Clicked: Search Templates query=${query ?? ""}` });
  await templateList.refresh(query || undefined);
});

document.getElementById("vast-refresh-templates")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "Clicked: Refresh Templates" });
  await templateList.refresh();
});

document.getElementById("vast-refresh-costs")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "Clicked: Refresh Costs" });
  await costList.refresh();
});

document.getElementById("vast-export-costs")?.addEventListener("click", async () => {
  try {
    await costList.export();
  } catch (error) {
    logPanel.append({ level: "error", message: `Export costs failed: ${String(error)}` });
  }
});

document.getElementById("open-logs")?.addEventListener("click", async () => {
  try {
    const result = await window.api.openCrashLog();
    if (result.success) {
      logPanel.append({ level: "info", message: `Opened log folder: ${result.path}` });
    } else {
      logPanel.append({ level: "warn", message: `Could not open logs: ${result.error ?? "Unknown error"}` });
    }
  } catch (error) {
    logPanel.append({ level: "error", message: `Failed to open logs: ${String(error)}` });
  }
});

window.api.onStatusUpdate((payload) => {
  statusPanel.update(payload);
});

window.api.onLogUpdate((payload) => {
  logPanel.append(payload, "main");
});

window.api.onError((payload) => {
  logPanel.append({ level: "error", message: payload.error }, "main");
});

window.api.onVastInstanceDestroyed(async (payload) => {
  logPanel.append({ level: "warn", message: `Instance ${payload.id} destroyed by SSH failure. Refreshing list...` }, "main");
  await instanceList.refresh();
});

void (async () => {
  await loadConfig();
  await loadLoraOptions();
})();
void loadVastConfig();
void instanceList.refresh();
