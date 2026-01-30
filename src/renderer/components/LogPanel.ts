import type { LogEntry } from "../../shared/types";

const logLevelPriority: Record<string, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

export class LogPanel {
  private entries: LogEntry[] = [];
  private output: HTMLDivElement;
  private filter: HTMLSelectElement;
  private onLogCallback?: (entry: LogEntry, source: "ui" | "main") => void;

  constructor(
    outputId: string,
    filterId: string,
    onLogCallback?: (entry: LogEntry, source: "ui" | "main") => void
  ) {
    const outputEl = document.getElementById(outputId) as HTMLDivElement;
    const filterEl = document.getElementById(filterId) as HTMLSelectElement;

    if (!outputEl || !filterEl) {
      throw new Error(`LogPanel: Elements not found - output:${outputId}, filter:${filterId}`);
    }

    this.output = outputEl;
    this.filter = filterEl;
    this.onLogCallback = onLogCallback;

    this.filter.addEventListener("change", () => {
      this.render();
    });
  }

  append(entry: LogEntry, source: "ui" | "main" = "ui"): void {
    this.entries.push(entry);
    if (this.entries.length > 500) {
      this.entries.shift();
    }
    this.render();
    if (this.onLogCallback) {
      this.onLogCallback(entry, source);
    }
  }

  private render(): void {
    const minLevel = this.filter.value;
    const minPriority = logLevelPriority[minLevel] ?? 20;
    this.output.innerHTML = "";
    for (const entry of this.entries) {
      const priority = logLevelPriority[entry.level] ?? 0;
      if (priority < minPriority) {
        continue;
      }
      const line = document.createElement("div");
      line.textContent = `[${entry.level}] ${entry.message}`;
      this.output.appendChild(line);
    }
    this.output.scrollTop = this.output.scrollHeight;
  }
}
