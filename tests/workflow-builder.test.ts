import fs from "fs";
import path from "path";
import os from "os";
import { describe, it, expect } from "vitest";
import { WorkflowBuilder } from "../src/main/WorkflowBuilder";

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "comfyui-client-"));

const writeJson = (filePath: string, data: unknown): void => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
};

describe("WorkflowBuilder", () => {
  it("injects seed and image into workflow", () => {
    const dir = makeTempDir();
    const workflowPath = path.join(dir, "workflow.json");
    const base = {
      "2": { class_type: "LoadImage", inputs: { image: "" } },
      "3": { class_type: "Seed", inputs: { seed: 0 } }
    };
    writeJson(workflowPath, base);

    const builder = new WorkflowBuilder({ workflowPath });
    const result = builder.build("uploaded.png", "C:/images/source.png");

    expect(result["2"].inputs?.image).toBe("uploaded.png");
    expect(typeof result["3"].inputs?.seed).toBe("number");
  });

  it("adds load node when missing", () => {
    const dir = makeTempDir();
    const workflowPath = path.join(dir, "workflow.json");
    const base = {
      "3": { class_type: "Seed", inputs: { seed: 0 } }
    };
    writeJson(workflowPath, base);

    const builder = new WorkflowBuilder({ workflowPath, loadNodeId: "9" });
    const result = builder.build("uploaded.png", "C:/images/source.png");

    expect(result["9"]).toBeDefined();
    expect(result["9"].inputs?.image).toBe("uploaded.png");
  });

  it("skips nodes based on model loader groups", () => {
    const dir = makeTempDir();
    const workflowPath = path.join(dir, "workflow.json");
    const groupsPath = path.join(dir, "model_loader_groups.json");

    const base = {
      "1": { class_type: "Node", inputs: {} },
      "2": { class_type: "Node", inputs: { input: ["1", 0] } },
      "3": { class_type: "Node", inputs: { input: ["2", 0] } }
    };
    const groups = [
      {
        subgraph_id: "",
        trigger_folder_name: ["keep"],
        node_ids: ["2"]
      }
    ];
    writeJson(workflowPath, base);
    writeJson(groupsPath, groups);

    const builder = new WorkflowBuilder({ workflowPath, modelLoaderGroupsPath: groupsPath });
    const result = builder.build("uploaded.png", "C:/images/other/source.png");

    expect(result["2"]).toBeUndefined();
  });
});
