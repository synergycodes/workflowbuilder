import type { BaseNode, WorkflowEdgeDefinition } from '@workflow-builder/types/workflow-execution/execution-model';

import { DELAY_NODE_TYPE } from '../delay/delay-node';

type GraphNode = Pick<BaseNode, 'id' | 'type' | 'decisionRequest'>;
type GraphEdge = Pick<WorkflowEdgeDefinition, 'sourceNodeId' | 'targetNodeId'>;

export type UnresolvedSourceReason =
  | 'node_without_decision_request'
  | 'explicit_source_not_a_predecessor'
  | 'no_predecessor'
  | 'ambiguous_predecessor';

// Result shape: apps/backend/decision-request.decision-log.md, decision 9.
export type ProposalSourceResolution =
  | { sourceNodeId: string; error?: undefined }
  | { sourceNodeId?: undefined; error: UnresolvedSourceReason };

// Takes the execution-model shape so a caller holding a WorkflowDefinition passes its
// nodes and edges straight in; the snapshot schema adapts before calling.
export function resolveProposalSource(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  nodeId: string,
): ProposalSourceResolution {
  return proposalSourceResolver(nodes, edges)(nodeId);
}

// Reads the graph once per flow, so checking every decision step stays linear in its nodes and edges.
export function proposalSourceResolver(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): (nodeId: string) => ProposalSourceResolution {
  const nodeById = new Map<string, GraphNode>();
  for (const node of nodes) {
    // The first node of a repeated id wins, as everywhere else in the backend.
    if (!nodeById.has(node.id)) nodeById.set(node.id, node);
  }
  const predecessorsById = new Map<string, Set<string>>();
  for (const edge of edges) {
    // A self-loop is not a predecessor.
    if (edge.sourceNodeId === edge.targetNodeId) continue;
    const predecessors = predecessorsById.get(edge.targetNodeId) ?? new Set<string>();
    predecessors.add(edge.sourceNodeId);
    predecessorsById.set(edge.targetNodeId, predecessors);
  }
  const predecessorsOf = (id: string) => [...(predecessorsById.get(id) ?? [])];
  const isDelay = (id: string) => nodeById.get(id)?.type === DELAY_NODE_TYPE;
  const stepsBehind = stepsBehindEachDelay(predecessorsById, isDelay);

  return (nodeId) => {
    const node = nodeById.get(nodeId);
    if (node?.decisionRequest === undefined) return { error: 'node_without_decision_request' };

    const predecessors = predecessorsOf(nodeId);
    const explicit = node.decisionRequest.proposalSourceNodeId;
    if (explicit !== undefined && !predecessors.includes(explicit)) {
      return { error: 'explicit_source_not_a_predecessor' };
    }
    const resolution = explicit === undefined ? onlyOf(predecessors) : { sourceNodeId: explicit };
    if (resolution.sourceNodeId === undefined || !isDelay(resolution.sourceNodeId)) return resolution;
    // A Delay passes the run on unchanged, so the decision judges the one step that reaches it through Delays alone.
    return onlyOf((stepsBehind.get(resolution.sourceNodeId) ?? []).filter((id) => id !== nodeId));
  };
}

// For each Delay, up to three steps that reach it through Delays alone: enough to tell none, one and several apart
// once the decision step itself is left out. Each list grows at most three times, so this is linear in the edges.
function stepsBehindEachDelay(
  predecessorsById: ReadonlyMap<string, ReadonlySet<string>>,
  isDelay: (id: string) => boolean,
): Map<string, string[]> {
  const stepsBehind = new Map<string, string[]>();
  const delaysAfter = new Map<string, string[]>();
  for (const [target, predecessors] of predecessorsById) {
    if (!isDelay(target)) continue;
    const steps: string[] = [];
    for (const predecessor of predecessors) {
      if (isDelay(predecessor)) {
        const after = delaysAfter.get(predecessor) ?? [];
        after.push(target);
        delaysAfter.set(predecessor, after);
      } else if (steps.length < 3) {
        steps.push(predecessor);
      }
    }
    stepsBehind.set(target, steps);
  }
  const pending = [...stepsBehind.keys()];
  while (pending.length > 0) {
    const delayId = pending.pop()!;
    const from = stepsBehind.get(delayId) ?? [];
    for (const next of delaysAfter.get(delayId) ?? []) {
      const into = stepsBehind.get(next)!;
      const before = into.length;
      for (const step of from) if (into.length < 3 && !into.includes(step)) into.push(step);
      if (into.length > before) pending.push(next);
    }
  }
  return stepsBehind;
}

function onlyOf(predecessors: readonly string[]): ProposalSourceResolution {
  if (predecessors.length === 0) return { error: 'no_predecessor' };
  if (predecessors.length > 1) return { error: 'ambiguous_predecessor' };
  return { sourceNodeId: predecessors[0] };
}
