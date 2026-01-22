import { WorkflowGraph } from "../shared/types";

const CONTROL_INPUT_KEYS = new Set(["select", "sel_mode", "mode"]);

type Connection = [string | number, number];

type NodeInputs = Record<string, unknown>;

function isConnection(value: unknown): value is Connection {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    (typeof value[0] === "string" || typeof value[0] === "number") &&
    Number.isInteger(value[1])
  );
}

function listConnectionInputs(nodeObj: Record<string, unknown>): Array<[string, Connection]> {
  const inputs = (nodeObj.inputs ?? {}) as NodeInputs;
  const connections: Array<[string, Connection]> = [];
  for (const [key, value] of Object.entries(inputs)) {
    if (CONTROL_INPUT_KEYS.has(key)) {
      continue;
    }
    if (isConnection(value)) {
      connections.push([key, value]);
    }
  }
  connections.sort((a, b) => a[0].localeCompare(b[0]));
  return connections;
}

function chooseUpstreamConnectionGeneric(nodeObj: Record<string, unknown>): Connection | null {
  const conns = listConnectionInputs(nodeObj);
  if (conns.length === 0) {
    return null;
  }
  return [conns[0][1][0], Number(conns[0][1][1])];
}

function replaceAllReferences(
  graph: WorkflowGraph,
  targetNodeId: string,
  replacement: Connection
): void {
  for (const node of Object.values(graph)) {
    if (!node || typeof node !== "object") {
      continue;
    }
    const inputs = (node.inputs ?? {}) as NodeInputs;
    for (const [key, value] of Object.entries(inputs)) {
      if (isConnection(value) && String(value[0]) === String(targetNodeId)) {
        inputs[key] = [replacement[0], Number(replacement[1])];
        continue;
      }
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
          const inner = value[i];
          if (isConnection(inner) && String(inner[0]) === String(targetNodeId)) {
            value[i] = [replacement[0], Number(replacement[1])];
            break;
          }
        }
      }
    }
  }
}

function replaceReferencesSelective(
  graph: WorkflowGraph,
  targetNodeId: string,
  chosenOutputIndex: number,
  replacement: Connection,
  dropOtherRefs = false
): void {
  for (const node of Object.values(graph)) {
    if (!node || typeof node !== "object") {
      continue;
    }
    const inputs = (node.inputs ?? {}) as NodeInputs;
    for (const key of Object.keys(inputs)) {
      const value = inputs[key];
      if (isConnection(value) && String(value[0]) === String(targetNodeId)) {
        if (Number(value[1]) === Number(chosenOutputIndex)) {
          inputs[key] = [replacement[0], Number(replacement[1])];
        } else if (dropOtherRefs) {
          delete inputs[key];
        }
        continue;
      }
      if (Array.isArray(value) && value.length > 0) {
        const newList: unknown[] = [];
        let changed = false;
        for (const inner of value) {
          if (isConnection(inner) && String(inner[0]) === String(targetNodeId)) {
            if (Number(inner[1]) === Number(chosenOutputIndex)) {
              newList.push([replacement[0], Number(replacement[1])]);
              changed = true;
            } else if (!dropOtherRefs) {
              newList.push(inner);
            }
          } else {
            newList.push(inner);
          }
        }
        if (changed) {
          inputs[key] = newList;
        }
      }
    }
  }
}

function resolveConstantValue(
  graph: WorkflowGraph,
  nodeId: string,
  outputIndex = 0,
  visited = new Set<string>()
): unknown {
  if (visited.has(nodeId)) {
    return null;
  }
  visited.add(nodeId);
  const node = graph[String(nodeId)];
  if (!node) {
    return null;
  }
  const classType = node.class_type ?? "";
  const inputs = (node.inputs ?? {}) as NodeInputs;

  if (["SimpleMathInt+", "SimpleMathFloat+", "SimpleMathBoolean+"].includes(classType)) {
    const value = inputs.value;
    if (typeof value === "number" || typeof value === "boolean") {
      return value;
    }
  }
  if (["StringConstant", "StringConstantMultiline", "PrimitiveStringMultiline"].includes(classType)) {
    return inputs.string ?? inputs.value ?? null;
  }
  if (classType === "mxSlider") {
    const value = inputs.Xi;
    if (typeof value === "number") {
      return value;
    }
  }
  if (typeof classType === "string" && classType.includes("Any Switch")) {
    const conns = listConnectionInputs(node as Record<string, unknown>);
    if (conns.length > 0) {
      const upstream = conns[0][1];
      return resolveConstantValue(graph, String(upstream[0]), Number(upstream[1]), visited);
    }
  }

  return null;
}

export function removeSwitchNodes(graph: WorkflowGraph): WorkflowGraph {
  const cloned: WorkflowGraph = JSON.parse(JSON.stringify(graph));

  const switchIds: string[] = [];
  for (const [nodeId, nodeObj] of Object.entries(cloned)) {
    const classType = nodeObj.class_type ?? "";
    if (typeof classType === "string" && classType.includes("Switch")) {
      switchIds.push(String(nodeId));
    }
  }

  for (const sid of switchIds) {
    const nodeObj = cloned[sid];
    if (!nodeObj) {
      continue;
    }
    const classType = nodeObj.class_type ?? "";
    const inputs = (nodeObj.inputs ?? {}) as NodeInputs;

    if (typeof classType === "string" && classType.includes("ImpactInversedSwitch")) {
      const selConn = inputs.select;
      const dataConns = listConnectionInputs(nodeObj as Record<string, unknown>);
      const inpConn = dataConns.length > 0 ? dataConns[0][1] : null;
      let selVal: unknown = null;
      if (isConnection(selConn)) {
        selVal = resolveConstantValue(cloned, String(selConn[0]), Number(selConn[1]));
      }
      if (inpConn && typeof selVal === "number") {
        let idx = Math.round(selVal);
        if (idx === 1 || idx === 2) {
          idx -= 1;
        }
        idx = Math.max(0, Math.min(1, idx));
        replaceReferencesSelective(cloned, sid, idx, [inpConn[0], Number(inpConn[1])]);
        continue;
      }
    }

    if (Object.prototype.hasOwnProperty.call(inputs, "select")) {
      const dataConns = listConnectionInputs(nodeObj as Record<string, unknown>);
      if (dataConns.length > 0) {
        const selConn = inputs.select;
        let selVal: unknown = null;
        if (isConnection(selConn)) {
          selVal = resolveConstantValue(cloned, String(selConn[0]), Number(selConn[1]));
        }
        let chosen: Connection;
        if (typeof selVal === "number") {
          const idx = Math.round(selVal);
          if (idx >= 1 && idx - 1 < dataConns.length) {
            chosen = dataConns[idx - 1][1];
          } else {
            const idx0 = idx >= 0 && idx < dataConns.length ? idx : 0;
            chosen = dataConns[idx0][1];
          }
        } else {
          chosen = dataConns[0][1];
        }
        replaceAllReferences(cloned, sid, [chosen[0], Number(chosen[1])]);
        continue;
      }
    }

    const replacement = chooseUpstreamConnectionGeneric(nodeObj as Record<string, unknown>);
    if (replacement) {
      replaceAllReferences(cloned, sid, replacement);
    }
  }

  for (const sid of switchIds) {
    delete cloned[sid];
  }

  return cloned;
}

export function listConnectionInputsForBypass(nodeObj: Record<string, unknown>): Array<[string, Connection]> {
  return listConnectionInputs(nodeObj);
}

export function replaceReferencesForBypass(
  graph: WorkflowGraph,
  targetNodeId: string,
  replacement: Connection
): void {
  replaceAllReferences(graph, targetNodeId, replacement);
}
