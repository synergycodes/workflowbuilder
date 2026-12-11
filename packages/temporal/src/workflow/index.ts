// Sandbox-safe entry point. Everything reachable from here is bundled into
// Temporal's V8 workflow sandbox, so nothing in this subtree may touch Node
// built-ins, @temporalio/worker or @temporalio/client (enforced by an ESLint rule
// and by the bundling test).
//
// Consumers re-export `runWorkflow` from their own workflows module — the
// TypeScript SDK bundles workflow code from a single module, so a plugin cannot
// register it on their behalf.

export { changeNodeDeadlineUpdate, createRunWorkflow, resolveNodeUpdate, runWorkflow } from './run-workflow';
export type {
  ChangeNodeDeadlineUpdateInput,
  ChangeNodeDeadlineUpdateResult,
  ResolveNodeUpdateInput,
  RunWorkflowOptions,
} from './run-workflow';

export { createSequencedEventEmitter } from './sequenced-event-emitter';
export type { EventPersistence } from './sequenced-event-emitter';

export type { Activities } from './activities-interface';
export type { ExecutionEventType, ExecutionOutcome, ExecutionOutcomeRecord, ExecutionStatus } from './core-contract';

export { DEFAULT_DATABASE_ACTIVITY_PROFILE, DEFAULT_NODE_ACTIVITY_PROFILE } from './activity-profiles';
export type { ActivityProfile, NodeActivityProfiles } from './activity-profiles';

export { resolveNodeActivityOptions } from './node-activity-options';
export type { NodeActivityOptions } from './node-activity-options';

// `assertNodeActivityProfiles` is exported for worker setup: the call inside
// `createRunWorkflow` runs on first activation, too late to fail a deploy.
export { assertNodeActivityProfiles } from './profile-validation';
