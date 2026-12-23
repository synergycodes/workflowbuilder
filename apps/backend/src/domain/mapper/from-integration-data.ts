import { isDefined, pickBy } from 'remeda';

import {
  type BaseNode,
  type NodeErrorPolicy,
  type NodeRole,
  type WorkflowDefinition,
  type WorkflowEdgeDefinition,
} from '@workflow-builder/types/workflow-execution/execution-model';

import type { WorkflowSnapshot } from './snapshot-schema';

type FrontendNode = WorkflowSnapshot['nodes'][number];
type FrontendEdge = WorkflowSnapshot['edges'][number];

// `Record` keeps this exhaustive, so a new `NodeErrorPolicy` fails to compile until added here.
const ERROR_POLICIES: Record<NodeErrorPolicy, true> = { fail: true, continue: true, errorRoute: true };

// Structural pass-through. The backend treats nodes as opaque `{ id, type, config }`;
// the worker narrows `config` against its own concrete node union when it dispatches
// the executor. Unknown types reach the worker and fail there as `node_failed`.
export function mapToExecutionModel(workflowId: string, data: WorkflowSnapshot): WorkflowDefinition<BaseNode> {
  const nodes = data.nodes.map(mapNode);
  const edges = data.edges.map(mapEdge);
  return { workflowId, nodes, edges };
}

// Lifts what an engine reads out of `data.properties`: `label`, `errorPolicy` (from the SDK's
// `sharedProperties`), `decisionRequest` and `delay` (shape checked by the parse, the request also defaulted).
// `role` comes from `data.isStartNode` beside the properties; `description` stays in `config`.
function mapNode(node: FrontendNode): BaseNode {
  // Spread first, so only own keys are read. The parse keeps unknown keys, and an own
  // `__proto__` among them would leave the properties inheriting fields no schema saw;
  // this is the one read that would turn such a field into a real one on the way out.
  const {
    errorPolicy: rawErrorPolicy,
    label: rawLabel,
    decisionRequest,
    delay,
    ...config
  } = {
    ...node.data.properties,
  };
  const errorPolicy = isErrorPolicy(rawErrorPolicy) ? rawErrorPolicy : undefined;
  const label = isNonEmptyString(rawLabel) ? rawLabel.trim() : undefined;
  const role: NodeRole | undefined = node.data.isStartNode === true ? 'start' : undefined;
  return {
    id: node.id,
    type: node.data.type,
    config,
    ...pickBy({ label, errorPolicy, decisionRequest, delay, role }, isDefined),
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isErrorPolicy(value: unknown): value is NodeErrorPolicy {
  return typeof value === 'string' && Object.hasOwn(ERROR_POLICIES, value);
}

function mapEdge(edge: FrontendEdge): WorkflowEdgeDefinition {
  return {
    id: edge.id,
    sourceNodeId: edge.source,
    targetNodeId: edge.target,
    sourceHandle: edge.sourceHandle ?? undefined,
  };
}
