import { useChangesTrackerStore, useStore } from '@workflowbuilder/sdk';
import type { PaletteItem, WorkflowBuilderEdge, WorkflowBuilderNode } from '@workflowbuilder/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { humanDecisionPaletteItem } from '.';
// SDK internals by path: the public API mounts these only inside a whole <WorkflowBuilder.Root>.
import { registerCustomRenderers } from '../../../../../packages/sdk/src/features/json-form/extension-registry';
import { NodeProperties } from '../../../../../packages/sdk/src/features/properties-bar/components/node-properties/node-properties';
import { deadlineFieldRenderer } from '../../components/human-decision/deadline-field/deadline-field-control';
import { decisionActionsRenderer } from '../../components/human-decision/decision-actions/decision-actions-control';
import { decisionFieldsRenderer } from '../../components/human-decision/decision-fields/decision-fields-control';
import { decisionFormRenderer } from '../../components/human-decision/decision-form/decision-form-control';
import { PERIOD_PLACEHOLDER } from '../../components/period-input/period-input';
import { resetExecution } from '../../stores/use-execution-store';
import { EXPIRED_PORT } from '../../utils/human-decision/deadline';
import { reviewPaletteItem } from '../review';
import { reviewDecisionRequest } from '../review/default-properties-data';
import { defaultDecisionRequest, defaultPropertiesData } from './default-properties-data';
import type { HumanDecisionSchema } from './schema';

vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  return { ...actual, Icon: ({ name }: { name: string }) => <i data-icon={name} /> };
});

registerCustomRenderers([decisionFormRenderer, decisionFieldsRenderer, decisionActionsRenderer, deadlineFieldRenderer]);

const HUMAN = 'human-1';

const edges: WorkflowBuilderEdge[] = [];

function Host() {
  const node = useStore((state) => state.nodes.find((candidate) => candidate.id === HUMAN));
  return node ? <NodeProperties node={node} /> : null;
}

const storedProperties = () => useStore.getState().nodes.find((node) => node.id === HUMAN)?.data.properties;
const storedRequest = () => storedProperties()?.['decisionRequest'] as Record<string, unknown> | undefined;

// JsonForms debounces onChange by 10 ms.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

// The editor's text controls keep the typing locally and hand the value over on blur.
function commit(element: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, text);
  act(() => {
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

// Mounts the panel of one node, selected, around each test of the calling describe.
function mountPanelPerTest(item: PaletteItem<HumanDecisionSchema>) {
  const panel = { container: document.createElement('div'), trackedChanges: 0 };
  let root: ReturnType<typeof createRoot>;
  let unsubscribe: () => void;

  beforeEach(async () => {
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
    panel.trackedChanges = 0;
    unsubscribe = useChangesTrackerStore.subscribe(() => {
      panel.trackedChanges += 1;
    });
    panel.container = document.createElement('div');
    document.body.append(panel.container);
    root = createRoot(panel.container);
    const node: WorkflowBuilderNode = {
      id: HUMAN,
      type: item.type,
      position: { x: 350, y: 0 },
      data: {
        segments: [],
        properties: { ...item.defaultPropertiesData, label: 'Review Refund', description: 'Checks the refund' },
        type: item.type,
        icon: item.icon,
      },
    };
    useStore.setState({ nodes: [node], edges, selectedNodesIds: [HUMAN], selectedEdgesIds: [], data: [item] });
    act(() => root.render(<Host />));
    await settle();
  });

  afterEach(() => {
    unsubscribe();
    act(() => root.unmount());
    panel.container.remove();
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
  });

  const input = (placeholder: string) => {
    const found = panel.container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
    if (!found) throw new Error(`no field with the placeholder ${placeholder}`);
    return found;
  };
  const sectionHeaders = () =>
    [...panel.container.querySelectorAll('[aria-expanded]')].map((element) => element.textContent);

  return { panel, input, sectionHeaders };
}

describe('the Human task properties panel', () => {
  const { panel, input, sectionHeaders } = mountPanelPerTest(humanDecisionPaletteItem);

  it('opens with General information, then the fields the decider sees, the decider actions and the deadline', () => {
    expect(sectionHeaders()).toEqual(['General information', 'Fields the decider sees', 'Decider actions', 'Deadline']);
  });

  it("groups the node's title and description, and no Status field", () => {
    expect(input('Node Title...').value).toBe('Review Refund');
    expect(input('Type your description here...').value).toBe('Checks the refund');
    expect(panel.container.textContent).not.toContain('Status');
  });

  it('a description is stored on the node as one undo step, leaving the request alone', async () => {
    commit(input('Type your description here...'), 'A person approves the refund');
    await settle();

    expect(storedProperties()?.['description']).toBe('A person approves the refund');
    expect(storedProperties()?.['decisionRequest']).toBe(defaultPropertiesData.decisionRequest);
    expect(panel.trackedChanges).toBe(1);
  });
});

describe.each([
  { name: 'Human decision', item: humanDecisionPaletteItem, request: defaultDecisionRequest },
  { name: 'Review', item: reviewPaletteItem, request: reviewDecisionRequest },
])('the Deadline section of $name', ({ item, request }) => {
  const { panel, input } = mountPanelPerTest(item);
  const expiresAfter = () => input(PERIOD_PLACEHOLDER);
  const warning = () => panel.container.querySelector('[data-deadline-unwired]')?.textContent;

  it('a node saved before deadlines opens with Expires after empty', () => {
    expect(expiresAfter().value).toBe('');
    expect(storedRequest()).not.toHaveProperty('deadline');
  });

  it('a value writes a route deadline on the Expired port, as one undo step', async () => {
    commit(expiresAfter(), ' 3d ');
    await settle();

    expect(storedRequest()?.['deadline']).toEqual({ after: '3d', policy: 'route', port: EXPIRED_PORT });
    expect(storedRequest()?.['actions']).toEqual(request.actions);
    expect(panel.trackedChanges).toBe(1);
  });

  it('clearing the value removes the deadline, as one undo step', async () => {
    commit(expiresAfter(), '3d');
    await settle();
    commit(expiresAfter(), '');
    await settle();

    expect(storedRequest()).toEqual(request);
    expect(panel.trackedChanges).toBe(2);
  });

  it('leaving the field unchanged records no undo step', async () => {
    commit(expiresAfter(), '');
    await settle();

    expect(panel.trackedChanges).toBe(0);
  });

  it('shows the stored period again when undo puts back an earlier request', async () => {
    commit(expiresAfter(), '3d');
    await settle();
    act(() => {
      useStore.setState((state) => ({
        nodes: state.nodes.map((node) => ({
          ...node,
          data: { ...node.data, properties: { ...node.data.properties, decisionRequest: request } },
        })),
      }));
    });
    await settle();

    expect(expiresAfter().value).toBe('');
  });

  it('warns while the Expired output has no path, and stops once an edge leaves it', async () => {
    expect(warning()).toBeUndefined();

    commit(expiresAfter(), '3d');
    await settle();

    expect(warning()).toBe('"Expired" has no path yet, so a run whose deadline passes ends as incomplete.');

    const expiredEdge = {
      id: 'e-expired',
      source: HUMAN,
      sourceHandle: EXPIRED_PORT,
      target: 'next-1',
      targetHandle: 'target',
    };
    act(() => useStore.setState({ edges: [{ ...expiredEdge, type: 'labelEdge', data: {} }] }));
    await settle();

    expect(warning()).toBeUndefined();
  });

  it.each(['soon', '0s', '3 days', '{{ trigger.days }}d'])('marks %j, which publish would refuse', async (value) => {
    commit(expiresAfter(), value);
    await settle();

    expect(expiresAfter().getAttribute('aria-invalid')).toBe('true');
  });

  it.each(['3d', '90m', '{{trigger.waitDays}}d'])('takes %j without a mark', async (value) => {
    commit(expiresAfter(), value);
    await settle();

    expect(expiresAfter().getAttribute('aria-invalid')).not.toBe('true');
  });
});
