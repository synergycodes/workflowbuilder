// The published surface, pinned. Renames and removals after publish are breaking
// changes, and this package's public API is what Temporal reviews — so this list
// changes only deliberately, never as a side effect of a refactor.
//
// Types are absent on purpose: only runtime bindings show up at all. The exports
// *map* (three subpaths resolving to the right files) is covered by publint and
// arethetypeswrong in CI.
import { describe, expect, it } from 'vitest';

import * as clientEntry from '../src/client/index';
import * as rootEntry from '../src/index';
import * as workflowEntry from '../src/workflow/index';

describe('public API surface', () => {
  it('the root entry exports exactly this', () => {
    expect(Object.keys(rootEntry).sort()).toEqual([
      'CHANGE_NODE_DEADLINE_UPDATE_NAME',
      'DEFAULT_DATABASE_ACTIVITY_PROFILE',
      'DEFAULT_NODE_ACTIVITY_PROFILE',
      'DEFAULT_TASK_QUEUE',
      'NodeExecutionError',
      'PermanentNodeExecutionError',
      'RESOLVE_NODE_UPDATE_NAME',
      'RUN_WORKFLOW_NAME',
      'TransientNodeExecutionError',
      'WorkflowBuilderPlugin',
      'createActivities',
      'executionWorkflowId',
      'resolveTemplate',
    ]);
  });

  it('the client entry exports exactly this', () => {
    expect(Object.keys(clientEntry).sort()).toEqual(['TemporalWorkflowEngine', 'lazyClient']);
  });

  it('the workflow entry exports exactly this', () => {
    expect(Object.keys(workflowEntry).sort()).toEqual([
      'DEFAULT_DATABASE_ACTIVITY_PROFILE',
      'DEFAULT_NODE_ACTIVITY_PROFILE',
      'assertNodeActivityProfiles',
      'changeNodeDeadlineUpdate',
      'createRunWorkflow',
      'createSequencedEventEmitter',
      'resolveNodeActivityOptions',
      'resolveNodeUpdate',
      'runWorkflow',
    ]);
  });

  it('names the workflow the client starts after the function the sandbox registers', () => {
    // A drift here strands every in-flight run: the client would start a name no
    // worker serves.
    expect(rootEntry.RUN_WORKFLOW_NAME in workflowEntry).toBe(true);
    expect(rootEntry.RUN_WORKFLOW_NAME).toBe('runWorkflow');
  });

  it('names the updates the client sends after the ones the sandbox handles', () => {
    // Same failure mode as the workflow name: a verdict addressed to an update no
    // workflow defines is rejected by the server, and every parked run stays parked.
    expect(workflowEntry.resolveNodeUpdate.name).toBe(rootEntry.RESOLVE_NODE_UPDATE_NAME);
    expect(rootEntry.RESOLVE_NODE_UPDATE_NAME).toBe('resolveNode');
    expect(workflowEntry.changeNodeDeadlineUpdate.name).toBe(rootEntry.CHANGE_NODE_DEADLINE_UPDATE_NAME);
    expect(rootEntry.CHANGE_NODE_DEADLINE_UPDATE_NAME).toBe('changeNodeDeadline');
  });
});

describe('default activity profiles', () => {
  // Pinned so an upgrade cannot silently change how long a consumer's activities may
  // run or how often they retry.
  it('keeps node activities at 10 minutes and 2 attempts', () => {
    expect(rootEntry.DEFAULT_NODE_ACTIVITY_PROFILE).toEqual({
      startToCloseTimeout: '10m',
      retry: { maximumAttempts: 2 },
    });
  });

  it('keeps database activities at 30 seconds and 5 attempts', () => {
    expect(rootEntry.DEFAULT_DATABASE_ACTIVITY_PROFILE).toEqual({
      startToCloseTimeout: '30s',
      retry: { maximumAttempts: 5 },
    });
  });
});
