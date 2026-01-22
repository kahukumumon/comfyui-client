import { describe, it, expect } from "vitest";
import { removeSwitchNodes } from "../src/main/SwitchRemover";

const buildGraph = () => ({
  "1": { class_type: "SimpleMathInt+", inputs: { value: 2 } },
  "2": { class_type: "Node", inputs: {} },
  "3": { class_type: "Node", inputs: {} },
  "4": {
    class_type: "Image Switch",
    inputs: {
      select: ["1", 0],
      input_a: ["2", 0],
      input_b: ["3", 0]
    }
  },
  "5": { class_type: "Node", inputs: { image: ["4", 0] } }
});

describe("removeSwitchNodes", () => {
  it("replaces references and removes switch nodes", () => {
    const graph = buildGraph();
    const result = removeSwitchNodes(graph as any);

    expect(result["4"]).toBeUndefined();
    expect(result["5"].inputs?.image).toEqual(["3", 0]);
  });
});
