import { useChangesTrackerStore, useStore } from '@workflowbuilder/sdk';
import type { WorkflowBuilderEdge, WorkflowBuilderNode } from '@workflowbuilder/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { humanDecisionNodeType, humanDecisionPaletteItem } from '.';
// SDK internals by path: the public API mounts these only inside a whole <WorkflowBuilder.Root>.
import { registerCustomRenderers } from '../../../../../packages/sdk/src/features/json-form/extension-registry';
import { NodeProperties } from '../../../../../packages/sdk/src/features/properties-bar/components/node-properties/node-properties';
import {
  EXPIRES_AFTER_PLACEHOLDER,
  deadlineFieldRenderer,
} from '../../components/human-decision/deadline-field/deadline-field-control';
import { decisionActionsRenderer } from '../../components/human-decision/decision-actions/decision-actions-control';
import { decisionFieldsRenderer } from '../../components/human-decision/decision-fields/decision-fields-control';
import { decisionFormRenderer } from '../../components/human-decision/decision-form/decision-form-control';
import { resetExecution } from '../../stores/use-execution-store';
import { EXPIRED_PORT } from '../../utils/human-decision/deadline';
import { defaultDecisionRequest, defaultPropertiesData } from './default-properties-data';

vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  return { ...actual, Icon: ({ name }: { name: string }) => <i data-icon={name} /> };
});

registerCustomRenderers([decisionFormRenderer, decisionFieldsRenderer, decisionActionsRenderer, deadlineFieldRenderer]);

const HUMAN = 'human-1';

const human: WorkflowBuilderNode = {
  id: HUMAN,
  type: humanDecisionNodeType,
  position: { x: 350, y: 0 },
  data: {
    segments: [],
    properties: { ...defaultPropertiesData, label: 'Review Refund', description: 'Checks the refund' },
    type: humanDecisionNodeType,
    icon: 'UserCheck',
  },
};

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

describe('the Human task properties panel', () => {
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
    useStore.setState({
      nodes: [human],
      edges,
      selectedNodesIds: [HUMAN],
      selectedEdgesIds: [],
      data: [humanDecisionPaletteItem],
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

  const sectionHeaders = () => [...container.querySelectorAll('[aria-expanded]')].map((element) => element.textContent);
  const input = (placeholder: string) => {
    const found = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
    if (!found) throw new Error(`no field with the placeholder ${placeholder}`);
    return found;
  };

  it('opens with General information, then the fields the decider sees, the decider actions and the deadline', () => {
    expect(sectionHeaders()).toEqual(['General information', 'Fields the decider sees', 'Decider actions', 'Deadline']);
  });

  it("groups the node's title and description, and no Status field", () => {
    expect(input('Node Title...').value).toBe('Review Refund');
    expect(input('Type your description here...').value).toBe('Checks the refund');
    expect(container.textContent).not.toContain('Status');
  });

  it('a description is stored on the node as one undo step, leaving the request alone', async () => {
    commit(input('Type your description here...'), 'A person approves the refund');
    await settle();

    expect(storedProperties()?.['description']).toBe('A person approves the refund');
    expect(storedProperties()?.['decisionRequest']).toBe(defaultPropertiesData.decisionRequest);
    expect(trackedChanges).toBe(1);
  });

  const expiresAfter = () => input(EXPIRES_AFTER_PLACEHOLDER);

  it('a node saved before deadlines opens with Expires after empty', () => {
    expect(expiresAfter().value).toBe('');
    expect(storedRequest()).not.toHaveProperty('deadline');
  });

  it('a value writes a route deadline on the Expired port, as one undo step', async () => {
    commit(expiresAfter(), ' 3d ');
    await settle();

    expect(storedRequest()?.['deadline']).toEqual({ after: '3d', policy: 'route', port: EXPIRED_PORT });
    expect(storedRequest()?.['actions']).toEqual(defaultDecisionRequest.actions);
    expect(trackedChanges).toBe(1);
  });

  it('clearing the value removes the deadline, as one undo step', async () => {
    commit(expiresAfter(), '3d');
    await settle();
    commit(expiresAfter(), '');
    await settle();

    expect(storedRequest()).toEqual(defaultDecisionRequest);
    expect(trackedChanges).toBe(2);
  });

  it('leaving the field unchanged records no undo step', async () => {
    commit(expiresAfter(), '');
    await settle();

    expect(trackedChanges).toBe(0);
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
