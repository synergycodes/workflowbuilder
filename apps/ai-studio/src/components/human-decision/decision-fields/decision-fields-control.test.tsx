import { useChangesTrackerStore, useStore } from '@workflowbuilder/sdk';
import type { WorkflowBuilderEdge, WorkflowBuilderNode } from '@workflowbuilder/sdk';
import type { Select } from '@workflowbuilder/ui';
import { type ComponentProps, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SDK internals by path: the public API mounts these only inside a whole <WorkflowBuilder.Root>.
import { registerCustomRenderers } from '../../../../../../packages/sdk/src/features/json-form/extension-registry';
import { NodeProperties } from '../../../../../../packages/sdk/src/features/properties-bar/components/node-properties/node-properties';
// The real receivers, not copies, as in ../../../nodes/human-decision/decision-request-contract.test.ts
// (follow-up: decision-request-contract-test-home).
import { decisionRequestSchema } from '../../../../../backend/src/domain/decision/decision-request-schema';
import { findDecisionRequest } from '../../../../../backend/src/domain/decision/find-decision-request';
import { validateSubmittedDecision } from '../../../../../backend/src/domain/decision/validate-submitted-decision';
import { workflowSnapshotSchema } from '../../../../../backend/src/domain/mapper/snapshot-schema';
import { refundReviewFlow, refundReviewRequest } from '../../../data/refund-review-flow';
import { useRunLocksCanvas } from '../../../hooks/use-run-locks-canvas';
import { delayPaletteItem } from '../../../nodes/delay';
import { humanDecisionNodeType, humanDecisionPaletteItem } from '../../../nodes/human-decision';
import { defaultDecisionRequest } from '../../../nodes/human-decision/default-properties-data';
import { reviewPaletteItem } from '../../../nodes/review';
import { executionEvent as event } from '../../../stores/execution-event.fixture';
import {
  applyConnectionLost,
  applyEvent,
  resetExecution,
  setExecutionStarted,
  useExecutionStore,
} from '../../../stores/use-execution-store';
import { FIELD_MODES } from '../../../utils/human-decision/decision-fields';
import { decisionActionsRenderer } from '../decision-actions/decision-actions-control';
import { decisionFormRenderer } from '../decision-form/decision-form-control';
import { ALL_HIDDEN_HINT, SOURCE_HINTS, decisionFieldsRenderer } from './decision-fields-control';

vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  return { ...actual, Icon: ({ name }: { name: string }) => <i data-icon={name} /> };
});

vi.mock('@workflowbuilder/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/ui')>();
  // jsdom cannot drive Base UI's portal; a native select with the same props stands in.
  function NativeSelect({ items, value, onValueChange, disabled }: ComponentProps<typeof Select>) {
    return (
      <select
        value={value === null || value === undefined ? '' : String(value)}
        disabled={disabled}
        onChange={(changeEvent) => onValueChange?.(changeEvent.target.value, changeEvent)}
      >
        {items.map((item) =>
          item.type === 'separator' ? null : (
            <option key={String(item.value)} value={String(item.value)}>
              {item.label}
            </option>
          ),
        )}
      </select>
    );
  }
  return { ...actual, Select: NativeSelect };
});

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

registerCustomRenderers([decisionFormRenderer, decisionFieldsRenderer, decisionActionsRenderer]);

const HUMAN = 'human-1';

const refundOutput = {
  type: 'object',
  properties: {
    refundAmount: { type: 'number', title: 'Refund amount' },
    orderDate: { type: 'string', title: 'Order date' },
    replyDraft: { type: 'string', title: 'Reply draft' },
    internalReasoning: { type: 'string', title: 'Internal reasoning' },
  },
};

function agent(id: string, outputSchema: unknown): WorkflowBuilderNode {
  return {
    id,
    type: 'node',
    position: { x: 0, y: 0 },
    data: {
      segments: [],
      properties: { label: id, description: '', systemPrompt: '', webSearch: false, outputSchema },
      type: 'ai-studio/ai-agent',
      icon: 'AiAgent',
    },
  };
}

function human(decisionRequest: unknown): WorkflowBuilderNode {
  return {
    id: HUMAN,
    type: humanDecisionNodeType,
    position: { x: 350, y: 0 },
    data: {
      segments: [],
      properties: { label: 'Review Refund', description: '', decisionRequest },
      type: humanDecisionNodeType,
      icon: 'UserCheck',
    },
  };
}

function delay(id: string): WorkflowBuilderNode {
  return {
    id,
    type: 'node',
    position: { x: 0, y: 0 },
    data: {
      segments: [],
      properties: { ...delayPaletteItem.defaultPropertiesData, delay: { after: '2d' } },
      type: delayPaletteItem.type,
      icon: delayPaletteItem.icon,
    },
  };
}

function edge(source: string, target = HUMAN): WorkflowBuilderEdge {
  return {
    id: `edge-${source}-${target}`,
    source,
    sourceHandle: 'source',
    target,
    targetHandle: 'target',
    type: 'labelEdge',
    data: {},
  };
}

function Host({ nodeId = HUMAN }: { nodeId?: string }) {
  const node = useStore((state) => state.nodes.find((candidate) => candidate.id === nodeId));
  return node ? <NodeProperties node={node} /> : null;
}

function RunLock() {
  useRunLocksCanvas();
  return null;
}

const storedProperties = (nodeId = HUMAN) =>
  useStore.getState().nodes.find((node) => node.id === nodeId)?.data.properties;
const runStatus = () => useExecutionStore.getState().status;
const storedSchema = () => (storedProperties()?.['decisionRequest'] as { schema: unknown }).schema;

// JsonForms debounces onChange by 10 ms.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

describe('the decision fields control in the real properties panel', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let dataUpdates = 0;
  let unsubscribe: () => void;

  beforeEach(() => {
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
    dataUpdates = 0;
    unsubscribe = useChangesTrackerStore.subscribe((state) => {
      if (state.lastChangeName === 'dataUpdate') dataUpdates += 1;
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    unsubscribe();
    act(() => root.unmount());
    container.remove();
    useStore.setState(useStore.getInitialState(), true);
    resetExecution();
  });

  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-output-field]')];
  const rowKeys = () => rows().map((row) => row.dataset['outputField']);
  const selects = () => rows().map((row) => row.querySelector('select')!);
  const sectionHeader = () =>
    [...container.querySelectorAll('[aria-expanded]')].find(
      (element) => element.textContent === 'Fields the decider sees',
    );
  // A row of the decider's form is found by its label, the way a person finds it.
  const formField = (label: string) =>
    [...container.querySelectorAll('[data-decision-form] span')]
      .find((span) => span.childElementCount === 0 && span.textContent === label)
      ?.parentElement?.parentElement?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ??
    undefined;

  async function renderPanel(nodes: WorkflowBuilderNode[], edges: WorkflowBuilderEdge[], nodeId = HUMAN) {
    useStore.setState({
      nodes,
      edges,
      selectedNodesIds: [nodeId],
      selectedEdgesIds: [],
      data: [humanDecisionPaletteItem, reviewPaletteItem],
    });
    act(() => root.render(<Host nodeId={nodeId} />));
    await settle();
  }

  const renderPaletteNode = (decisionRequest: unknown = defaultDecisionRequest) =>
    renderPanel([agent('draft-1', refundOutput), human(decisionRequest)], [edge('draft-1')]);

  async function choose(key: string, mode: string) {
    const select = container.querySelector<HTMLSelectElement>(`[data-output-field="${key}"] select`);
    if (!select) throw new Error(`no dropdown for ${key}`);
    act(() => {
      select.value = mode;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
  }

  it("lists the source's fields in its order, every one Hidden on a node fresh from the palette", async () => {
    await renderPaletteNode();

    expect(rowKeys()).toEqual(['refundAmount', 'orderDate', 'replyDraft', 'internalReasoning']);
    expect(selects().map((select) => select.value)).toEqual(Array.from({ length: 4 }, () => 'hidden'));
  });

  it('a pick is one undo step and stores the contract shape, leaving the rest of the node alone', async () => {
    await renderPaletteNode();

    await choose('orderDate', 'readOnly');

    expect(dataUpdates).toBe(1);
    expect(storedSchema()).toEqual({
      type: 'object',
      properties: { orderDate: { type: 'string', title: 'Order date', readOnly: true } },
    });
    expect((storedProperties()?.['decisionRequest'] as typeof defaultDecisionRequest).actions).toBe(
      defaultDecisionRequest.actions,
    );
    expect(storedProperties()?.['label']).toBe('Review Refund');
  });

  it('locks the dropdowns while the canvas is in the app bar read-only mode', async () => {
    await renderPaletteNode();

    act(() => useStore.getState().setReadOnly(true));
    expect(selects().every((select) => select.disabled)).toBe(true);

    act(() => useStore.getState().setReadOnly(false));
    expect(selects().every((select) => !select.disabled)).toBe(true);
  });

  it('steps aside from Run until Reset, section header included, even with the canvas lock lifted', async () => {
    await renderPaletteNode();
    act(() =>
      root.render(
        <>
          <RunLock />
          <Host />
        </>,
      ),
    );
    expect(sectionHeader()).toBeDefined();

    act(() => setExecutionStarted('exec-1', '/api/executions/exec-1/stream'));
    expect(runStatus()).toBe('pending');
    expect(sectionHeader()).toBeUndefined();

    act(() => useStore.getState().setReadOnly(false));
    act(() => applyEvent(event({ type: 'node_waiting', nodeId: HUMAN })));
    expect(sectionHeader()).toBeUndefined();

    act(() => applyConnectionLost());
    expect(runStatus()).toBe('disconnected');
    expect(sectionHeader()).toBeUndefined();

    act(() => {
      applyEvent(
        event({
          type: 'node_completed',
          nodeId: HUMAN,
          payload: { output: { action: 'approve', effect: 'resume', resolvedBy: 'human' } },
        }),
      );
      applyEvent(event({ type: 'execution_completed' }));
    });
    expect(sectionHeader()).toBeUndefined();

    act(() => resetExecution());
    expect(rows()).toHaveLength(4);
    expect(selects().every((select) => !select.disabled)).toBe(true);
  });

  it('with two predecessors, lists the fields of the declared proposal source', async () => {
    const summaryOutput = { type: 'object', properties: { summary: { type: 'string', title: 'Summary' } } };

    await renderPanel(
      [
        agent('draft-1', refundOutput),
        agent('draft-2', summaryOutput),
        human({ ...defaultDecisionRequest, proposalSourceNodeId: 'draft-2' }),
      ],
      [edge('draft-1'), edge('draft-2')],
    );

    expect(rowKeys()).toEqual(['summary']);
  });

  const stored = {
    ...defaultDecisionRequest,
    schema: { type: 'object', properties: { replyDraft: { type: 'string', title: 'Reply draft' } } },
  };
  const rowLabels = () => rows().map((row) => row.querySelector('span')?.textContent);
  const hints = () =>
    [...container.querySelectorAll<HTMLElement>('[data-decision-fields] [data-hint]')].map((hint) => ({
      variant: hint.dataset['hint'],
      text: hint.textContent,
    }));

  const statusRegion = () => container.querySelector('[data-decision-fields]')?.lastElementChild;

  it('with every field Hidden, a warning in the status region below the rows says none is visible, and nothing above', async () => {
    await renderPaletteNode();

    expect(hints()).toEqual([{ variant: 'warning', text: ALL_HIDDEN_HINT }]);
    expect(statusRegion()?.getAttribute('role')).toBe('status');
    expect(statusRegion()?.querySelector('[data-hint]')?.textContent).toBe(ALL_HIDDEN_HINT);
  });

  it('setting one field to Read-only clears the all-hidden warning and leaves the status region empty', async () => {
    await renderPaletteNode();
    expect(hints()).toEqual([{ variant: 'warning', text: ALL_HIDDEN_HINT }]);

    await choose('orderDate', 'readOnly');

    expect(hints()).toEqual([]);
    expect(statusRegion()?.getAttribute('role')).toBe('status');
    expect(statusRegion()?.childElementCount).toBe(0);
  });

  it('with the source switched to Plain text after every field was Hidden, only the noFields warning shows', async () => {
    await renderPaletteNode();
    expect(hints()).toEqual([{ variant: 'warning', text: ALL_HIDDEN_HINT }]);

    act(() =>
      useStore.setState({
        nodes: useStore
          .getState()
          .nodes.map((node) =>
            node.id === 'draft-1'
              ? { ...node, data: { ...node.data, properties: { ...node.data.properties, outputSchema: undefined } } }
              : node,
          ),
      }),
    );
    await settle();

    expect(hints()).toEqual([SOURCE_HINTS.noFields]);
  });

  it('with nothing connected, a neutral hint says nothing leads in, and keeps listing the stored fields', async () => {
    await renderPanel([agent('draft-1', refundOutput), human(stored)], []);

    expect(hints()).toEqual([SOURCE_HINTS.unconnected]);
    expect(container.querySelector('[data-decision-fields] [data-hint]')?.hasAttribute('role')).toBe(false);
    expect(rowLabels()).toEqual(['Reply draft (not in the source)']);
  });

  it('with nothing connected, Run does not start, as the hint says: the backend refuses the snapshot', async () => {
    await renderPanel([agent('draft-1', refundOutput), human(stored)], []);

    const { nodes, edges } = useStore.getState();
    const parsed = workflowSnapshotSchema.safeParse(structuredClone({ nodes, edges }));
    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toContain('source_missing');
  });

  it('with two predecessors and no declared source, a neutral hint says several blocks lead in', async () => {
    await renderPanel(
      [agent('draft-1', refundOutput), agent('draft-2', refundOutput), human(stored)],
      [edge('draft-1'), edge('draft-2')],
    );

    expect(hints()).toEqual([SOURCE_HINTS.ambiguous]);
    expect(rowLabels()).toEqual(['Reply draft (not in the source)']);
  });

  it('a declared source that is not a predecessor is not read: with another block connected, no hint', async () => {
    const ghost = { ...refundReviewRequest, proposalSourceNodeId: 'ghost' };
    await renderPanel([agent('draft-1', refundOutput), human(ghost)], [edge('draft-1')]);

    expect(hints()).toEqual([]);
    expect(rowLabels()).toEqual([
      'Refund amount (not in the source)',
      'Order date (not in the source)',
      'Reply draft (not in the source)',
    ]);
  });

  it('a declared source that is not a predecessor is not read: with nothing connected, the unconnected hint', async () => {
    const ghost = { ...refundReviewRequest, proposalSourceNodeId: 'ghost' };
    await renderPanel([agent('draft-1', refundOutput), human(ghost)], []);

    expect(hints()).toEqual([SOURCE_HINTS.unconnected]);
  });

  describe('behind a Delay', () => {
    it('lists the fields of the step in front of the Delay, with no hint', async () => {
      await renderPanel(
        [agent('draft-1', refundOutput), delay('wait-1'), human(stored)],
        [edge('draft-1', 'wait-1'), edge('wait-1')],
      );

      expect(rowKeys()).toEqual(['refundAmount', 'orderDate', 'replyDraft', 'internalReasoning']);
      expect(hints()).toEqual([]);
    });

    it('lists the fields of the step in front of two Delays in a row', async () => {
      await renderPanel(
        [agent('draft-1', refundOutput), delay('wait-1'), delay('wait-2'), human(stored)],
        [edge('draft-1', 'wait-1'), edge('wait-1', 'wait-2'), edge('wait-2')],
      );

      expect(rowKeys()).toEqual(['refundAmount', 'orderDate', 'replyDraft', 'internalReasoning']);
    });

    it('with nothing leading into the Delay, a neutral hint says to connect a block before the first Delay', async () => {
      await renderPanel([agent('draft-1', refundOutput), delay('wait-1'), human(stored)], [edge('wait-1')]);

      expect(hints()).toEqual([SOURCE_HINTS.unconnectedDelay]);
      expect(SOURCE_HINTS.unconnectedDelay.variant).toBe('neutral');
      expect(rowLabels()).toEqual(['Reply draft (not in the source)']);
    });

    it('with nothing leading into the Delay, Run does not start, as the hint says: the backend refuses the snapshot', async () => {
      await renderPanel([agent('draft-1', refundOutput), delay('wait-1'), human(stored)], [edge('wait-1')]);

      const { nodes, edges } = useStore.getState();
      const parsed = workflowSnapshotSchema.safeParse(structuredClone({ nodes, edges }));
      expect(parsed.success).toBe(false);
      expect(JSON.stringify(parsed.error?.issues)).toContain('source_missing');
    });

    it('with several blocks leading into the Delays, a neutral hint says to keep one block before them', async () => {
      await renderPanel(
        [agent('draft-1', refundOutput), agent('draft-2', refundOutput), delay('wait-1'), human(stored)],
        [edge('draft-1', 'wait-1'), edge('draft-2', 'wait-1'), edge('wait-1')],
      );

      expect(hints()).toEqual([SOURCE_HINTS.ambiguousDelay]);
      expect(SOURCE_HINTS.ambiguousDelay).toEqual({
        variant: 'neutral',
        text: 'Several blocks lead into the Delays in front of this block - keep one block before them so its output fields appear here.',
      });
      expect(rowLabels()).toEqual(['Reply draft (not in the source)']);
    });

    it('with nothing leading into the first of two Delays, the hint says to connect a block before the first Delay', async () => {
      await renderPanel(
        [agent('draft-1', refundOutput), delay('wait-1'), delay('wait-2'), human(stored)],
        [edge('wait-1', 'wait-2'), edge('wait-2')],
      );

      expect(hints()).toEqual([SOURCE_HINTS.unconnectedDelay]);
      expect(SOURCE_HINTS.unconnectedDelay.text).toBe(
        "Nothing leads into the Delays in front of this block yet. Connect a block before the first Delay - its output fields will appear here (e.g. the AI step). Run won't start until then.",
      );
    });
  });

  describe('on the "Refund Review" template', () => {
    const template = refundReviewFlow.value.diagram;
    // The first decider: a Review node, so the panel is exercised on both palette types.
    const DECIDER = 'review-1';
    const renderTemplate = (nodes: WorkflowBuilderNode[] = template.nodes) =>
      renderPanel(nodes, template.edges, DECIDER);

    // What the backend answers at decision time: the snapshot the run carries, then the submitted edits.
    function answerTo(edits: Record<string, unknown>): string {
      const { nodes, edges } = useStore.getState();
      const parsed = workflowSnapshotSchema.safeParse(structuredClone({ nodes, edges }));
      if (!parsed.success) throw new Error(`snapshot refused: ${JSON.stringify(parsed.error.issues)}`);
      const found = findDecisionRequest(parsed.data, DECIDER);
      if (found.error !== undefined) throw new Error(found.error);
      return validateSubmittedDecision(found.request, { action: 'approve', edits }).error?.code ?? 'accepted';
    }

    const edit: Record<string, unknown> = {
      refundAmount: 40,
      orderDate: '2026-09-01',
      replyDraft: 'Hi',
      internalReasoning: 'Why',
    };
    const ANSWER = {
      hidden: 'unknown_field',
      readOnly: 'field_not_editable',
      editable: 'accepted',
      required: 'accepted',
    };
    const templateOutput = {
      refundAmount: 49,
      orderDate: '2026-09-02',
      replyDraft: 'Hi Marcus, we refunded the duplicate charge.',
      internalReasoning: 'Duplicate charge, refunded in full.',
    };

    it("lists the draft's four fields under their titles, in the draft's order, with the template's picks and no hint", async () => {
      await renderTemplate();

      expect(rowLabels()).toEqual(['Refund amount', 'Order date', 'Reply draft', 'Internal reasoning']);
      expect(selects().map((select) => select.value)).toEqual(['required', 'readOnly', 'editable', 'hidden']);
      expect(hints()).toEqual([]);
      expect(statusRegion()?.getAttribute('role')).toBe('status');
    });

    it('as shipped, the backend refuses an edit to the read-only and the hidden field and takes the rest', async () => {
      await renderTemplate();

      expect(answerTo({ refundAmount: 40 })).toBe('accepted');
      expect(answerTo({ orderDate: '2026-09-01' })).toBe('field_not_editable');
      expect(answerTo({ replyDraft: 'Hi' })).toBe('accepted');
      expect(answerTo({ internalReasoning: 'Why' })).toBe('unknown_field');
    });

    it.each(Object.keys(edit).flatMap((key) => FIELD_MODES.map((mode) => [key, mode] as const)))(
      '%s picked %s stores a request the backend takes, and an edit to it gets the answer the pick promises',
      async (key, mode) => {
        await renderTemplate();

        await choose(key, mode);

        const request = storedProperties(DECIDER)?.['decisionRequest'];
        const parsed = decisionRequestSchema.safeParse(request);
        expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
        expect(answerTo({ [key]: edit[key] })).toBe(ANSWER[mode]);
      },
    );

    it('a pick leaves the template itself as it was, for the next time it is opened', async () => {
      await renderTemplate();

      await choose('orderDate', 'editable');
      await choose('internalReasoning', 'readOnly');

      expect(storedProperties(DECIDER)?.['decisionRequest']).not.toBe(refundReviewRequest);
      expect(refundReviewRequest.schema).toEqual({
        type: 'object',
        properties: {
          refundAmount: { type: 'number', title: 'Refund amount' },
          orderDate: { type: 'string', title: 'Order date', readOnly: true },
          replyDraft: { type: 'string', title: 'Reply draft' },
        },
        required: ['refundAmount'],
      });
    });

    it("a pick made before Run is the decider's form: a Hidden field is absent, a Read-only one disabled", async () => {
      await renderTemplate();
      await choose('replyDraft', 'hidden');
      await choose('internalReasoning', 'readOnly');

      act(() => {
        setExecutionStarted('exec-1', '/api/executions/exec-1/stream');
        applyEvent(event({ type: 'node_completed', nodeId: 'draft-1', payload: { output: templateOutput } }));
        applyEvent(event({ type: 'node_waiting', nodeId: DECIDER }));
      });
      await settle();

      expect(container.querySelector('[data-decision-form]')).not.toBeNull();
      expect(formField('Reply draft')).toBeUndefined();
      expect(formField('Internal reasoning')?.value).toBe('Duplicate charge, refunded in full.');
      expect(formField('Internal reasoning')?.disabled).toBe(true);
      expect(formField('Order date')?.disabled).toBe(true);
      expect(formField('Refund amount')?.value).toBe('49');
      expect(formField('Refund amount')?.disabled).toBe(false);
    });

    const withDraftProperties = (change: (properties: Record<string, unknown>) => Record<string, unknown>) =>
      template.nodes.map((node) =>
        node.id === 'draft-1' ? { ...node, data: { ...node.data, properties: change(node.data.properties) } } : node,
      );

    it('with the draft on Plain text, a warning says it declares no fields, and the stored ones stay listed', async () => {
      await renderTemplate(withDraftProperties((properties) => ({ ...properties, outputSchema: undefined })));

      expect(hints()).toEqual([SOURCE_HINTS.noFields]);
      expect(rowLabels()).toEqual([
        'Refund amount (not in the source)',
        'Order date (not in the source)',
        'Reply draft (not in the source)',
      ]);
    });

    it('with a draft that still declares one of the stored fields, marks the others and gives no hint', async () => {
      const amountOnly = { type: 'object', properties: { refundAmount: { type: 'number', title: 'Refund amount' } } };

      await renderTemplate(withDraftProperties((properties) => ({ ...properties, outputSchema: amountOnly })));

      expect(hints()).toEqual([]);
      expect(rowLabels()).toEqual([
        'Refund amount',
        'Order date (not in the source)',
        'Reply draft (not in the source)',
      ]);
    });
  });
});
