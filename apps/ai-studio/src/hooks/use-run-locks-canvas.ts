import { useStore, useWorkflowBuilderActions } from '@workflowbuilder/sdk';
import { useEffect, useRef } from 'react';

import { useExecutionStore } from '../stores/use-execution-store';

/** From the Run click until Reset the canvas is read-only, as the graph the run executes; then the user's read-only comes back. */
export function useRunLocksCanvas(isStarting = false) {
  const executionId = useExecutionStore((state) => state.executionId);
  const { setReadOnly } = useWorkflowBuilderActions();
  const readOnlyBeforeRun = useRef<boolean | undefined>(undefined);

  // Set whenever the shown run changes; the SDK app bar's read-only switch can lift it for that run, on purpose, as the
  // switch demonstrates the SDK.
  useEffect(() => {
    if (isStarting || executionId !== undefined) {
      readOnlyBeforeRun.current ??= useStore.getState().isReadOnly;
      setReadOnly(true);
      return;
    }
    setReadOnly(readOnlyBeforeRun.current ?? false);
    readOnlyBeforeRun.current = undefined;
  }, [executionId, isStarting, setReadOnly]);
}
