import {
  Icon,
  NodeOverlaySlots,
  OptionalNodeContent,
  OptionalNodeFooter,
  OptionalNodeHeaderEnd,
  defineNodeTemplate,
  getHandleId,
} from '@workflowbuilder/sdk';
import type { NodeDataProperties, WorkflowBuilderNodeTemplateProps } from '@workflowbuilder/sdk';
import { NodeDescription, NodeIcon, NodePanel } from '@workflowbuilder/ui';
import { Handle, Position } from '@xyflow/react';
import clsx from 'clsx';
import { memo, useMemo } from 'react';

import styles from './human-decision-template.module.css';

import type { HumanDecisionSchema } from '../../../nodes/human-decision/schema';
import { deadlinePortOf } from '../../../utils/human-decision/deadline';
import { DecisionWaitingFooter } from './decision-waiting-footer';

type HumanDecisionProperties = NodeDataProperties<HumanDecisionSchema>;

type RoutedAction = { label: string; port: string };

// One handle per action with a port, so the port a decision routes on is written once, in the request.
function routedActions(decisionRequest: unknown): RoutedAction[] {
  const actions = (decisionRequest as { actions?: unknown } | undefined)?.actions;
  if (!Array.isArray(actions)) {
    return [];
  }
  return actions.flatMap((action: unknown) => {
    const { label, port } = (action ?? {}) as { label?: unknown; port?: unknown };
    if (typeof port !== 'string' || port.length === 0) {
      return [];
    }
    return [{ label: typeof label === 'string' ? label : port, port }];
  });
}

function routedOutputs(decisionRequest: unknown): RoutedAction[] {
  const actions = routedActions(decisionRequest);
  const expiredPort = deadlinePortOf(decisionRequest);
  return expiredPort === undefined ? actions : [...actions, { label: 'Expired', port: expiredPort }];
}

export const HumanDecisionNodeTemplate = defineNodeTemplate<HumanDecisionProperties>(
  memo(
    ({
      id,
      icon,
      accent,
      label,
      description,
      data,
      selected = false,
      disabled = false,
      layoutDirection = 'RIGHT',
      showHandles = true,
      isValid,
    }: WorkflowBuilderNodeTemplateProps<HumanDecisionProperties>) => {
      const iconElement = useMemo(() => <Icon name={icon} size="inherit" />, [icon]);
      const decisionRequest = data?.properties.decisionRequest;
      const actions = useMemo(() => routedOutputs(decisionRequest), [decisionRequest]);

      const isHorizontal = layoutDirection === 'RIGHT';
      const isCanvasNode = showHandles;

      return (
        <NodePanel.Root selected={selected} disabled={disabled}>
          <NodePanel.Header>
            <NodeIcon icon={iconElement} accent={accent} disabled={disabled} />
            <NodeDescription label={label} description={description} disabled={disabled} />
            {isCanvasNode && <OptionalNodeHeaderEnd nodeId={id} />}
          </NodePanel.Header>
          <NodePanel.Content visible={isCanvasNode}>
            <OptionalNodeContent nodeId={id}>
              {actions.length > 0 && (
                <div className={clsx(styles['actions'], { [styles['actions--vertical']]: isHorizontal })}>
                  {actions.map(({ label: actionLabel, port }) => (
                    <div key={port} className={styles['action']}>
                      <span className={styles['action-label']}>{actionLabel}</span>
                      <Handle id={port} type="source" position={isHorizontal ? Position.Right : Position.Bottom} />
                    </div>
                  ))}
                </div>
              )}
            </OptionalNodeContent>
          </NodePanel.Content>
          <NodePanel.Footer visible={isCanvasNode}>
            <OptionalNodeFooter nodeId={id}>
              <DecisionWaitingFooter nodeId={id} nodeLabel={label} />
            </OptionalNodeFooter>
          </NodePanel.Footer>
          <NodePanel.Overlay visible={isCanvasNode}>
            <NodeOverlaySlots nodeId={id} isValid={isValid} />
          </NodePanel.Overlay>
          <NodePanel.Handles visible={isCanvasNode} alignment={isHorizontal ? 'header' : 'center'}>
            <Handle
              id={getHandleId({ handleType: 'target' })}
              type="target"
              position={isHorizontal ? Position.Left : Position.Top}
            />
          </NodePanel.Handles>
        </NodePanel.Root>
      );
    },
  ),
);
