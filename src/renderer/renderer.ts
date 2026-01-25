const $ = (selector: string) => document.querySelector(selector) as HTMLElement | null;

const inputDir = $("#input-dir") as HTMLInputElement;
const workflow = $("#workflow") as HTMLInputElement;
const loopInput = $("#loop") as HTMLInputElement;
const sshUploadDir = $("#ssh-upload-dir") as HTMLInputElement;
const sshUploadBrowse = $("#ssh-upload-browse") as HTMLButtonElement;
const inputDirBrowse = $("#input-dir-browse") as HTMLButtonElement;
const workflowBrowse = $("#workflow-browse") as HTMLButtonElement;
const serverList = $("#server-list") as HTMLDivElement;
const statusList = $("#status-list") as HTMLDivElement;
const processedCount = $("#processed-count") as HTMLSpanElement;
const logOutput = $("#log-output") as HTMLDivElement;
const logFilter = $("#log-filter") as HTMLSelectElement;
const loraList = $("#lora-list") as HTMLDivElement;
const loraCommand = $("#lora-command") as HTMLTextAreaElement;

const vastApiKey = $("#vast-api-key") as HTMLInputElement;
const vastCostLimit = $("#vast-cost-limit") as HTMLInputElement;
const vastAutoStop = $("#vast-auto-stop") as HTMLInputElement;
const vastInstances = $("#vast-instances") as HTMLDivElement;
const vastTemplates = $("#vast-templates") as HTMLDivElement;
const vastCosts = $("#vast-costs") as HTMLDivElement;
const vastGpuFilter = $("#vast-gpu-filter") as HTMLSelectElement;
const vastTemplateId = $("#vast-template-id") as HTMLInputElement;
const DEFAULT_VAST_GPU = "RTX 4090";
let hasAppliedDefaultVastGpu = false;

const tabs = document.querySelectorAll("[data-tab]");
const tabSections = {
  comfy: $("#tab-comfy"),
  vast: $("#tab-vast"),
  costs: $("#tab-costs")
} as Record<string, HTMLElement | null>;

type LogEntry = { level: string; message: string };
const logEntries: LogEntry[] = [];
const logLevelPriority: Record<string, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};
let loraSelections = new Set<string>();

function setListState(container: HTMLElement, message: string): void {
  container.innerHTML = "";
  const item = document.createElement("div");
  item.className = "list-item";
  item.textContent = message;
  container.appendChild(item);
}

function syncLoraCheckboxes(): void {
  if (!loraList) {
    return;
  }
  for (const checkbox of Array.from(loraList.querySelectorAll("input[type='checkbox']"))) {
    const input = checkbox as HTMLInputElement;
    input.checked = loraSelections.has(input.value);
  }
}

function renderLoraOptions(options: string[]): void {
  if (!loraList) {
    return;
  }
  loraList.innerHTML = "";
  if (!options || options.length === 0) {
    const empty = document.createElement("div");
    empty.className = "lora-empty";
    empty.textContent = "trigger_folder_names.txt is empty.";
    loraList.appendChild(empty);
    return;
  }
  for (const option of options) {
    const label = document.createElement("label");
    label.className = "lora-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = option;
    checkbox.checked = loraSelections.has(option);

    const text = document.createElement("span");
    text.textContent = option;

    label.appendChild(checkbox);
    label.appendChild(text);
    loraList.appendChild(label);
  }
}

function collectLoraSelections(): string[] {
  if (!loraList) {
    return Array.from(loraSelections);
  }
  return Array.from(loraList.querySelectorAll("input[type='checkbox']"))
    .map((element) => element as HTMLInputElement)
    .filter((input) => input.checked)
    .map((input) => input.value.trim())
    .filter(Boolean);
}

async function loadLoraOptions(): Promise<void> {
  if (!loraList) {
    return;
  }
  try {
    const options = await window.api.getLoraOptions();
    renderLoraOptions(options);
  } catch (error) {
    loraList.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "lora-empty";
    empty.textContent = "Failed to load trigger_folder_names.txt";
    loraList.appendChild(empty);
    appendLog({ level: "error", message: `Lora list load failed: ${String(error)}` });
  }
}

for (const tabButton of Array.from(tabs)) {
  tabButton.addEventListener("click", () => {
    const tab = tabButton.getAttribute("data-tab");
    if (!tab) {
      return;
    }
    for (const section of Object.values(tabSections)) {
      section?.classList.remove("active");
    }
    tabSections[tab]?.classList.add("active");
  });
}

function createServerRow(server?: { id: string; url: string }): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "server-row";

  const idInput = document.createElement("input");
  idInput.placeholder = "server-id";
  idInput.value = server?.id ?? "";

  const urlInput = document.createElement("input");
  urlInput.placeholder = "http://127.0.0.1:8188";
  urlInput.value = server?.url ?? "";

  const removeButton = document.createElement("button");
  removeButton.textContent = "Remove";
  removeButton.className = "ghost";
  removeButton.addEventListener("click", () => {
    row.remove();
  });

  row.appendChild(idInput);
  row.appendChild(urlInput);
  row.appendChild(removeButton);
  return row;
}

async function loadConfig(): Promise<void> {
  const config = await window.api.getConfig();
  inputDir.value = config.input_dir ?? "";
  workflow.value = config.workflow ?? "";
  loopInput.value = String(config.loop ?? 1);
  loraSelections = new Set(config.lora_selections ?? []);
  sshUploadDir.value = config.ssh_upload_dir ?? "";
  loraCommand.value = config.lora_command ?? "";

  serverList.innerHTML = "";
  for (const server of config.servers ?? []) {
    serverList.appendChild(createServerRow(server));
  }
  syncLoraCheckboxes();
}

async function saveConfig(): Promise<void> {
  const servers = Array.from(serverList.querySelectorAll(".server-row")).map((row) => {
    const inputs = row.querySelectorAll("input");
    return {
      id: (inputs[0] as HTMLInputElement).value,
      url: (inputs[1] as HTMLInputElement).value
    };
  });
  await window.api.saveConfig({
    input_dir: inputDir.value,
    workflow: workflow.value,
    loop: Number(loopInput.value || 1),
    servers,
    lora_selections: collectLoraSelections(),
    ssh_upload_dir: sshUploadDir.value,
    lora_command: loraCommand.value
  });
  appendLog({ level: "info", message: "Config saved" });
}

function updateStatus(payload: { serverStatus: Record<string, { pending: number; running: number }>; processedImages: number }): void {
  statusList.innerHTML = "";
  for (const [serverId, status] of Object.entries(payload.serverStatus)) {
    const item = document.createElement("div");
    item.className = "status-item";
    item.textContent = `${serverId}: pending ${status.pending}, running ${status.running}`;
    statusList.appendChild(item);
  }
  processedCount.textContent = String(payload.processedImages);
}

function appendLog(payload: { level: string; message: string }, source: "ui" | "main" = "ui"): void {
  logEntries.push({ level: payload.level, message: payload.message });
  if (logEntries.length > 500) {
    logEntries.shift();
  }
  renderLogs();
  if (source === "ui") {
    void window.api.logToFile(payload.level, payload.message);
  }
}

function renderLogs(): void {
  const minLevel = logFilter?.value ?? "info";
  const minPriority = logLevelPriority[minLevel] ?? 20;
  logOutput.innerHTML = "";
  for (const entry of logEntries) {
    const priority = logLevelPriority[entry.level] ?? 0;
    if (priority < minPriority) {
      continue;
    }
    const line = document.createElement("div");
    line.textContent = `[${entry.level}] ${entry.message}`;
    logOutput.appendChild(line);
  }
  logOutput.scrollTop = logOutput.scrollHeight;
}

async function loadVastConfig(): Promise<void> {
  const config = await window.api.vastGetConfig();
  vastApiKey.value = config.apiKey ?? "";
  vastCostLimit.value = String(config.costLimitUsd ?? 0);
  vastAutoStop.checked = Boolean(config.autoStopOnLimit);
}

async function refreshInstances(): Promise<void> {
  try {
    setListState(vastInstances, "Loading instances...");
    const instances = await window.api.vastListInstances();
    if (!instances || instances.length === 0) {
      setListState(vastInstances, "No instances found.");
      appendLog({ level: "debug", message: "Instances refreshed: 0 items" });
      return;
    }
    vastInstances.innerHTML = "";
    for (const instance of instances) {
      const item = document.createElement("div");
      item.className = "list-item";
      item.textContent = JSON.stringify(instance);
      vastInstances.appendChild(item);
    }
    appendLog({ level: "debug", message: `Instances refreshed: ${instances.length} items` });
  } catch (error) {
    appendLog({ level: "error", message: `Vast list instances failed: ${String(error)}` });
    setListState(vastInstances, "Failed to load instances.");
  }
}

async function refreshTemplates(query?: string): Promise<void> {
  try {
    setListState(vastTemplates, "Loading templates...");
    let filterValue = vastGpuFilter?.value ?? "all";
    const queryValue = query?.trim();
    let gpuName: string | undefined;
    if (queryValue) {
      const upper = queryValue.toUpperCase();
      if (upper.includes("4090")) {
        gpuName = "RTX 4090";
      } else if (upper.includes("5090")) {
        gpuName = "RTX 5090";
      } else if (upper.startsWith("RTX")) {
        gpuName = queryValue;
      }
    } else {
      if ((!filterValue || filterValue === "all") && !hasAppliedDefaultVastGpu && vastGpuFilter) {
        vastGpuFilter.value = DEFAULT_VAST_GPU;
        hasAppliedDefaultVastGpu = true;
      }
      filterValue = vastGpuFilter?.value ?? "all";
      if (filterValue !== "all") {
        gpuName = filterValue;
      }
    }

    type VastTemplateLike = Record<string, unknown>;
    const templatesResult = (await window.api.vastListTemplates({ gpuName, rentable: true })) as
      | VastTemplateLike[]
      | { offers?: VastTemplateLike[] };
    const templates = Array.isArray(templatesResult)
      ? templatesResult
      : Array.isArray(templatesResult?.offers)
        ? templatesResult.offers
        : [];
    let filtered = templates.filter((template) => Boolean(template["rentable"]));
    if (filterValue !== "all") {
      const filterValueLower = filterValue.toLowerCase();
      filtered = filtered.filter((template) => {
        const gpuName = String(template["gpu_name"] ?? "").toLowerCase();
        const numGpus = Number(template["num_gpus"] ?? template["gpus"] ?? 0);
        return gpuName.includes(filterValueLower) && (Number.isNaN(numGpus) || numGpus === 1);
      });
    }
    if (!filtered || filtered.length === 0) {
      setListState(vastTemplates, "No templates found.");
      appendLog({ level: "debug", message: "Templates refreshed: 0 items" });
      return;
    }
    vastTemplates.innerHTML = "";
    for (const template of filtered) {
      const item = document.createElement("div");
      item.className = "list-item template-card";

      const header = document.createElement("div");
      header.className = "template-card-header";

      const title = document.createElement("div");
      title.className = "template-card-title";
      const gpuName = String(template["gpu_name"] ?? "Unknown GPU");
      const numGpus = Number(template["num_gpus"] ?? template["gpus"] ?? 0);
      title.textContent = `${gpuName}${numGpus ? ` (${numGpus}x)` : ""}`;

      const subtitle = document.createElement("div");
      subtitle.className = "template-card-subtitle";
      const templateId = template["id"] ?? template["bundle_id"] ?? template["ask_contract_id"] ?? "";
      const machineId = template["machine_id"] ?? "";
      subtitle.textContent = machineId ? `machine_id ${machineId}` : "machine_id -";

      header.appendChild(title);
      header.appendChild(subtitle);
      item.appendChild(header);

      const table = document.createElement("table");
      table.className = "template-metrics";

      const getMetric = (keys: string[]): unknown => {
        for (const key of keys) {
          const value = template[key];
          if (value !== undefined && value !== null) {
            return value;
          }
        }
        return undefined;
      };

      const formatTrimmed = (num: number, fractionDigits = 4): string => {
        const fixed = num.toFixed(fractionDigits);
        return fixed.replace(/\.?0+$/, "");
      };

      const formatValue = (value: unknown, metricKey?: string): string => {
        if (value === undefined || value === null || value === "") {
          return "-";
        }
        if (typeof value === "number" && Number.isFinite(value)) {
          switch (metricKey) {
            case "cpu_cores_effective":
              return String(Math.floor(value));
            case "cpu_ram": {
              const gb = value / 1000;
              return `${formatTrimmed(gb, 2)}GB`;
            }
            case "inet_down":
            case "inet_up":
              return `${Math.round(value).toLocaleString("en-US")} Mbps`;
            case "inet_up_cost":
            case "inet_down_cost": {
              const perGb = value * 1000;
              return `$${formatTrimmed(perGb, 4)} /GB`;
            }
            default:
              return `$${formatTrimmed(value, 4)} /時`;
          }
        }
        return String(value);
      };

      const addRow = (
        leftLabel: string,
        leftValue: unknown,
        rightLabel: string,
        rightValue: unknown,
        leftMetricKey?: string,
        rightMetricKey?: string
      ): void => {
        const row = document.createElement("tr");

        const leftLabelCell = document.createElement("td");
        leftLabelCell.className = "label";
        leftLabelCell.textContent = leftLabel;

        const leftValueCell = document.createElement("td");
        leftValueCell.className = "value";
        leftValueCell.textContent = formatValue(leftValue, leftMetricKey);

        const rightLabelCell = document.createElement("td");
        rightLabelCell.className = "label";
        rightLabelCell.textContent = rightLabel;

        const rightValueCell = document.createElement("td");
        rightValueCell.className = "value";
        rightValueCell.textContent = formatValue(rightValue, rightMetricKey);

        const actionCell = document.createElement("td");
        actionCell.className = "action";

        row.appendChild(leftLabelCell);
        row.appendChild(leftValueCell);
        row.appendChild(rightLabelCell);
        row.appendChild(rightValueCell);
        row.appendChild(actionCell);
        table.appendChild(row);
      };

      addRow(
        "cpu_cores_effective",
        getMetric(["cpu_cores_effective"]),
        "gpuCostPerHour",
        getMetric(["dph_base"]),
        "cpu_cores_effective",
        "dph_base"
      );
      addRow(
        "cpu_ram",
        getMetric(["cpu_ram"]),
        "diskHour",
        getMetric(["storage_total_cost"]),
        "cpu_ram",
        "storage_total_cost"
      );
      addRow(
        "inet_down",
        getMetric(["inet_down"]),
        "internet_up_cost_per_gb",
        getMetric(["inet_up_cost"]),
        "inet_down",
        "inet_up_cost"
      );
      addRow(
        "inet_up",
        getMetric(["inet_up"]),
        "internet_down_cost_per_gb",
        getMetric(["inet_down_cost"]),
        "inet_up",
        "inet_down_cost"
      );

      const startButton = document.createElement("button");
      startButton.className = "primary template-start";
      startButton.textContent = "起動";
      const templateIdValue = String(templateId ?? "").trim();
      if (!templateIdValue) {
        startButton.disabled = true;
        startButton.title = "IDがありません";
      } else {
        startButton.addEventListener("click", async () => {
          appendLog({ level: "debug", message: `Clicked: Start Template id=${templateIdValue}` });
          try {
            await window.api.vastStartInstance(templateIdValue);
            appendLog({ level: "info", message: `Instance start requested: ${templateIdValue}` });
            await refreshInstances();
          } catch (error) {
            appendLog({ level: "error", message: `Start template failed: ${String(error)}` });
          }
        });
      }

      const actionRow = document.createElement("tr");
      for (let index = 0; index < 4; index += 1) {
        const cell = document.createElement("td");
        cell.className = index % 2 === 0 ? "label" : "value";
        cell.textContent = "";
        actionRow.appendChild(cell);
      }
      const actionCell = document.createElement("td");
      actionCell.className = "action";
      actionCell.appendChild(startButton);
      actionRow.appendChild(actionCell);
      table.appendChild(actionRow);

      item.appendChild(table);
      vastTemplates.appendChild(item);
    }
    appendLog({ level: "debug", message: `Templates refreshed: ${filtered.length} items` });
  } catch (error) {
    appendLog({ level: "error", message: `Vast list templates failed: ${String(error)}` });
    setListState(vastTemplates, "Failed to load templates.");
  }
}

async function refreshCosts(): Promise<void> {
  try {
    setListState(vastCosts, "Loading cost history...");
    const costs = await window.api.vastRefreshCosts();
    if (!costs || costs.length === 0) {
      setListState(vastCosts, "No cost history.");
      appendLog({ level: "debug", message: "Costs refreshed: 0 items" });
      return;
    }
    vastCosts.innerHTML = "";
    for (const cost of costs) {
      const item = document.createElement("div");
      item.className = "list-item";
      item.textContent = JSON.stringify(cost);
      vastCosts.appendChild(item);
    }
    appendLog({ level: "debug", message: `Costs refreshed: ${costs.length} items` });
  } catch (error) {
    appendLog({ level: "error", message: `Vast refresh costs failed: ${String(error)}` });
    setListState(vastCosts, "Failed to load costs.");
  }
}

$("#add-server")?.addEventListener("click", () => {
  serverList.appendChild(createServerRow());
});

$("#save-config")?.addEventListener("click", async () => {
  await saveConfig();
});

sshUploadBrowse?.addEventListener("click", async () => {
  const selected = await window.api.selectFolder(sshUploadDir.value.trim() || undefined);
  if (selected) {
    sshUploadDir.value = selected;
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

$("#start-processing")?.addEventListener("click", async () => {
  const result = await window.api.startProcessing();
  if (!result.success) {
    appendLog({ level: "error", message: result.error ?? "Start failed" });
  }
});

$("#stop-processing")?.addEventListener("click", async () => {
  const result = await window.api.stopProcessing();
  if (!result.success) {
    appendLog({ level: "error", message: result.error ?? "Stop failed" });
  }
});

$("#vast-save")?.addEventListener("click", async () => {
  appendLog({ level: "debug", message: "Clicked: Vast Save" });
  await window.api.vastSaveConfig({
    apiKey: vastApiKey.value,
    costLimitUsd: Number(vastCostLimit.value || 0),
    autoStopOnLimit: vastAutoStop.checked
  });
  appendLog({ level: "info", message: "Vast config saved" });
  await refreshInstances();
  await refreshCosts();
});

$("#vast-validate")?.addEventListener("click", async () => {
  try {
    appendLog({ level: "debug", message: "Clicked: Vast Validate" });
    await window.api.vastValidateKey();
    appendLog({ level: "info", message: "Vast API key validated" });
  } catch (error) {
    appendLog({ level: "error", message: `Vast validate failed: ${String(error)}` });
  }
});

$("#vast-generate-key")?.addEventListener("click", async () => {
  try {
    appendLog({ level: "debug", message: "Clicked: SSH Generate Key" });
    await window.api.vastGenerateSshKey();
    appendLog({ level: "info", message: "SSH key generated" });
  } catch (error) {
    appendLog({ level: "error", message: `SSH key generation failed: ${String(error)}` });
  }
});

$("#vast-register-key")?.addEventListener("click", async () => {
  try {
    appendLog({ level: "debug", message: "Clicked: SSH Register Key" });
    await window.api.vastRegisterSshKey();
    appendLog({ level: "info", message: "SSH key registered" });
  } catch (error) {
    appendLog({ level: "error", message: `SSH key register failed: ${String(error)}` });
  }
});

$("#vast-refresh-instances")?.addEventListener("click", async () => {
  appendLog({ level: "debug", message: "Clicked: Refresh Instances" });
  await refreshInstances();
});

$("#vast-search")?.addEventListener("click", async () => {
  const query = (document.querySelector("#vast-template-search") as HTMLInputElement)?.value;
  appendLog({ level: "debug", message: `Clicked: Search Templates query=${query ?? ""}` });
  await refreshTemplates(query || undefined);
});

$("#vast-refresh-templates")?.addEventListener("click", async () => {
  appendLog({ level: "debug", message: "Clicked: Refresh Templates" });
  await refreshTemplates();
});

$("#vast-start-template")?.addEventListener("click", async () => {
  const templateIdValue = vastTemplateId?.value?.trim();
  if (!templateIdValue) {
    appendLog({ level: "warn", message: "Template ID is empty" });
    return;
  }
  appendLog({ level: "debug", message: `Clicked: Start Template id=${templateIdValue}` });
  try {
    await window.api.vastStartInstance(templateIdValue);
    appendLog({ level: "info", message: `Instance start requested: ${templateIdValue}` });
    await refreshInstances();
  } catch (error) {
    appendLog({ level: "error", message: `Start template failed: ${String(error)}` });
  }
});

$("#vast-refresh-costs")?.addEventListener("click", async () => {
  appendLog({ level: "debug", message: "Clicked: Refresh Costs" });
  await refreshCosts();
});

$("#vast-export-costs")?.addEventListener("click", async () => {
  try {
    const exportPath = await window.api.vastExportCosts();
    appendLog({ level: "info", message: `Costs exported: ${exportPath}` });
  } catch (error) {
    appendLog({ level: "error", message: `Export costs failed: ${String(error)}` });
  }
});

window.api.onStatusUpdate(updateStatus);
window.api.onLogUpdate((payload: { level: string; message: string }) => appendLog(payload, "main"));
window.api.onError((payload: { error: string }) =>
  appendLog({ level: "error", message: payload.error }, "main")
);

logFilter?.addEventListener("change", () => {
  renderLogs();
});

void (async () => {
  await loadConfig();
  await loadLoraOptions();
})();
void loadVastConfig();
void refreshInstances();
