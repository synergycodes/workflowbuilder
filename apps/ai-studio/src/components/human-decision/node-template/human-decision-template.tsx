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
import { deadlineAfterOf, deadlinePortOf } from '../../../utils/human-decision/deadline';
import { DecisionWaitingFooter } from './decision-waiting-footer';

type HumanDecisionProperties = NodeDataProperties<HumanDecisionSchema>;

type RoutedOutput = { label: string; port: string; detail?: string };

// One handle per action with a port, so the port a decision routes on is written once, in the request.
function routedActions(decisionRequest: unknown): RoutedOutput[] {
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

// A deadline on an action's port draws no second handle: publish refuses it, and the ids must stay unique.
function routedOutputs(decisionRequest: unknown): RoutedOutput[] {
  const actions = routedActions(decisionRequest);
  const expiredPort = deadlinePortOf(decisionRequest);
  if (expiredPort === undefined || actions.some(({ port }) => port === expiredPort)) return actions;
  return [...actions, { label: 'Expired', port: expiredPort, detail: deadlineAfterOf(decisionRequest) }];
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
      const outputs = useMemo(() => routedOutputs(decisionRequest), [decisionRequest]);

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
              {outputs.length > 0 && (
                <div className={clsx(styles['actions'], { [styles['actions--vertical']]: isHorizontal })}>
                  {outputs.map(({ label: outputLabel, port, detail }) => (
                    <div key={port} className={styles['action']}>
                      <span className={styles['action-label']}>{outputLabel}</span>
                      {detail && (
                        <span className={styles['action-detail']} title={detail}>
                          {detail}
                        </span>
                      )}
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
