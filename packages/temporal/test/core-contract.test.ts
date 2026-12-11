// Pins the types src/workflow/core-contract.ts restates against execution-core, so a drift
// between the two fails to compile instead of surfacing as a runtime mismatch.
import { describe, expect, it } from 'vitest';

import type {
  CompletedNodeExecution as CoreCompletedNodeExecution,
  NodeExecutionResult as CoreNodeExecutionResult,
  WaitingNodeExecution as CoreWaitingNodeExecution,
} from '../../execution-core/src/ports/activity-runner.port';
import type { EventEmitterPort as CoreEventEmitterPort } from '../../execution-core/src/ports/event-emitter.port';
import type {
  ChangeNodeDeadlineInput as CoreChangeNodeDeadlineInput,
  ChangeNodeDeadlineResult as CoreChangeNodeDeadlineResult,
  ResolveNodeInput as CoreResolveNodeInput,
  WorkflowEnginePort as CoreWorkflowEnginePort,
  WorkflowExecutionInput as CoreWorkflowExecutionInput,
} from '../../execution-core/src/ports/workflow-engine.port';
import type {
  NodeExecutor as CoreNodeExecutor,
  NodeExecutorRegistry as CoreNodeExecutorRegistry,
} from '../../execution-core/src/registry/node-executor-registry';
import type {
  BaseNode,
  ChangeNodeDeadlineInput,
  ChangeNodeDeadlineResult,
  CompletedNodeExecution,
  NodeExecutionResult,
  NodeExecutor,
  NodeExecutorRegistry,
  ResolveNodeInput,
  WaitingNodeExecution,
  WorkflowEnginePort,
  WorkflowExecutionInput,
} from '../src/core-contract';
import type { EventEmitterPort } from '../src/workflow/core-contract';

type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

type TestNode = BaseNode & { type: 'test/node' };

const inputMatchesCore: MutuallyAssignable<
  WorkflowExecutionInput<BaseNode>,
  CoreWorkflowExecutionInput<BaseNode>
> = true;

const portMatchesCore: MutuallyAssignable<WorkflowEnginePort<BaseNode>, CoreWorkflowEnginePort<BaseNode>> = true;

const executorMatchesCore: MutuallyAssignable<NodeExecutor<TestNode>, CoreNodeExecutor<TestNode>> = true;

const registryMatchesCore: MutuallyAssignable<
  NodeExecutorRegistry<TestNode>,
  CoreNodeExecutorRegistry<TestNode>
> = true;

const emitterMatchesCore: MutuallyAssignable<EventEmitterPort, CoreEventEmitterPort> = true;

// Optional members slip through assignability in both directions; the key sets do not.
const enginePortKeysMatchCore: MutuallyAssignable<
  keyof WorkflowEnginePort<BaseNode>,
  keyof CoreWorkflowEnginePort<BaseNode>
> = true;
const emitterKeysMatchCore: MutuallyAssignable<keyof EventEmitterPort, keyof CoreEventEmitterPort> = true;

// Optional trailing parameters are mutually assignable whatever their count, so the pin
// above cannot see one added on one side only; the parameter tuples can.
const emitterStatusParamsMatchCore: MutuallyAssignable<
  Parameters<EventEmitterPort['updateStatus']>,
  Parameters<CoreEventEmitterPort['updateStatus']>
> = true;
const emitterEmitParamsMatchCore: MutuallyAssignable<
  Parameters<EventEmitterPort['emitEvent']>,
  Parameters<CoreEventEmitterPort['emitEvent']>
> = true;
const enginePortParamsMatchCore: MutuallyAssignable<
  [
    Parameters<WorkflowEnginePort<BaseNode>['submit']>,
    Parameters<WorkflowEnginePort<BaseNode>['cancel']>,
    Parameters<WorkflowEnginePort<BaseNode>['resolveNode']>,
    Parameters<NonNullable<WorkflowEnginePort<BaseNode>['changeNodeDeadline']>>,
  ],
  [
    Parameters<CoreWorkflowEnginePort<BaseNode>['submit']>,
    Parameters<CoreWorkflowEnginePort<BaseNode>['cancel']>,
    Parameters<CoreWorkflowEnginePort<BaseNode>['resolveNode']>,
    Parameters<NonNullable<CoreWorkflowEnginePort<BaseNode>['changeNodeDeadline']>>,
  ]
> = true;
const executorParamsMatchCore: MutuallyAssignable<
  Parameters<NodeExecutor<TestNode>>,
  Parameters<CoreNodeExecutor<TestNode>>
> = true;
const inputKeysMatchCore: MutuallyAssignable<
  keyof WorkflowExecutionInput<BaseNode>,
  keyof CoreWorkflowExecutionInput<BaseNode>
> = true;
const waitingKeysMatchCore: MutuallyAssignable<keyof WaitingNodeExecution, keyof CoreWaitingNodeExecution> = true;
const resolveInputKeysMatchCore: MutuallyAssignable<keyof ResolveNodeInput, keyof CoreResolveNodeInput> = true;
const deadlineChangeInputMatchesCore: MutuallyAssignable<ChangeNodeDeadlineInput, CoreChangeNodeDeadlineInput> = true;
const deadlineChangeResultMatchesCore: MutuallyAssignable<ChangeNodeDeadlineResult, CoreChangeNodeDeadlineResult> =
  true;

// The `keyof` pin catches an optional field present on one side only, which the object pin misses.
const completionMatchesCore: MutuallyAssignable<CompletedNodeExecution, CoreCompletedNodeExecution> = true;
const completionKeysMatchCore: MutuallyAssignable<keyof CompletedNodeExecution, keyof CoreCompletedNodeExecution> =
  true;
const waitingMatchesCore: MutuallyAssignable<WaitingNodeExecution, CoreWaitingNodeExecution> = true;
const deadlineKeysMatchCore: MutuallyAssignable<
  keyof NonNullable<WaitingNodeExecution['deadline']>,
  keyof NonNullable<CoreWaitingNodeExecution['deadline']>
> = true;
const resultMatchesCore: MutuallyAssignable<NodeExecutionResult, CoreNodeExecutionResult> = true;

describe('published contract vs execution-core', () => {
  it('states the same input, engine port, executor registry and completion shapes as the core', () => {
    // The real assertions are the declarations above: if any type drifts, this file
    // stops compiling and `pnpm typecheck` fails. The runtime check just keeps the
    // constants referenced.
    expect(
      inputMatchesCore &&
        portMatchesCore &&
        executorMatchesCore &&
        registryMatchesCore &&
        emitterMatchesCore &&
        enginePortKeysMatchCore &&
        emitterKeysMatchCore &&
        emitterStatusParamsMatchCore &&
        emitterEmitParamsMatchCore &&
        enginePortParamsMatchCore &&
        executorParamsMatchCore &&
        inputKeysMatchCore &&
        waitingKeysMatchCore &&
        resolveInputKeysMatchCore &&
        deadlineChangeInputMatchesCore &&
        deadlineChangeResultMatchesCore &&
        completionMatchesCore &&
        completionKeysMatchCore &&
        waitingMatchesCore &&
        deadlineKeysMatchCore &&
        resultMatchesCore,
    ).toBe(true);
  });
});
