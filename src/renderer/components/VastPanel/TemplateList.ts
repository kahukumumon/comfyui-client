import type { VastTemplate, VastInstance, LogEntry } from "../../../shared/types";
import { formatValue, formatTrimmed } from "../../utils/formatters";
import { setListState } from "../../utils/dom";

const DEFAULT_VAST_GPU = "RTX 4090";

export class TemplateList {
  private container: HTMLDivElement;
  private gpuFilter: HTMLSelectElement;
  private onLog: (entry: LogEntry) => void;
  private hasAppliedDefaultGpu: boolean = false;
  private onInstanceStarted?: () => Promise<void>;

  // Filter input elements
  private minCpuRam?: HTMLInputElement;
  private minCpuCores?: HTMLInputElement;
  private maxDph?: HTMLInputElement;
  private minInetDown?: HTMLInputElement;
  private minInetUp?: HTMLInputElement;
  private maxStorageCost?: HTMLInputElement;
  private maxInetUpCost?: HTMLInputElement;
  private maxInetDownCost?: HTMLInputElement;

  constructor(
    containerId: string,
    gpuFilterId: string,
    onLog: (entry: LogEntry) => void,
    onInstanceStarted?: () => Promise<void>
  ) {
    const containerEl = document.getElementById(containerId) as HTMLDivElement;
    const filterEl = document.getElementById(gpuFilterId) as HTMLSelectElement;

    if (!containerEl || !filterEl) {
      throw new Error(`TemplateList: Elements not found - container:${containerId}, filter:${gpuFilterId}`);
    }

    this.container = containerEl;
    this.gpuFilter = filterEl;
    this.onLog = onLog;
    this.onInstanceStarted = onInstanceStarted;

    // Initialize filter input elements
    this.minCpuRam = document.getElementById("vast-min-cpu-ram") as HTMLInputElement;
    this.minCpuCores = document.getElementById("vast-min-cpu-cores") as HTMLInputElement;
    this.maxDph = document.getElementById("vast-max-dph") as HTMLInputElement;
    this.minInetDown = document.getElementById("vast-min-inet-down") as HTMLInputElement;
    this.minInetUp = document.getElementById("vast-min-inet-up") as HTMLInputElement;
    this.maxStorageCost = document.getElementById("vast-max-storage-cost") as HTMLInputElement;
    this.maxInetUpCost = document.getElementById("vast-max-inet-up-cost") as HTMLInputElement;
    this.maxInetDownCost = document.getElementById("vast-max-inet-down-cost") as HTMLInputElement;
  }

  async refresh(query?: string): Promise<void> {
    try {
      setListState(this.container, "テンプレートを読み込み中...");
      const gpuName = this.resolveGpuName(query);

      // Build filter object from all filter inputs
      const filters: Record<string, string | number | boolean | undefined> = {
        gpuName,
        rentable: true
      };

      // Add numeric filters if specified
      // Min filters
      if (this.minCpuRam?.value) filters.minCpuRam = Number(this.minCpuRam.value);
      if (this.minCpuCores?.value) filters.minCpuCores = Number(this.minCpuCores.value);
      if (this.minInetDown?.value) filters.minInetDown = Number(this.minInetDown.value);
      if (this.minInetUp?.value) filters.minInetUp = Number(this.minInetUp.value);

      // Max filters (cost-related)
      if (this.maxDph?.value) filters.maxDphBase = Number(this.maxDph.value);
      if (this.maxStorageCost?.value) filters.maxStorageCost = Number(this.maxStorageCost.value);
      if (this.maxInetUpCost?.value) filters.maxInetUpCost = Number(this.maxInetUpCost.value);
      if (this.maxInetDownCost?.value) filters.maxInetDownCost = Number(this.maxInetDownCost.value);

      const [templatesResult, instances] = await Promise.all([
        window.api.vastListTemplates(filters) as Promise<VastTemplate[] | { offers?: VastTemplate[] }>,
        window.api.vastListInstances().catch((error) => {
          this.onLog({ level: "warn", message: `起動中インスタンスの取得に失敗したため、除外せず表示します: ${String(error)}` });
          return [] as VastInstance[];
        })
      ]);
      const templates = Array.isArray(templatesResult)
        ? templatesResult
        : Array.isArray(templatesResult?.offers)
          ? templatesResult.offers
          : [];
      const activeMachineIds = new Set(
        instances
          .map((instance) => Number(instance.machine_id))
          .filter((machineId) => Number.isFinite(machineId))
      );

      let filtered = templates.filter((template) => Boolean(template.rentable));
      filtered = this.applyFilter(filtered);
      filtered = filtered.filter((template) => {
        const machineId = Number(template.machine_id);
        return !Number.isFinite(machineId) || !activeMachineIds.has(machineId);
      });
      filtered.sort((a, b) => this.getGpuCostPerHour(a) - this.getGpuCostPerHour(b));

      if (!filtered || filtered.length === 0) {
        setListState(this.container, "テンプレートが見つかりません。");
        this.onLog({ level: "debug", message: "テンプレート更新完了: 0件" });
        return;
      }

      this.container.innerHTML = "";
      for (const template of filtered) {
        this.container.appendChild(this.createTemplateCard(template));
      }
      this.onLog({ level: "debug", message: `テンプレート更新完了: ${filtered.length}件` });
    } catch (error) {
      this.onLog({ level: "error", message: `テンプレート一覧取得失敗: ${String(error)}` });
      setListState(this.container, "テンプレートの読み込みに失敗しました。");
    }
  }

  private resolveGpuName(query?: string): string | undefined {
    let filterValue = this.gpuFilter.value;
    const queryValue = query?.trim();

    if (queryValue) {
      const upper = queryValue.toUpperCase();
      if (upper.includes("4090")) {
        return "RTX 4090";
      } else if (upper.includes("5090")) {
        return "RTX 5090";
      } else if (upper.startsWith("RTX")) {
        return queryValue;
      }
      return undefined;
    }

    if ((!filterValue || filterValue === "all") && !this.hasAppliedDefaultGpu) {
      this.gpuFilter.value = DEFAULT_VAST_GPU;
      this.hasAppliedDefaultGpu = true;
    }
    filterValue = this.gpuFilter.value;
    return filterValue !== "all" ? filterValue : undefined;
  }

  private applyFilter(templates: VastTemplate[]): VastTemplate[] {
    const filterValue = this.gpuFilter.value;
    if (filterValue === "all") {
      return templates;
    }
    const filterValueLower = filterValue.toLowerCase();
    return templates.filter((template) => {
      const gpuName = String(template["gpu_name"] ?? "").toLowerCase();
      const numGpus = Number(template["num_gpus"] ?? template["gpus"] ?? 0);
      return gpuName.includes(filterValueLower) && (Number.isNaN(numGpus) || numGpus === 1);
    });
  }

  private getGpuCostPerHour(template: VastTemplate): number {
    const cost = Number(template.dph_base ?? template.hourly_cost);
    return Number.isFinite(cost) ? cost : Number.POSITIVE_INFINITY;
  }

  private createTemplateCard(template: VastTemplate): HTMLDivElement {
    const item = document.createElement("div");
    item.className = "list-item template-card";

    const header = this.createHeader(template);
    item.appendChild(header);

    const table = this.createMetricsTable(template);
    item.appendChild(table);

    return item;
  }

  private createHeader(template: VastTemplate): HTMLDivElement {
    const header = document.createElement("div");
    header.className = "template-card-header";

    const title = document.createElement("div");
    title.className = "template-card-title";
    const gpuName = String(template["gpu_name"] ?? "Unknown GPU");
    const numGpus = Number(template["num_gpus"] ?? template["gpus"] ?? 0);
    title.textContent = `${gpuName}${numGpus ? ` (${numGpus}x)` : ""}`;

    const subtitle = document.createElement("div");
    subtitle.className = "template-card-subtitle";
    const machineId = template["machine_id"] ?? "";
    subtitle.textContent = machineId ? `machine_id ${machineId}` : "machine_id -";

    header.appendChild(title);
    header.appendChild(subtitle);
    return header;
  }

  private createMetricsTable(template: VastTemplate): HTMLTableElement {
    const table = document.createElement("table");
    table.className = "template-metrics";

    this.addRow(
      table,
      "cpu_cores_effective",
      template.cpu_cores_effective,
      "gpuCostPerHour",
      template.dph_base,
      "cpu_cores_effective",
      "dph_base"
    );
    this.addRow(
      table,
      "cpu_ram",
      template.cpu_ram,
      "diskHour",
      template.storage_total_cost,
      "cpu_ram",
      "storage_total_cost"
    );
    this.addRow(
      table,
      "inet_down",
      template.inet_down,
      "internet_down_cost_per_gb",
      template.inet_down_cost ? template.inet_down_cost / 10 : 0,
      "inet_down",
      "inet_down_cost"
    );
    this.addRow(
      table,
      "inet_up",
      template.inet_up,
      "internet_up_cost_per_gb",
      template.inet_up_cost ? template.inet_up_cost / 10 : 0,
      "inet_up",
      "inet_up_cost"
    );

    const startButton = this.createStartButton(template);
    const lastRow = table.lastElementChild as HTMLTableRowElement;
    if (lastRow) {
      const actionCell = lastRow.querySelector(".action");
      if (actionCell) {
        actionCell.appendChild(startButton);
      }
    }

    return table;
  }

  private createStartButton(template: VastTemplate): HTMLButtonElement {
    const startButton = document.createElement("button");
    startButton.className = "primary template-start";
    startButton.textContent = "起動";
    const templateIdValue = String(template["id"] ?? template["bundle_id"] ?? template["ask_contract_id"] ?? "").trim();
    if (!templateIdValue) {
      startButton.disabled = true;
      startButton.title = "IDがありません";
    } else {
      startButton.addEventListener("click", async () => {
        this.onLog({ level: "debug", message: `クリック: テンプレート起動 id=${templateIdValue}` });
        try {
          await window.api.vastStartInstance(templateIdValue);
          this.onLog({ level: "info", message: `インスタンス起動リクエスト: ${templateIdValue}` });
          // インスタンス起動後にインスタンスリストを更新
          if (this.onInstanceStarted) {
            await this.onInstanceStarted();
          }
        } catch (error) {
          this.onLog({ level: "error", message: `テンプレート起動失敗: ${String(error)}` });
        }
      });
    }
    return startButton;
  }

  private getMetric(template: VastTemplate, keys: Array<keyof VastTemplate>): unknown {
    for (const key of keys) {
      const value = template[key];
      if (value !== undefined && value !== null) {
        return value;
      }
    }
    return undefined;
  }

  private addRow(
    table: HTMLTableElement,
    leftLabel: string,
    leftValue: unknown,
    rightLabel: string,
    rightValue: unknown,
    leftMetricKey?: string,
    rightMetricKey?: string
  ): void {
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
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
