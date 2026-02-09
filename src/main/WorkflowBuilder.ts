import fs from "fs";
import { WorkflowGraph, ModelLoaderGroup } from "../shared/types";
import { MODEL_LOADER_GROUPS } from "../shared/modelLoaderGroups";
import { removeSwitchNodes, listConnectionInputsForBypass, replaceReferencesForBypass } from "./SwitchRemover";

export interface WorkflowBuilderOptions {
  workflowPath: string;
  loadNodeId?: string;
  seedNodeId?: string;
  modelLoaderGroups?: ModelLoaderGroup[];
}

export class WorkflowBuilder {
  private baseWorkflow: WorkflowGraph;
  private loadNodeId: string;
  private seedNodeId: string;
  private modelLoaderGroups: ModelLoaderGroup[];

  constructor(options: WorkflowBuilderOptions) {
    this.baseWorkflow = WorkflowBuilder.loadWorkflow(options.workflowPath);
    this.loadNodeId = options.loadNodeId ?? "2";
    this.seedNodeId = options.seedNodeId ?? "3";
    this.modelLoaderGroups = options.modelLoaderGroups ?? MODEL_LOADER_GROUPS;
  }

  static loadWorkflow(workflowPath: string): WorkflowGraph {
    const raw = fs.readFileSync(workflowPath, "utf-8");
    return JSON.parse(raw) as WorkflowGraph;
  }

  build(uploadedImageName: string, sourceImagePath: string): WorkflowGraph {
    const graph: WorkflowGraph = JSON.parse(JSON.stringify(this.baseWorkflow));

    const seedNode = graph[this.seedNodeId];
    if (seedNode?.inputs) {
      seedNode.inputs.seed = Math.floor(Math.random() * 4294967295);
    }

    const loadNode = graph[this.loadNodeId];
    if (loadNode?.inputs) {
      loadNode.inputs.image = uploadedImageName;
    } else {
      graph[this.loadNodeId] = {
        class_type: "LoadImage",
        inputs: {
          image: uploadedImageName
        }
      };
    }

    // 動的にfilename_prefixを設定（ノード314）
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hour = String(now.getHours()).padStart(2, '0');
    const minute = String(now.getMinutes()).padStart(2, '0');
    const second = String(now.getSeconds()).padStart(2, '0');
    const filenamePrefix = `${year}-${month}-${day}/${month}${day}_${hour}${minute}${second}_Share`;
    
    if (graph["314"]?.inputs) {
      graph["314"].inputs.filename_prefix = filenamePrefix;
    }

    const skipIds = this.collectSkipNodeIdsForPath(sourceImagePath);
    if (skipIds.size > 0) {
      const bypassed = this.bypassNodes(graph, skipIds);
      return removeSwitchNodes(bypassed);
    }

    return removeSwitchNodes(graph);
  }

  private collectSkipNodeIdsForPath(targetPath: string): Set<string> {
    const skip = new Set<string>();
    if (this.modelLoaderGroups.length === 0) {
      return skip;
    }
    const lowerPath = targetPath.toLowerCase();
    for (const group of this.modelLoaderGroups) {
      const triggers = (group.trigger_folder_name ?? []).map((t) => String(t).toLowerCase());
      const matches = triggers.some((trigger) => trigger && lowerPath.includes(trigger));
      if (!matches) {
        const prefix = group.subgraph_id ? `${group.subgraph_id}:` : "";
        for (const nodeId of group.node_ids ?? []) {
          skip.add(`${prefix}${String(nodeId)}`);
        }
      }
    }
    return skip;
  }

  private bypassNodes(graph: WorkflowGraph, nodeIdsToSkip: Set<string>): WorkflowGraph {
    const cloned: WorkflowGraph = JSON.parse(JSON.stringify(graph));
    const resolvedKeys = this.resolveTargetKeys(cloned, nodeIdsToSkip);

    for (const key of resolvedKeys) {
      const node = cloned[key];
      if (!node) {
        continue;
      }
      const conns = listConnectionInputsForBypass(node as Record<string, unknown>);
      if (conns.length > 0) {
        const upstream = conns[0][1];
        replaceReferencesForBypass(cloned, key, [upstream[0], Number(upstream[1])]);
      }
      delete cloned[key];
    }
    return cloned;
  }

  private resolveTargetKeys(graph: WorkflowGraph, rawIds: Set<string>): string[] {
    const keys: string[] = [];
    const colonIds = Array.from(rawIds).filter((id) => id.includes(":"));
    for (const id of colonIds) {
      if (graph[id] && !keys.includes(id)) {
        keys.push(id);
      }
    }

    const plainIds = Array.from(rawIds).filter((id) => !id.includes(":"));
    for (const key of Object.keys(graph)) {
      if (!key.includes(":")) {
        continue;
      }
      for (const id of plainIds) {
        if (key.endsWith(`:${id}`) && !keys.includes(key)) {
          keys.push(key);
          break;
        }
      }
    }

    for (const id of plainIds) {
      if (graph[id] && !keys.includes(id)) {
        keys.push(id);
      }
    }

    return keys;
  }
}
