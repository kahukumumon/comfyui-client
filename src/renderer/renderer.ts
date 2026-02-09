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
    logPanel.append({ level: "warn", message: `設定ファイルが見つかりません。デフォルト値を使用します: ${String(error)}` });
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
  logPanel.append({ level: "info", message: "設定を保存しました" });
}

async function loadLoraOptions(): Promise<void> {
  try {
    const options = await window.api.getLoraOptions();
    loraManager.renderOptions(options);
  } catch (error) {
    loraManager.showError("trigger_folder_names.txt の読み込みに失敗しました");
    logPanel.append({ level: "error", message: `Lora一覧読み込み失敗: ${String(error)}` });
  }
}

async function loadVastConfig(): Promise<void> {
  try {
    const config = await window.api.vastGetConfig();
    vastApiKey.value = config.apiKey ?? "";
    vastCostLimit.value = String(config.costLimitUsd ?? 0);
    vastAutoStop.checked = Boolean(config.autoStopOnLimit);

    // 検索パラメータを読み込む
    const searchParams = await window.api.vastGetSearchParams();
    if (searchParams.minCpuCores) {
      const el = document.getElementById("vast-min-cpu-cores") as HTMLInputElement;
      if (el) el.value = String(searchParams.minCpuCores);
    }
    if (searchParams.minCpuRam) {
      const el = document.getElementById("vast-min-cpu-ram") as HTMLInputElement;
      if (el) el.value = String(searchParams.minCpuRam);
    }
    if (searchParams.minInetDown) {
      const el = document.getElementById("vast-min-inet-down") as HTMLInputElement;
      if (el) el.value = String(searchParams.minInetDown);
    }
    if (searchParams.minInetUp) {
      const el = document.getElementById("vast-min-inet-up") as HTMLInputElement;
      if (el) el.value = String(searchParams.minInetUp);
    }
    if (searchParams.maxDphBase) {
      const el = document.getElementById("vast-max-dph") as HTMLInputElement;
      if (el) el.value = String(searchParams.maxDphBase);
    }
    if (searchParams.maxStorageCost) {
      const el = document.getElementById("vast-max-storage-cost") as HTMLInputElement;
      if (el) el.value = String(searchParams.maxStorageCost);
    }
    if (searchParams.maxInetUpCost) {
      const el = document.getElementById("vast-max-inet-up-cost") as HTMLInputElement;
      if (el) el.value = String(searchParams.maxInetUpCost);
    }
    if (searchParams.maxInetDownCost) {
      const el = document.getElementById("vast-max-inet-down-cost") as HTMLInputElement;
      if (el) el.value = String(searchParams.maxInetDownCost);
    }
  } catch (error) {
    logPanel.append({ level: "warn", message: `Vast設定が見つかりません。デフォルト値を使用します: ${String(error)}` });
    vastApiKey.value = "";
    vastCostLimit.value = "0";
    vastAutoStop.checked = false;
  }
}

async function saveVastConfig(): Promise<void> {
  logPanel.append({ level: "debug", message: "クリック: Vast保存" });
  await window.api.vastSaveConfig({
    apiKey: vastApiKey.value,
    costLimitUsd: Number(vastCostLimit.value || 0),
    autoStopOnLimit: vastAutoStop.checked
  });
  logPanel.append({ level: "info", message: "Vast設定を保存しました" });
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
    logPanel.append({ level: "debug", message: "クリック: Vast検証" });
    await window.api.vastValidateKey();
    logPanel.append({ level: "info", message: "Vast API キーを検証しました" });
  } catch (error) {
    logPanel.append({ level: "error", message: `Vast検証失敗: ${String(error)}` });
  }
});

document.getElementById("vast-generate-key")?.addEventListener("click", async () => {
  try {
    logPanel.append({ level: "debug", message: "クリック: SSHキー生成" });
    await window.api.vastGenerateSshKey();
    logPanel.append({ level: "info", message: "SSH キーを生成しました" });
  } catch (error) {
    logPanel.append({ level: "error", message: `SSH キー生成失敗: ${String(error)}` });
  }
});

document.getElementById("vast-register-key")?.addEventListener("click", async () => {
  try {
    logPanel.append({ level: "debug", message: "クリック: SSHキー登録" });
    await window.api.vastRegisterSshKey();
    logPanel.append({ level: "info", message: "SSH キーを登録しました" });
  } catch (error) {
    logPanel.append({ level: "error", message: `SSH キー登録失敗: ${String(error)}` });
  }
});

document.getElementById("vast-refresh-instances")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "クリック: インスタンス更新" });
  await instanceList.refresh();
});

document.getElementById("vast-search")?.addEventListener("click", async () => {
  const query = (document.getElementById("vast-template-search") as HTMLInputElement)?.value;
  logPanel.append({ level: "debug", message: `クリック: テンプレート検索 query=${query ?? ""}` });
  await templateList.refresh(query || undefined);
});

document.getElementById("vast-refresh-templates")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "クリック: テンプレート更新" });

  // 検索パラメータを保存
  try {
    const minCpuCores = Number((document.getElementById("vast-min-cpu-cores") as HTMLInputElement)?.value || 0);
    const minCpuRam = Number((document.getElementById("vast-min-cpu-ram") as HTMLInputElement)?.value || 0);
    const minInetDown = Number((document.getElementById("vast-min-inet-down") as HTMLInputElement)?.value || 0);
    const minInetUp = Number((document.getElementById("vast-min-inet-up") as HTMLInputElement)?.value || 0);
    const maxDphBase = Number((document.getElementById("vast-max-dph") as HTMLInputElement)?.value || 0);
    const maxStorageCost = Number((document.getElementById("vast-max-storage-cost") as HTMLInputElement)?.value || 0);
    const maxInetUpCost = Number((document.getElementById("vast-max-inet-up-cost") as HTMLInputElement)?.value || 0);
    const maxInetDownCost = Number((document.getElementById("vast-max-inet-down-cost") as HTMLInputElement)?.value || 0);

    const searchParams = {
      minCpuCores: minCpuCores || undefined,
      minCpuRam: minCpuRam || undefined,
      minInetDown: minInetDown || undefined,
      minInetUp: minInetUp || undefined,
      maxDphBase: maxDphBase || undefined,
      maxStorageCost: maxStorageCost || undefined,
      maxInetUpCost: maxInetUpCost || undefined,
      maxInetDownCost: maxInetDownCost || undefined
    };

    await window.api.vastSaveSearchParams(searchParams);
    logPanel.append({ level: "info", message: "検索パラメータを保存しました" });
  } catch (error) {
    logPanel.append({ level: "error", message: `検索パラメータ保存失敗: ${String(error)}` });
  }

  await templateList.refresh();
});

document.getElementById("vast-clear-filters")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "クリック: フィルタクリア" });

  // Clear all filter inputs
  const filterIds = [
    "vast-min-cpu-ram",
    "vast-min-cpu-cores",
    "vast-max-dph",
    "vast-min-inet-down",
    "vast-min-inet-up",
    "vast-max-storage-cost",
    "vast-max-inet-up-cost",
    "vast-max-inet-down-cost"
  ];

  filterIds.forEach(id => {
    const el = document.getElementById(id) as HTMLInputElement;
    if (el) el.value = "";
  });

  logPanel.append({ level: "info", message: "フィルタをクリアしました" });
});

document.getElementById("vast-refresh-costs")?.addEventListener("click", async () => {
  logPanel.append({ level: "debug", message: "クリック: コスト更新" });
  await costList.refresh();
});

document.getElementById("vast-export-costs")?.addEventListener("click", async () => {
  try {
    await costList.export();
  } catch (error) {
    logPanel.append({ level: "error", message: `コスト出力失敗: ${String(error)}` });
  }
});

document.getElementById("open-logs")?.addEventListener("click", async () => {
  try {
    const result = await window.api.openCrashLog();
    if (result.success) {
      logPanel.append({ level: "info", message: `ログフォルダを開きました: ${result.path}` });
    } else {
      logPanel.append({ level: "warn", message: `ログを開けませんでした: ${result.error ?? "不明なエラー"}` });
    }
  } catch (error) {
    logPanel.append({ level: "error", message: `ログオープン失敗: ${String(error)}` });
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
  logPanel.append({ level: "warn", message: `インスタンス ${payload.id} がSSHエラーで破棄されました。リストを更新します...` }, "main");
  await instanceList.refresh();
});

void (async () => {
  await loadConfig();
  await loadLoraOptions();
})();
void loadVastConfig();
void instanceList.refresh();
