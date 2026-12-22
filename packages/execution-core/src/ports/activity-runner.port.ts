import type { ExecutionOutcome } from '@workflow-builder/types/workflow-execution/execution-events';
import type { BaseNode } from '@workflow-builder/types/workflow-execution/execution-model';

import type { ExecutionContext } from '../execution-context';

export type CompletedNodeExecution = {
  output: unknown;
  // Naming a port promises a live route: no live edge for it ends the run incomplete with
  // `{ nodeId, port }`, unless `outcome` is set. Falsy ('' or a smuggled null) means "no
  // port", mirroring the router. 'errorRoute' is reserved for the error policy.
  nextPort?: string;
  // A run-level result this completion declares; an ancestor's outranks its descendants', then the step
  // earliest in `definition.nodes` wins. Its port may then light no edge: a deliberate end, not a dead end. An
  // object with non-blank `value` and `resolvedBy`; anything else counts as none.
  outcome?: ExecutionOutcome;
  // Never present — discriminates the union.
  waiting?: never;
};

// What the engine applies when a parked node's deadline passes before a verdict.
export type WaitingDeadline = { afterMs: number; onExpiry: CompletedNodeExecution };

export type WaitingNodeExecution = {
  waiting: true;
  deadline?: WaitingDeadline;
  // Dropped at the run's first fatal failure instead of holding the run open: a wait nobody acts on.
  yieldsToFailure?: true;
};

export type ParkedNode = {
  dueAt?: string;
  resolution: Promise<CompletedNodeExecution>;
  // Drops a wait that still waits and returns true; `resolution` may then never settle. Returns
  // false if the wait already resolved; `resolution` then settles as usual.
  abandon?: () => boolean;
};

export type NodeExecutionResult = CompletedNodeExecution | WaitingNodeExecution;

// Graph runner calls this to execute a single node's activity.
// Temporal adapter wraps proxyActivities; in-memory adapter calls the executor directly.
export interface ActivityRunnerPort<TNode extends BaseNode> {
  executeNode(node: TNode, context: ExecutionContext): Promise<NodeExecutionResult>;
  // `resolution` settles with the verdict's completion. Engines that cannot park a node omit it;
  // a waiting result then fails the run. Must record the wait before it returns;
  // the runner announces it only afterwards.
  awaitResolution?(nodeId: string, deadline?: WaitingDeadline): ParkedNode;
}
