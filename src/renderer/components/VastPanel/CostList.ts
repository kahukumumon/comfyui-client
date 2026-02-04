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
      setListState(this.container, "コスト履歴を読み込み中...");
      const costs = await window.api.vastRefreshCosts();
      if (!costs || costs.length === 0) {
        setListState(this.container, "コスト履歴がありません。");
        this.onLog({ level: "debug", message: "コスト更新完了: 0件" });
        return;
      }
      this.container.innerHTML = "";
      for (const cost of costs) {
        const item = document.createElement("div");
        item.className = "list-item";
        item.textContent = JSON.stringify(cost);
        this.container.appendChild(item);
      }
      this.onLog({ level: "debug", message: `コスト更新完了: ${costs.length}件` });
    } catch (error) {
      this.onLog({ level: "error", message: `コスト更新失敗: ${String(error)}` });
      setListState(this.container, "コストの読み込みに失敗しました。");
    }
  }

  async export(): Promise<string> {
    const exportPath = await window.api.vastExportCosts();
    this.onLog({ level: "info", message: `コスト出力完了: ${exportPath}` });
    return exportPath;
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
