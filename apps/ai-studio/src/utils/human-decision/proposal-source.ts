import { delayNodeType } from '../../nodes/delay';

type GraphNode = { id: string; data: { type?: string } };
type GraphEdge = { source: string; target: string };

type UnresolvedSourceReason = 'explicit_source_not_a_predecessor' | 'no_predecessor' | 'ambiguous_predecessor';

export type ProposalSourceResolution =
  | { sourceNodeId: string; error?: undefined }
  | { sourceNodeId?: undefined; error: UnresolvedSourceReason };

// The backend's rule at publish and execute, kept in step by the case table in proposal-source.test.ts:
// the declared source, else the one step in front, looking through any Delay.
export function resolveProposalSource(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  nodeId: string,
  declared: string | undefined,
): ProposalSourceResolution {
  const predecessors = predecessorsOf(edges, nodeId);
  if (declared !== undefined && !predecessors.includes(declared)) {
    return { error: 'explicit_source_not_a_predecessor' };
  }
  let resolution = declared === undefined ? onlyOf(predecessors) : { sourceNodeId: declared };

  const visited = new Set([nodeId]);
  while (resolution.sourceNodeId !== undefined && isDelay(nodes, resolution.sourceNodeId)) {
    visited.add(resolution.sourceNodeId);
    resolution = onlyOf(predecessorsOf(edges, resolution.sourceNodeId).filter((id) => !visited.has(id)));
  }
  return resolution;
}

export function predecessorsOf(edges: readonly GraphEdge[], nodeId: string): string[] {
  return [
    ...new Set(edges.filter((edge) => edge.target === nodeId && edge.source !== nodeId).map((edge) => edge.source)),
  ];
}

function onlyOf(predecessors: readonly string[]): ProposalSourceResolution {
  if (predecessors.length === 0) return { error: 'no_predecessor' };
  if (predecessors.length > 1) return { error: 'ambiguous_predecessor' };
  return { sourceNodeId: predecessors[0]! };
}

function isDelay(nodes: readonly GraphNode[], id: string): boolean {
  return nodes.find((candidate) => candidate.id === id)?.data.type === delayNodeType;
}
