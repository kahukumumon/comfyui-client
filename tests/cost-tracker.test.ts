import fs from "fs";
import path from "path";
import os from "os";
import { describe, it, expect } from "vitest";
import { CostTracker } from "../src/main/CostTracker";

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-client-"));

describe("CostTracker", () => {
  it("refreshes and aggregates cost history", async () => {
    const client = {
      getCostHistory: async () => [
        { date: "2026-01-01", amount: 1 },
        { date: "2026-01-01", amount: 2 },
        { date: "2026-01-02", amount: 3 }
      ]
    } as any;

    const tracker = new CostTracker(client);
    const history = await tracker.refresh();

    expect(history).toHaveLength(3);
    expect(tracker.getDailyTotal("2026-01-01")).toBe(3);
    expect(tracker.getMonthlyTotal("2026-01")).toBe(6);
  });

  it("exports CSV", async () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, "costs.csv");
    const client = {
      getCostHistory: async () => [
        { date: "2026-01-01", amount: 1, ingress: 0, egress: 0, instance_id: 10 }
      ]
    } as any;

    const tracker = new CostTracker(client);
    await tracker.refresh();
    tracker.exportCsv(filePath);

    const contents = fs.readFileSync(filePath, "utf-8");
    expect(contents).toContain("date,amount,ingress,egress,instance_id");
    expect(contents).toContain("2026-01-01,1,0,0,10");
  });
});
