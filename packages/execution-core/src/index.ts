export type { BaseNode, NodeErrorPolicy } from '@workflow-builder/types/workflow-execution/execution-model';

export { MAX_DURATION_MS, MIN_DURATION_MS, parseDuration } from './duration';
export { isDeadlineAfter } from './deadline-after';

export { runGraph } from './graph-runner';
export type { RunGraphOutcome } from './graph-runner';

export {
  NodeExecutionError,
  PermanentNodeExecutionError,
  TransientNodeExecutionError,
  classifyNodeError,
} from './errors';
export type { NodeErrorClassification, NodeErrorEnvelope } from './errors';

export type { ExecutionContext } from './execution-context';

export { CHANGE_NODE_DEADLINE_REJECTIONS, RESOLVE_NODE_REJECTIONS } from './ports/workflow-engine.port';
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
export type { LoggerPort, LogBindings } from './ports/logger.port';

export { createConsoleLogger } from './console-logger';
export type { ConsoleLoggerOptions } from './console-logger';

export type { NodeExecutor, NodeExecutorRegistry } from './registry/node-executor-registry';
export { resolveExecutor } from './registry/node-executor-registry';

export { isTemplateReference, resolveTemplate } from './templates/resolve-template';

export { compareDateTime } from './compare-date-time';
export type { DateTimeComparisonOperator } from './compare-date-time';

export { redactSensitive, withRedactedPayloads, REDACTED, SENSITIVE_KEY_RULES } from './redact';

export { reconstructNodeInputs } from './reconstruct-node-inputs';
export type { NodeInputEventSource, ReconstructedNodeInputs } from './reconstruct-node-inputs';
