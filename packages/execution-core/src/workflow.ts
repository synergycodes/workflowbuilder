// Workflow-sandbox-safe exports.
// This entry point MUST NOT import any module that uses Node I/O or Web APIs
// missing from Temporal's V8 sandbox (e.g. TransformStream, fetch).
// Use `@workflow-builder/execution-core` (root) for activities and executors,
// which must run outside the sandbox.

export type { BaseNode, NodeErrorPolicy } from '@workflow-builder/types/workflow-execution/execution-model';

export { MAX_DURATION_MS, MIN_DURATION_MS, parseDuration } from './duration';

export { runGraph } from './graph-runner';
export type { RunGraphOutcome } from './graph-runner';

export { NodeExecutionError } from './errors';

export type { ExecutionContext } from './execution-context';

export type {
  ChangeNodeDeadlineInput,
  ChangeNodeDeadlineRejection,
  ChangeNodeDeadlineResult,
  DeadlineChangeRejection,
  ResolveNodeInput,
  ResolveNodeRejection,
  ResolveNodeResult,
  VerdictRejection,
  WorkflowEnginePort,
  WorkflowExecutionInput,
} from './ports/workflow-engine.port';
export type {
  ActivityRunnerPort,
  CompletedNodeExecution,
  NodeExecutionResult,
  ParkedNode,
  WaitingDeadline,
  WaitingNodeExecution,
} from './ports/activity-runner.port';
export type { EventEmitterPort } from './ports/event-emitter.port';
export type { PatchId, VersioningPort } from './ports/versioning.port';
