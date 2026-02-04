import type { VastTemplate, LogEntry } from "../../../shared/types";
import { formatValue, formatTrimmed } from "../../utils/formatters";
import { setListState } from "../../utils/dom";

const DEFAULT_VAST_GPU = "RTX 4090";

export class TemplateList {
  private container: HTMLDivElement;
  private gpuFilter: HTMLSelectElement;
  private onLog: (entry: LogEntry) => void;
  private hasAppliedDefaultGpu: boolean = false;
  private onInstanceStarted?: () => Promise<void>;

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
  }

  async refresh(query?: string): Promise<void> {
    try {
      setListState(this.container, "Loading templates...");
      const gpuName = this.resolveGpuName(query);

      const templatesResult = await window.api.vastListTemplates({ gpuName, rentable: true }) as
        | VastTemplate[]
        | { offers?: VastTemplate[] };
      const templates = Array.isArray(templatesResult)
        ? templatesResult
        : Array.isArray(templatesResult?.offers)
          ? templatesResult.offers
          : [];

      let filtered = templates.filter((template) => Boolean(template.rentable));
      filtered = this.applyFilter(filtered);

      if (!filtered || filtered.length === 0) {
        setListState(this.container, "No templates found.");
        this.onLog({ level: "debug", message: "Templates refreshed: 0 items" });
        return;
      }

      this.container.innerHTML = "";
      for (const template of filtered) {
        this.container.appendChild(this.createTemplateCard(template));
      }
      this.onLog({ level: "debug", message: `Templates refreshed: ${filtered.length} items` });
    } catch (error) {
      this.onLog({ level: "error", message: `Vast list templates failed: ${String(error)}` });
      setListState(this.container, "Failed to load templates.");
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
      "internet_up_cost_per_gb",
      template.inet_up_cost ? template.inet_up_cost / 10 : 0,
      "inet_down",
      "inet_up_cost"
    );
    this.addRow(
      table,
      "inet_up",
      template.inet_up,
      "internet_down_cost_per_gb",
      template.inet_down_cost ? template.inet_down_cost / 10 : 0,
      "inet_up",
      "inet_down_cost"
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
        this.onLog({ level: "debug", message: `Clicked: Start Template id=${templateIdValue}` });
        try {
          await window.api.vastStartInstance(templateIdValue);
          this.onLog({ level: "info", message: `Instance start requested: ${templateIdValue}` });
          // インスタンス起動後にインスタンスリストを更新
          if (this.onInstanceStarted) {
            await this.onInstanceStarted();
          }
        } catch (error) {
          this.onLog({ level: "error", message: `Start template failed: ${String(error)}` });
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
