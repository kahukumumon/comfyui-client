import type { LogEntry } from "../../../shared/types";
import { setListState } from "../../utils/dom";

export class CostList {
  private container: HTMLDivElement;
  private onLog: (entry: LogEntry) => void;

  constructor(containerId: string, onLog: (entry: LogEntry) => void) {
    const el = document.getElementById(containerId) as HTMLDivElement;
    if (!el) {
      throw new Error(`CostList: Element not found - ${containerId}`);
    }
    this.container = el;
    this.onLog = onLog;
  }

  async refresh(): Promise<void> {
    try {
      setListState(this.container, "Loading cost history...");
      const costs = await window.api.vastRefreshCosts();
      if (!costs || costs.length === 0) {
        setListState(this.container, "No cost history.");
        this.onLog({ level: "debug", message: "Costs refreshed: 0 items" });
        return;
      }
      this.container.innerHTML = "";
      for (const cost of costs) {
        const item = document.createElement("div");
        item.className = "list-item";
        item.textContent = JSON.stringify(cost);
        this.container.appendChild(item);
      }
      this.onLog({ level: "debug", message: `Costs refreshed: ${costs.length} items` });
    } catch (error) {
      this.onLog({ level: "error", message: `Vast refresh costs failed: ${String(error)}` });
      setListState(this.container, "Failed to load costs.");
    }
  }

  async export(): Promise<string> {
    const exportPath = await window.api.vastExportCosts();
    this.onLog({ level: "info", message: `Costs exported: ${exportPath}` });
    return exportPath;
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
