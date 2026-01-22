import fs from "fs";
import path from "path";
import { CostHistory } from "../shared/types";
import { VastAPIClient } from "./VastAPIClient";

export class CostTracker {
  private client: VastAPIClient;
  private history: CostHistory[] = [];

  constructor(client: VastAPIClient) {
    this.client = client;
  }

  async refresh(): Promise<CostHistory[]> {
    this.history = await this.client.getCostHistory();
    return this.history;
  }

  getHistory(): CostHistory[] {
    return [...this.history];
  }

  getDailyTotal(date: string): number {
    return this.history
      .filter((item) => item.date === date)
      .reduce((sum, item) => sum + (item.amount || 0), 0);
  }

  getMonthlyTotal(prefix: string): number {
    return this.history
      .filter((item) => item.date.startsWith(prefix))
      .reduce((sum, item) => sum + (item.amount || 0), 0);
  }

  exportCsv(filePath: string): void {
    const lines = ["date,amount,ingress,egress,instance_id"];
    for (const item of this.history) {
      lines.push(
        [
          item.date,
          item.amount ?? 0,
          item.ingress ?? 0,
          item.egress ?? 0,
          item.instance_id ?? ""
        ].join(",")
      );
    }
    fs.writeFileSync(filePath, lines.join("\n"), "utf-8");
  }

  exportCsvToDefault(): string {
    const exportPath = path.resolve("cost-history.csv");
    this.exportCsv(exportPath);
    return exportPath;
  }
}
