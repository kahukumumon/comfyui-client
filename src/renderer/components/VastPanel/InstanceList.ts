import type { VastInstance, LogEntry } from "../../../shared/types";
import { formatTotalHour, formatValue } from "../../utils/formatters";
import { setListState } from "../../utils/dom";

export class InstanceList {
  private container: HTMLDivElement;
  private onLog: (entry: LogEntry) => void;

  constructor(containerId: string, onLog: (entry: LogEntry) => void) {
    const el = document.getElementById(containerId) as HTMLDivElement;
    if (!el) {
      throw new Error(`InstanceList: Element not found - ${containerId}`);
    }
    this.container = el;
    this.onLog = onLog;
  }

  async refresh(): Promise<void> {
    try {
      setListState(this.container, "Loading instances...");
      const instances = await window.api.vastListInstances();
      if (!instances || instances.length === 0) {
        setListState(this.container, "No instances found.");
        this.onLog({ level: "debug", message: "Instances refreshed: 0 items" });
        return;
      }
      this.container.innerHTML = "";
      for (const instance of instances) {
        this.container.appendChild(this.createInstanceCard(instance));
      }
      this.onLog({ level: "debug", message: `Instances refreshed: ${instances.length} items` });
    } catch (error) {
      this.onLog({ level: "error", message: `Vast list instances failed: ${String(error)}` });
      setListState(this.container, "Failed to load instances.");
    }
  }

  private createInstanceCard(instance: VastInstance): HTMLDivElement {
    const item = document.createElement("div");
    item.className = "list-item instance-card";

    const table = document.createElement("table");
    table.className = "instance-metrics";

    const machineId = instance.machine_id ?? instance.id;
    const totalHour = formatTotalHour(instance.total_hour ?? instance.totalHour);
    const instanceId = String(instance.id ?? "");

    const stopButton = document.createElement("button");
    stopButton.className = "outline instance-stop";
    stopButton.textContent = "終了";
    stopButton.addEventListener("click", async () => {
      this.onLog({ level: "debug", message: `Clicked: Stop Instance id=${instanceId}` });
      try {
        await window.api.vastDestroyInstance(Number(instanceId));
        this.onLog({ level: "info", message: `Instance stopped: ${instanceId}` });
        await this.refresh();
      } catch (error) {
        this.onLog({ level: "error", message: `Stop instance failed: ${String(error)}` });
      }
    });

    this.addRowWithButton(
      table,
      "machine_id",
      String(machineId),
      "totalHour",
      totalHour,
      stopButton
    );

    item.appendChild(table);
    return item;
  }

  private addRowWithButton(
    table: HTMLTableElement,
    leftLabel: string,
    leftValue: string,
    rightLabel: string,
    rightValue: string,
    button: HTMLButtonElement
  ): void {
    const row = document.createElement("tr");

    const leftLabelCell = document.createElement("td");
    leftLabelCell.className = "label";
    leftLabelCell.textContent = leftLabel;

    const leftValueCell = document.createElement("td");
    leftValueCell.className = "value";
    leftValueCell.textContent = leftValue;

    const rightLabelCell = document.createElement("td");
    rightLabelCell.className = "label";
    rightLabelCell.textContent = rightLabel;

    const rightValueCell = document.createElement("td");
    rightValueCell.className = "value";
    rightValueCell.textContent = rightValue;

    const actionCell = document.createElement("td");
    actionCell.className = "action";
    actionCell.appendChild(button);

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
