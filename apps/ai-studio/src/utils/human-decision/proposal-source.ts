import { isDelayNode } from '../../nodes/delay';

type GraphNode = { id: string; data: { type?: string } };
type GraphEdge = { source: string; target: string };

type UnresolvedSourceReason = 'explicit_source_not_a_predecessor' | 'no_predecessor' | 'ambiguous_predecessor';

export type ProposalSourceResolution =
  | { sourceNodeId: string; error?: undefined }
  | { sourceNodeId?: undefined; error: UnresolvedSourceReason };

// The backend's rule at publish and execute, kept in step by the case table in proposal-source.test.ts:
// the declared source, else the one step in front; behind a Delay, the one step that reaches it through Delays alone.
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
  const resolution = declared === undefined ? onlyOf(predecessors) : { sourceNodeId: declared };
  if (resolution.sourceNodeId === undefined || !isDelayNode(nodes, resolution.sourceNodeId)) return resolution;

  const steps = new Set<string>();
  const reached = new Set([resolution.sourceNodeId]);
  const pending = [resolution.sourceNodeId];
  while (pending.length > 0) {
    for (const id of predecessorsOf(edges, pending.pop()!)) {
      if (!isDelayNode(nodes, id)) {
        if (id !== nodeId) steps.add(id);
      } else if (!reached.has(id)) {
        reached.add(id);
        pending.push(id);
      }
    }
  }
  return onlyOf([...steps]);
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
