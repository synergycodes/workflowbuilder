import { unique } from 'remeda';

import type { BaseNode, WorkflowEdgeDefinition } from '@workflow-builder/types/workflow-execution/execution-model';

import { DELAY_NODE_TYPE } from '../delay/delay-node';

type GraphNode = Pick<BaseNode, 'id' | 'decisionRequest'> & { type?: string };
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
  const node = nodes.find((candidate) => candidate.id === nodeId);
  if (node?.decisionRequest === undefined) return { error: 'node_without_decision_request' };

  const predecessors = predecessorsOf(edges, nodeId);
  const explicit = node.decisionRequest.proposalSourceNodeId;
  if (explicit !== undefined && !predecessors.includes(explicit)) {
    return { error: 'explicit_source_not_a_predecessor' };
  }
  let resolution = explicit === undefined ? onlyOf(predecessors) : { sourceNodeId: explicit };

  // A Delay passes the run on unchanged, so the decision judges the step before it.
  const visited = new Set([nodeId]);
  while (resolution.sourceNodeId !== undefined && isDelay(nodes, resolution.sourceNodeId)) {
    visited.add(resolution.sourceNodeId);
    resolution = onlyOf(predecessorsOf(edges, resolution.sourceNodeId).filter((id) => !visited.has(id)));
  }
  return resolution;
}

// A self-loop is not a predecessor.
function predecessorsOf(edges: readonly GraphEdge[], nodeId: string): string[] {
  return unique(
    edges
      .filter((edge) => edge.targetNodeId === nodeId && edge.sourceNodeId !== nodeId)
      .map((edge) => edge.sourceNodeId),
  );
}

function onlyOf(predecessors: readonly string[]): ProposalSourceResolution {
  if (predecessors.length === 0) return { error: 'no_predecessor' };
  if (predecessors.length > 1) return { error: 'ambiguous_predecessor' };
  return { sourceNodeId: predecessors[0] };
}

function isDelay(nodes: readonly GraphNode[], id: string): boolean {
  return nodes.find((candidate) => candidate.id === id)?.type === DELAY_NODE_TYPE;
}
