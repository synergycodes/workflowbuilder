import type { DeadEnd, ExecutionOutcomeRecord } from '@workflow-builder/types/workflow-execution/execution-events';
import type { BaseNode } from '@workflow-builder/types/workflow-execution/execution-model';

import type { ActivityRunnerPort } from './ports/activity-runner.port';
import type { EventEmitterPort } from './ports/event-emitter.port';
import type { VersioningPort } from './ports/versioning.port';
import type { WorkflowExecutionInput } from './ports/workflow-engine.port';
import { runGraphInWaves } from './wave-runner';

// How the run ended. Returned rather than thrown so `runGraph` stays engine-agnostic:
// each engine adapter decides how an outcome maps onto its own vocabulary (the
// Temporal adapter raises an ApplicationFailure for 'failed' so the Workflow Execution
// shows as Failed rather than Completed; 'incomplete' closes normally, since nothing
// went wrong). Note a node failing under errorPolicy 'continue' is absorbed by the graph
// and still yields `{ status: 'completed' }` — only an unhandled node failure, a stall,
// or a malformed start (missing, duplicated, or with orphaned nodes alongside it) fails
// the run. 'incomplete' means every route the graph took was followed to its end, but at
// least one of them led nowhere — see `deadEnds`. 'completed' may carry the first outcome a
// completion declared (README, "Outcomes").
export type RunGraphOutcome =
  | { status: 'completed'; outcome?: ExecutionOutcomeRecord }
  | { status: 'incomplete'; deadEnds: DeadEnd[] }
  | { status: 'failed'; error: { message: string; code?: string } };

const LATEST_CODE: VersioningPort = { isPatched: () => true };

export async function runGraph<TNode extends BaseNode>(
  input: WorkflowExecutionInput<TNode>,
  runner: ActivityRunnerPort<TNode>,
  rawEvents: EventEmitterPort,
  versioning: VersioningPort = LATEST_CODE,
): Promise<RunGraphOutcome> {
  return await runGraphInWaves(input, runner, rawEvents, versioning);
}
