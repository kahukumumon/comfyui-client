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
    const vastStatus = instance.status ?? "unknown";
    const comfyStatus = instance.instanceStatus ?? null;
    const hostname = instance.hostname ?? instance.public_ip ?? instance.ssh_host ?? "-";
    const comfyUiAddress = instance.comfyUiAddress ?? null;

    // comfyStatusがある場合はそれを優先、なければVastAIのステータス
    const displayStatus = comfyStatus === 'ready' ? '準備完了' 
                         : comfyStatus === 'preparing' ? '準備中'
                         : vastStatus;

    const reconfigureButton = document.createElement("button");
    reconfigureButton.className = "outline instance-reconfigure";
    reconfigureButton.textContent = "再設定";
    reconfigureButton.title = "SSH設定を再実行";
    reconfigureButton.addEventListener("click", async () => {
      this.onLog({ level: "debug", message: `Clicked: Reconfigure SSH id=${instanceId}` });
      try {
        const result = await window.api.vastReconfigureSsh(Number(instanceId));
        if (result.success) {
          this.onLog({ level: "info", message: `SSH reconfigure started: ${instanceId}` });
        } else {
          this.onLog({ level: "error", message: `SSH reconfigure failed: ${result.error}` });
        }
      } catch (error) {
        this.onLog({ level: "error", message: `SSH reconfigure failed: ${String(error)}` });
      }
    });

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

    // 1行目: machine_id, totalHour, 再設定ボタン
    this.addRowWithButton(
      table,
      "machine_id",
      String(machineId),
      "totalHour",
      totalHour,
      reconfigureButton
    );

    // 2行目: status, hostname, 終了ボタン
    this.addRowWithButton(
      table,
      "status",
      displayStatus,
      "hostname",
      hostname,
      stopButton
    );

    // 3行目: ComfyUIアドレス（リンク）
    if (comfyUiAddress) {
      this.addRowWithLink(
        table,
        "comfyui",
        comfyUiAddress
      );
    }

    item.appendChild(table);
    return item;
  }

  private addRowWithButtons(
    table: HTMLTableElement,
    label1: string,
    value1: string,
    label2: string,
    value2: string,
    label3: string,
    value3: string,
    label4: string,
    value4: string,
    button1: HTMLButtonElement,
    button2: HTMLButtonElement
  ): void {
    const row = document.createElement("tr");

    const label1Cell = document.createElement("td");
    label1Cell.className = "label";
    label1Cell.textContent = label1;

    const value1Cell = document.createElement("td");
    value1Cell.className = "value";
    value1Cell.textContent = value1;

    const label2Cell = document.createElement("td");
    label2Cell.className = "label";
    label2Cell.textContent = label2;

    const value2Cell = document.createElement("td");
    value2Cell.className = "value";
    value2Cell.textContent = value2;

    const label3Cell = document.createElement("td");
    label3Cell.className = "label";
    label3Cell.textContent = label3;

    const value3Cell = document.createElement("td");
    value3Cell.className = "value";
    value3Cell.textContent = value3;

    const label4Cell = document.createElement("td");
    label4Cell.className = "label";
    label4Cell.textContent = label4;

    const value4Cell = document.createElement("td");
    value4Cell.className = "value";
    value4Cell.textContent = value4;

    const actionCell = document.createElement("td");
    actionCell.className = "action";
    actionCell.appendChild(button1);
    actionCell.appendChild(button2);

    row.appendChild(label1Cell);
    row.appendChild(value1Cell);
    row.appendChild(label2Cell);
    row.appendChild(value2Cell);
    row.appendChild(label3Cell);
    row.appendChild(value3Cell);
    row.appendChild(label4Cell);
    row.appendChild(value4Cell);
    row.appendChild(actionCell);
    table.appendChild(row);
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

  private addRowWithLink(
    table: HTMLTableElement,
    label: string,
    url: string
  ): void {
    const row = document.createElement("tr");

    const labelCell = document.createElement("td");
    labelCell.className = "label";
    labelCell.textContent = label;

    const valueCell = document.createElement("td");
    valueCell.className = "value";
    valueCell.colSpan = 4;

    const link = document.createElement("a");
    link.href = url;
    link.textContent = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    valueCell.appendChild(link);
    row.appendChild(labelCell);
    row.appendChild(valueCell);
    table.appendChild(row);
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
