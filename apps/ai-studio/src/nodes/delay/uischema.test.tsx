import { useChangesTrackerStore, useStore } from '@workflowbuilder/sdk';
import type { WorkflowBuilderNode } from '@workflowbuilder/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { delayPaletteItem } from '.';
// SDK internals by path: the public API mounts these only inside a whole <WorkflowBuilder.Root>.
import { registerCustomRenderers } from '../../../../../packages/sdk/src/features/json-form/extension-registry';
import { NodeProperties } from '../../../../../packages/sdk/src/features/properties-bar/components/node-properties/node-properties';
import { delayPeriodRenderer } from '../../components/delay/delay-period-control';
import { decisionFormRenderer } from '../../components/human-decision/decision-form/decision-form-control';
import { PERIOD_PLACEHOLDER } from '../../components/period-input/period-input';
import { executionEvent as event } from '../../stores/execution-event.fixture';
import { applyEvent, resetExecution, setExecutionStarted } from '../../stores/use-execution-store';

registerCustomRenderers([delayPeriodRenderer, decisionFormRenderer]);

const DELAY = 'delay-1';

function Host() {
  const node = useStore((state) => state.nodes.find((candidate) => candidate.id === DELAY));
  return node ? <NodeProperties node={node} /> : null;
}

const storedDelay = () => useStore.getState().nodes.find((node) => node.id === DELAY)?.data.properties['delay'];

// JsonForms debounces onChange by 10 ms.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

function commit(element: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, text);
  act(() => {
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

describe('the Delay properties panel', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let trackedChanges = 0;
  let unsubscribe: () => void;

  beforeEach(async () => {
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
    trackedChanges = 0;
    unsubscribe = useChangesTrackerStore.subscribe(() => {
      trackedChanges += 1;
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const node: WorkflowBuilderNode = {
      id: DELAY,
      type: delayPaletteItem.type,
      position: { x: 0, y: 0 },
      data: {
        segments: [],
        properties: { ...delayPaletteItem.defaultPropertiesData },
        type: delayPaletteItem.type,
        icon: delayPaletteItem.icon,
      },
    };
    useStore.setState({
      nodes: [node],
      edges: [],
      selectedNodesIds: [DELAY],
      selectedEdgesIds: [],
      data: [delayPaletteItem],
    });
    act(() => root.render(<Host />));
    await settle();
  });

  afterEach(() => {
    unsubscribe();
    act(() => root.unmount());
    container.remove();
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
  });

  const waitFor = () => {
    const found = container.querySelector<HTMLInputElement>(`input[placeholder="${PERIOD_PLACEHOLDER}"]`);
    if (!found) throw new Error('no Wait for field');
    return found;
  };

  it('shows the title and one Wait for field, empty on a new node', () => {
    expect(container.querySelector<HTMLInputElement>('input[placeholder="Node Title..."]')?.value).toBe('Delay');
    expect(container.textContent).toContain('Wait for');
    expect(container.querySelectorAll(`input[placeholder="${PERIOD_PLACEHOLDER}"]`)).toHaveLength(1);
    expect(waitFor().value).toBe('');
  });

  it('writes the trimmed period as one undo step', async () => {
    commit(waitFor(), ' 2d ');
    await settle();

    expect(storedDelay()).toEqual({ after: '2d' });
    expect(trackedChanges).toBe(1);
  });

  it('clearing the period keeps `delay` and stores its period empty, as one more undo step', async () => {
    commit(waitFor(), '2d');
    await settle();
    commit(waitFor(), '');
    await settle();

    expect(storedDelay()).toEqual({ after: '' });
    expect(trackedChanges).toBe(2);
  });

  it('leaving the field unchanged records no undo step', async () => {
    commit(waitFor(), '');
    await settle();

    expect(trackedChanges).toBe(0);
  });

  it('shows the stored period again when undo puts back an earlier one', async () => {
    commit(waitFor(), '2d');
    await settle();
    act(() => {
      useStore.setState((state) => ({
        nodes: state.nodes.map((node) => ({
          ...node,
          data: { ...node.data, properties: { ...node.data.properties, delay: { after: '90m' } } },
        })),
      }));
    });
    await settle();

    expect(waitFor().value).toBe('90m');
  });

  it('shows Wait for empty on a node saved with the old shape, and a period typed there restores `delay`', async () => {
    act(() => {
      useStore.setState((state) => ({
        nodes: state.nodes.map((node) => ({
          ...node,
          data: { ...node.data, properties: { label: 'Delay', description: '', after: '2d' } },
        })),
      }));
    });
    await settle();
    expect(storedDelay()).toBeUndefined();
    expect(waitFor().value).toBe('');

    commit(waitFor(), '2d');
    await settle();

    expect(storedDelay()).toEqual({ after: '2d' });
  });

  it('marks the empty period of a new node, which publish refuses', () => {
    expect(waitFor().getAttribute('aria-invalid')).toBe('true');
  });

  it.each(['soon', '0s', '3 days', '{{ trigger.days }}d'])('marks %j, which publish would refuse', async (value) => {
    commit(waitFor(), value);
    await settle();

    expect(waitFor().getAttribute('aria-invalid')).toBe('true');
  });

  it('opens no decision form while the Delay waits', async () => {
    act(() => {
      setExecutionStarted('exec-1', '/stream');
      applyEvent(event({ type: 'node_waiting', nodeId: DELAY, payload: { dueAt: '2026-09-17T12:00:00.000Z' } }));
    });
    await settle();

    expect(container.querySelector('[data-decision-form]')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  // A run locks the canvas through isReadOnly (use-run-locks-canvas.ts).
  it('locks Wait for while the canvas is read-only during a run', async () => {
    act(() => useStore.setState({ isReadOnly: true }));
    await settle();

    expect(waitFor().disabled).toBe(true);
  });

  it.each(['2d', '90m', '{{trigger.waitDays}}d'])('takes %j without a mark', async (value) => {
    commit(waitFor(), value);
    await settle();

    expect(waitFor().getAttribute('aria-invalid')).not.toBe('true');
  });
});
