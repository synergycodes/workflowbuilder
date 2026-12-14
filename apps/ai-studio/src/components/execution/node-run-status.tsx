import { type OptionalNodeOverlay, type WorkflowBuilderDecoratorWrapperProps, useStore } from '@workflowbuilder/sdk';
import {
  NodeRunBadge,
  NodeRunIndicator,
  NodeRunRing,
  type NodeRunStatusPreset,
  NodeRunVeil,
  runStatusPresets,
} from '@workflowbuilder/ui';

import { isDelayNode } from '../../nodes/delay';
import { type NodeExecutionState, dueAtOf, useExecutionStore } from '../../stores/use-execution-store';

type SlotProps = React.ComponentProps<typeof OptionalNodeOverlay>;

const PRESET_BY_STATUS: Record<NodeExecutionState['status'], NodeRunStatusPreset | undefined> = {
  idle: undefined,
  running: runStatusPresets.running,
  waiting: runStatusPresets.waitingForHuman,
  completed: runStatusPresets.completed,
  failed: runStatusPresets.failed,
  skipped: runStatusPresets.skipped,
};

function useNodeRunPreset(nodeId: string) {
  const isDelay = useStore((state) => isDelayNode(state.nodes, nodeId));
  return useExecutionStore((state) => {
    const nodeState = state.nodeStates[nodeId];
    if (state.status === 'disconnected' && nodeState?.status === 'running') return runStatusPresets.noSignal;
    if (isDelay && nodeState?.status === 'waiting') return runStatusPresets.waitingUntil;
    return nodeState && PRESET_BY_STATUS[nodeState.status];
  });
}

export function NodeRunOverlay({ props }: { props: SlotProps }) {
  const preset = useNodeRunPreset(props.nodeId);
  if (!preset) return null;

  return (
    <>
      <NodeRunRing {...preset.ring} />
      {preset.veil && <NodeRunVeil />}
    </>
  );
}

function useWaitingSince(nodeId: string) {
  return useExecutionStore((state) => {
    if (state.nodeStates[nodeId]?.status !== 'waiting') return;
    for (let index = state.events.length - 1; index >= 0; index--) {
      const event = state.events[index];
      if (event?.type === 'node_waiting' && event.nodeId === nodeId) return event.timestamp;
    }
  });
}

const TIME_FORMAT = { hour: '2-digit', minute: '2-digit' } as const;

const formatTime = (isoTimestamp: string) => new Date(isoTimestamp).toLocaleTimeString([], TIME_FORMAT);

// "Another day" is relative to the start of the wait, as in the log.
function formatDueTime(dueAt: string, waitingSince: string) {
  const due = new Date(dueAt);
  if (due.toDateString() === new Date(waitingSince).toDateString()) return formatTime(dueAt);
  return due.toLocaleString([], { day: 'numeric', month: 'short', ...TIME_FORMAT });
}

export function NodeRunCorner({ props, children }: WorkflowBuilderDecoratorWrapperProps<SlotProps>) {
  const preset = useNodeRunPreset(props.nodeId);
  const waitingSince = useWaitingSince(props.nodeId);
  const dueAt = useExecutionStore((state) => dueAtOf(state.events, props.nodeId));
  if (!preset) return children;

  const { label } = preset.badge;
  if (preset === runStatusPresets.waitingUntil && dueAt && waitingSince) {
    return <NodeRunBadge {...preset.badge} label={`${label} ${formatDueTime(dueAt, waitingSince)}`} />;
  }
  return (
    <NodeRunBadge {...preset.badge} label={waitingSince ? `${label} · since ${formatTime(waitingSince)}` : label} />
  );
}

export function NodeRunHeaderEnd({ props }: { props: SlotProps }) {
  const indicator = useNodeRunPreset(props.nodeId)?.indicator;
  return indicator ? <NodeRunIndicator {...indicator} /> : null;
}
