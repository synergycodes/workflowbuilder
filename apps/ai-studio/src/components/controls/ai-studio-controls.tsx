import arrowCounterClockwiseIcon from '@iconify-icons/ph/arrow-counter-clockwise';
import playIcon from '@iconify-icons/ph/play';
import stopIcon from '@iconify-icons/ph/stop';
import { Icon, getStoreDataForIntegration, useWorkflowBuilderActions } from '@workflowbuilder/sdk';
import { Button, NavButton } from '@workflowbuilder/ui';
import clsx from 'clsx';
import { useCallback, useState } from 'react';

import styles from './ai-studio-controls.module.css';

import { takeLastSaveFailure } from '../../adapters/save-workflow-draft';
import { useBackendExecution } from '../../hooks/use-backend-execution';
import { useHasStartNode } from '../../hooks/use-has-start-node';
import { usePanelTop } from '../../hooks/use-panel-top';
import { useReadOnlyHidesCanvasGrid } from '../../hooks/use-read-only-hides-canvas-grid';
import { useRunLocksCanvas } from '../../hooks/use-run-locks-canvas';
import { isRunAlive, useExecutionStore } from '../../stores/use-execution-store';
import { addNotice } from '../../stores/use-notices-store';
import { leaveRunView } from '../../utils/open-from-url/address-execution-id';

type Props = {
  /** The link's workflow: Run saves the canvas into its draft before it runs. */
  workflowId?: string;
  /** The canvas shows a run's graph, saved nowhere: no Run, and Reset reloads the page without the run. */
  isRunView: boolean;
};

export function AiStudioControls({ workflowId, isRunView }: Props) {
  // A run view shows only its run: once the run is forgotten, the page reloads onto the workflow or the local draft.
  const { executeFromCanvas, cancel, reset, status } = useBackendExecution(isRunView ? leaveRunView : undefined);
  const { save } = useWorkflowBuilderActions();
  const hasStartNode = useHasStartNode();
  // A run outlives its trigger node, so Stop and Reset stay reachable after it is deleted.
  const shouldShowControls = hasStartNode || status !== 'idle';
  const isStopRequested = useExecutionStore((state) => state.isStopRequested);
  // A start waits for the backend; a second one meanwhile would leave two runs streaming into one view.
  const [isStarting, setIsStarting] = useState(false);
  useRunLocksCanvas(isStarting);
  useReadOnlyHidesCanvasGrid();
  const panelTop = usePanelTop();
  const canRun = hasStartNode && !isRunView;

  const handleExecute = useCallback(async () => {
    const { nodes, edges } = getStoreDataForIntegration();

    const startNode = nodes.find((n) => n.data.isStartNode);
    const inputPrompt = (startNode?.data.properties as { inputPrompt?: string })?.inputPrompt ?? '';
    const triggerPayload = inputPrompt ? { input: inputPrompt } : {};

    setIsStarting(true);
    try {
      if (workflowId) {
        takeLastSaveFailure();
        if ((await save()) !== 'success') {
          const reason = takeLastSaveFailure();
          throw new Error(reason ? `the draft could not be saved: ${reason}` : 'the draft could not be saved');
        }
      }
      await executeFromCanvas(nodes, edges, triggerPayload, workflowId);
    } catch (error) {
      console.error('Execution failed:', error);
      addNotice(`The run did not start: ${error instanceof Error ? error.message : String(error)}.`, 'critical');
    } finally {
      setIsStarting(false);
    }
  }, [executeFromCanvas, save, workflowId]);

  const isRunning = isRunAlive(status);
  const isDone = status !== 'idle' && !isRunning;
  // Any Stop may never resolve, so asking is enough to offer Reset; `cancelling` covers one asked before a reload.
  const hasAskedToStop = isStopRequested || status === 'cancelling';
  const isDoneOrStuck = isDone || hasAskedToStop;
  const resetTooltip =
    !isDone && hasAskedToStop ? 'Reset without cancelling: the run may still be running on the server' : 'Reset';

  return (
    <div
      className={clsx(styles['container'], {
        [styles['container--visible']]: shouldShowControls,
      })}
      style={{ top: panelTop }}
    >
      <div className={styles['panel']}>
        {isRunning || isStarting ? (
          // There is no run to cancel until the backend names it.
          <Button
            className={styles['run-stop-button']}
            variant="ghost-critical"
            size="s"
            onClick={cancel}
            disabled={isStarting}
            prefixIcon={<Icon icon={stopIcon} />}
          >
            Stop
          </Button>
        ) : canRun ? (
          <Button
            className={styles['run-stop-button']}
            variant="primary"
            size="s"
            onClick={handleExecute}
            prefixIcon={<Icon icon={playIcon} />}
          >
            Run
          </Button>
        ) : null}
        {isDoneOrStuck && !isStarting && (
          <NavButton
            size="s"
            onClick={reset}
            tooltip={resetTooltip}
            prefixIcon={<Icon icon={arrowCounterClockwiseIcon} />}
          />
        )}
      </div>
    </div>
  );
}
