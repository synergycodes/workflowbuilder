import { type ComponentProps, Fragment, type ReactNode, StrictMode, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The editor's real form, so the decision form runs with the controls and validator the panel gives it.
import { registerCustomRenderers } from '../../../../../../packages/sdk/src/features/json-form/extension-registry';
import { JSONForm } from '../../../../../../packages/sdk/src/features/json-form/json-form';
import { workflowBuilderValidator } from '../../../../../../packages/sdk/src/utils/validation/workflow-builder-validator/workflow-builder-validator';
import { type SubmitDecisionResult, submitDecision } from '../../../adapters/submit-decision';
import { delayNodeType } from '../../../nodes/delay';
import { schema as nodeSchema } from '../../../nodes/human-decision/schema';
import { uischema as nodeUischema } from '../../../nodes/human-decision/uischema';
import { executionEvent as event } from '../../../stores/execution-event.fixture';
import {
  applyEvent,
  applySnapshot,
  requestDecisionFocus,
  resetExecution,
  saveDecisionSend,
  setExecutionStarted,
  useExecutionStore,
} from '../../../stores/use-execution-store';
import { reviewRequest } from '../../../utils/human-decision/review-request.fixture';
import { decisionFormRenderer } from './decision-form-control';

// The sidebar renders for the single selected node; the test moves the selection by hand, and the node's properties are
// the data it last rendered.
const selection: { nodeId: string | undefined; properties: unknown } = { nodeId: 'human-1', properties: undefined };
const baseEdges = [
  { id: 'e1', source: 'draft-1', target: 'human-1' },
  { id: 'e2', source: 'human-1', target: 'send-1' },
  { id: 'e3', source: 'draft-2', target: 'human-2' },
];
// The diagram the form reads its proposal source from; a test that redraws it renders again.
const graph: {
  nodes: { id: string; data: { type: string } }[];
  edges: { id: string; source: string; target: string }[];
} = {
  nodes: [],
  edges: baseEdges,
};

vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  return {
    ...actual,
    useSingleSelectedElement: () =>
      selection.nodeId === undefined
        ? null
        : { node: { id: selection.nodeId, data: { properties: selection.properties } }, edge: null },
    useStore: (selector: (state: typeof graph) => unknown) => selector(graph),
    // Rendered in place: without the properties panel the real one has no footer to render into.
    PropertiesPanelFooterContent: ({ children }: { children?: ReactNode }) => (
      <div data-properties-panel-footer>{children}</div>
    ),
  };
});

vi.mock('../../../adapters/submit-decision', () => ({ submitDecision: vi.fn() }));
const submit = vi.mocked(submitDecision);

registerCustomRenderers([decisionFormRenderer]);

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const draftOutput = {
  refundAmount: 80,
  orderDate: '2026-09-01',
  replyDraft: 'Dear customer',
  itemCount: 3,
  internalReasoning: 'hidden',
};

// With the app bar's read-only switch lifted, undo can take a pick back while the node waits.
function refundAmountReadOnly() {
  const refundAmount = { type: 'number', title: 'Refund amount', readOnly: true };
  return {
    ...reviewRequest,
    schema: { ...reviewRequest.schema, properties: { ...reviewRequest.schema.properties, refundAmount } },
  };
}

// A text field the panel sets to Editable and required: a plain `string`, since the pick drops `null` from the type.
function replyDraftRequired() {
  return { ...reviewRequest, schema: { ...reviewRequest.schema, required: ['refundAmount', 'replyDraft'] } };
}

// The Review preset's shape: a second resume action between the first and the reject.
function withEscalate() {
  const [approve, reject] = reviewRequest.actions;
  const escalate = {
    name: 'escalate',
    label: 'Escalate',
    effect: 'resume',
    port: 'source:inner:escalated',
    reasonRequired: true,
  };
  return { ...reviewRequest, actions: [approve, escalate, reject] };
}

function withEscalateAndHold(reasonRequired = false) {
  const [approve, escalate, reject] = withEscalate().actions;
  const hold = { name: 'hold', label: 'Hold', effect: 'resume', port: 'source:inner:held', reasonRequired };
  return { ...reviewRequest, actions: [approve, escalate, hold, reject] };
}

function withFlaggedHold() {
  return withEscalateAndHold(true);
}

function withFlaggedApprove() {
  const [approve, reject] = reviewRequest.actions;
  return { ...reviewRequest, actions: [{ ...approve, reasonRequired: true }, reject] };
}

const humanOneWait = { executionId: 'exec-1', nodeId: 'human-1', attempt: 1 };

function parkHumanOne(output: unknown = draftOutput) {
  act(() => {
    applyEvent(event({ type: 'node_completed', nodeId: 'draft-1', payload: { output } }));
    applyEvent(event({ type: 'node_waiting', nodeId: 'human-1' }));
  });
}

// A reconnected stream replays the run as a snapshot, so every output arrives as a new object.
function reconnect() {
  const { executionId, events } = useExecutionStore.getState();
  const replayed = structuredClone(events);
  act(() =>
    applySnapshot({ executionId: executionId!, status: 'waiting', lastSequence: replayed.length, events: replayed }),
  );
}

function decideHumanOne(output: unknown) {
  act(() => applyEvent(event({ type: 'node_completed', nodeId: 'human-1', payload: { output } })));
}

// The editor's text controls keep the typing locally and hand the value over on blur.
function commit(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, text);
  act(() => {
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

// JsonForms reports a change after a short debounce; the buttons and the node data follow that report.
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function sentEdits() {
  return submit.mock.calls[0]?.[1]?.edits;
}

// An action dialog renders in a portal on the page, outside the panel.
function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function dialogText() {
  return dialog()?.querySelector('textarea') ?? undefined;
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

// StrictMode mounts every effect twice, so each form writes a draft as it mounts; a production build does not.
// Each mode hides regressions the other one catches.
describe.each([
  ['in development', StrictMode],
  ['without StrictMode, as a production build mounts', Fragment],
])('the decision form in the properties panel, %s', (_mode, Mode) => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let nodeChanges: unknown[];
  let renderedData: unknown[];

  const render = (decisionRequest: unknown = reviewRequest, readonly = false) => {
    // JsonForms reports a change after its debounce even from an unmounted form, so each test keeps its own list.
    const changes = nodeChanges;
    const data = { label: 'Review Refund', description: '', decisionRequest };
    renderedData.push(data);
    selection.properties = data;
    act(() =>
      root.render(
        <Mode>
          <JSONForm
            schema={nodeSchema}
            uischema={nodeUischema as ComponentProps<typeof JSONForm>['uischema']}
            data={data}
            readonly={readonly}
            onChange={({ data }) => changes.push(data)}
          />
        </Mode>,
      ),
    );
  };

  beforeEach(() => {
    resetExecution();
    selection.nodeId = 'human-1';
    graph.nodes = [];
    graph.edges = baseEdges;
    nodeChanges = [];
    renderedData = [];
    submit.mockReset();
    submit.mockResolvedValue({ ok: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => setExecutionStarted('exec-1', 'http://backend/stream'));
    render();
  });

  afterEach(async () => {
    await settle();
    act(() => root.unmount());
    container.remove();
    // The form never writes the node: whatever node data the panel reports is data the test rendered.
    for (const data of nodeChanges) {
      expect(renderedData).toContainEqual(data);
    }
  });

  const form = () => container.querySelector('[data-decision-form]');
  const record = () => container.querySelector('[data-decision-record]');
  // A row is found by its label, the way a person finds it.
  const labelled = (label: string) =>
    [...container.querySelectorAll('span')].find((span) => span.childElementCount === 0 && span.textContent === label)
      ?.parentElement?.parentElement ?? undefined;
  const fieldOf = (label: string) =>
    labelled(label)?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ?? undefined;
  const valueOf = (label: string) => labelled(label)?.querySelector('p')?.textContent ?? undefined;
  const hasError = (label: string) => labelled(label)!.querySelector('[aria-invalid="true"]') !== null;
  const button = (label: string, within: ParentNode = container) =>
    [...within.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)!;
  const dialogButton = (label: string) => button(label, dialog()!);

  describe('what it shows', () => {
    it('renders nothing until the node waits, then the fields the request declares', () => {
      expect(form()).toBeNull();

      parkHumanOne();

      for (const label of ['Refund amount', 'orderDate', 'Reply draft', 'Item count', 'Expedite']) {
        expect(labelled(label), label).toBeDefined();
      }
      expect(labelled('Discount')).toBeUndefined();
      expect(labelled('tags')).toBeUndefined();
      expect(container.textContent).not.toContain('internalReasoning');
    });

    it('fills the fields from the proposal and disables the read-only one', () => {
      parkHumanOne();

      expect(fieldOf('Refund amount')?.value).toBe('80');
      expect(fieldOf('orderDate')?.value).toBe('2026-09-01');
      expect(fieldOf('orderDate')?.disabled).toBe(true);
      expect(fieldOf('Reply draft')?.value).toBe('Dear customer');
      expect(fieldOf('Reply draft')?.disabled).toBe(false);
    });

    it('puts the actions in the properties panel footer and leaves the fields out of it', () => {
      parkHumanOne();

      const footer = container.querySelector('[data-properties-panel-footer]');
      expect(footer?.contains(button('Approve')!)).toBe(true);
      expect(footer?.contains(fieldOf('Refund amount')!)).toBe(false);
    });

    it('renders nothing for a node whose properties carry no well-formed request', () => {
      parkHumanOne();
      render({ actions: 'approve' });

      expect(form()).toBeNull();
    });

    it('lets the person decide while the canvas is read-only, as it is for the whole run', async () => {
      render(reviewRequest, true);
      parkHumanOne();

      expect(fieldOf('Title')?.disabled).toBe(true);
      expect(fieldOf('Refund amount')?.disabled).toBe(false);

      commit(fieldOf('Refund amount')!, '120');
      await click(button('Approve'));

      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('keeps the page and the reject when the validator cannot check the request', async () => {
      // Valid in JavaScript, but not under the `u` flag the SDK validator compiles patterns with.
      const schema = {
        type: 'object',
        properties: { note: { type: 'string', title: 'Note', pattern: String.raw`^ORD\-\d+$` } },
      };
      render({ ...reviewRequest, schema });
      parkHumanOne({ note: 'ORD-1' });

      expect(fieldOf('Title')).toBeDefined();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('cannot be shown here');
      expect(button('Approve').disabled).toBe(true);

      await click(button('Reject…'));
      await click(dialogButton('Confirm Rejection'));

      expect(submit).toHaveBeenCalledWith(humanOneWait, { action: 'reject', reason: '' });
    });

    it('takes the proposal from the declared source of two in front', () => {
      graph.edges = [...baseEdges, { id: 'e4', source: 'draft-2', target: 'human-1' }];
      render({ ...reviewRequest, proposalSourceNodeId: 'draft-2' });
      act(() =>
        applyEvent(event({ type: 'node_completed', nodeId: 'draft-2', payload: { output: { refundAmount: 15 } } })),
      );
      parkHumanOne();

      expect(fieldOf('Refund amount')?.value).toBe('15');
    });

    it.each([
      ['one Delay', ['wait-1']],
      ['two Delays in a row', ['wait-1', 'wait-2']],
    ])("behind %s, shows the output of the step in front, not the Delay's", (_name, delays) => {
      const chain = ['draft-1', ...delays, 'human-1'];
      graph.nodes = delays.map((id) => ({ id, data: { type: delayNodeType } }));
      graph.edges = chain.slice(1).map((target, index) => ({ id: `chain-${index}`, source: chain[index]!, target }));
      render();
      act(() => {
        applyEvent(event({ type: 'node_completed', nodeId: 'draft-1', payload: { output: draftOutput } }));
        for (const id of delays) {
          applyEvent(event({ type: 'node_completed', nodeId: id, payload: { output: { resolvedBy: 'timer' } } }));
        }
        applyEvent(event({ type: 'node_waiting', nodeId: 'human-1' }));
      });

      expect(fieldOf('Refund amount')?.value).toBe('80');
    });

    it('checks the fields with the validator the editor hands it, which runs without eval', () => {
      const compile = vi.spyOn(workflowBuilderValidator, 'compile');

      parkHumanOne();

      expect(compile).toHaveBeenCalledWith(reviewRequest.schema);
      compile.mockRestore();
    });

    it('leaves out a field JsonForms cannot address, and still edits one whose key it escapes', async () => {
      const properties = {
        'a/b': { type: 'string', title: 'Slash' },
        'a.b': { type: 'string', title: 'Dot' },
        'x~~y': { type: 'string', title: 'Tildes' },
        constructor: { type: 'string', title: 'Constructor' },
        // Neither has a value, so JsonForms reads the empty key as the whole form and lodash the bracket as a path.
        '': { type: 'string', title: 'Empty' },
        'a[0]': { type: 'string', title: 'Bracket' },
      };
      render({ ...reviewRequest, schema: { type: 'object', properties } });
      parkHumanOne({ 'a/b': 'one', 'a.b': 'two', 'x~~y': 'three', constructor: 'four' });

      expect(labelled('Dot')).toBeUndefined();
      expect(labelled('Tildes')).toBeUndefined();
      expect(labelled('Constructor')).toBeUndefined();
      expect(labelled('Empty')).toBeUndefined();
      expect(labelled('Bracket')).toBeUndefined();
      expect(fieldOf('Slash')?.value).toBe('one');

      commit(fieldOf('Slash')!, 'changed');
      await click(button('Approve'));

      expect(sentEdits()).toEqual({ 'a/b': 'changed' });
    });

    it('shows and edits a required field that structured output types with null', async () => {
      const schema = {
        type: 'object',
        properties: { note: { type: ['string', 'null'], title: 'Note' } },
        required: ['note'],
      };
      render({ ...reviewRequest, schema });
      parkHumanOne({ note: 'Call back' });

      expect(fieldOf('Note')?.value).toBe('Call back');

      commit(fieldOf('Note')!, 'Refunded');
      await click(button('Approve'));

      expect(sentEdits()).toEqual({ note: 'Refunded' });
    });

    it('lets through a required field the model left null and the person left alone', async () => {
      const schema = {
        type: 'object',
        properties: { note: { type: ['string', 'null'], title: 'Note' } },
        required: ['note'],
      };
      render({ ...reviewRequest, schema });
      parkHumanOne({ note: null });
      await settle();

      expect(button('Approve').disabled).toBe(false);

      await click(button('Approve'));

      expect(sentEdits()).toEqual({});
    });

    it('lets through a required field the model left null, even after the person types and clears it', async () => {
      const schema = {
        type: 'object',
        properties: { note: { type: ['string', 'null'], title: 'Note' } },
        required: ['note'],
      };
      render({ ...reviewRequest, schema });
      parkHumanOne({ note: null });

      commit(fieldOf('Note')!, 'x');
      await settle();
      commit(fieldOf('Note')!, '');
      await settle();

      expect(button('Approve').disabled).toBe(false);

      await click(button('Approve'));

      expect(sentEdits()).toEqual({});
    });

    it('still lets the person decide when the request declares no fields', async () => {
      render({ ...reviewRequest, schema: { type: 'object', properties: {} } });
      parkHumanOne();

      expect(button('Reject…')).toBeDefined();

      await click(button('Approve'));

      expect(submit.mock.calls[0]?.[1]?.action).toBe('approve');
      expect(sentEdits()).toEqual({});
    });

    it('ends with the actions, the resume rightmost', () => {
      parkHumanOne();

      const buttons = [...form()!.querySelectorAll('button')].map((element) => element.textContent?.trim());

      expect(buttons).toEqual(['Reject…', 'Approve']);
    });
  });

  describe('the focus Decide asks for', () => {
    it('takes it when the form mounts after the request', () => {
      selection.nodeId = 'draft-1';
      render();
      parkHumanOne();
      expect(form()).toBeNull();

      act(() => requestDecisionFocus('human-1'));
      selection.nodeId = 'human-1';
      render();

      expect(document.activeElement).toBe(form());
      expect(useExecutionStore.getState().decisionFocusRequest).toBeUndefined();
    });

    it('takes it while the form already shows', () => {
      parkHumanOne();

      act(() => requestDecisionFocus('human-1'));

      expect(document.activeElement).toBe(form());
    });

    it("leaves it to another node's form", () => {
      parkHumanOne();

      act(() => requestDecisionFocus('human-2'));

      expect(document.activeElement).not.toBe(form());
      expect(useExecutionStore.getState().decisionFocusRequest).toBe('human-2');
    });
  });

  describe('what the person types', () => {
    it('keeps what the person types to itself: the node data never changes', async () => {
      parkHumanOne();

      commit(fieldOf('Refund amount')!, '120');
      await settle();

      expect(fieldOf('Refund amount')?.value).toBe('120');
      expect(nodeChanges).not.toHaveLength(0);
      for (const data of nodeChanges) {
        expect((data as { decisionRequest: unknown }).decisionRequest).toEqual(reviewRequest);
      }
    });

    // In the panel a re-render comes from the selection hook when the node's other properties change.
    it('keeps what the person typed when the panel renders the control again', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');

      render({ ...reviewRequest });

      expect(fieldOf('Refund amount')?.value).toBe('120');
      await click(button('Approve'));
      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('keeps what the person typed when the request arrives as a new but equal object', () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');

      render(structuredClone(reviewRequest));

      expect(fieldOf('Refund amount')?.value).toBe('120');
    });

    it('keeps the fields it opened with when the picks change under it, and sends what it shows', async () => {
      parkHumanOne();
      render(refundAmountReadOnly());

      expect(fieldOf('Refund amount')?.disabled).toBe(false);
      commit(fieldOf('Refund amount')!, '120');
      await click(button('Approve'));

      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('sends the edit to a field the picks hide under it, because it sends what it shows', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');
      render({ ...reviewRequest, schema: { type: 'object', properties: {} } });

      expect(fieldOf('Refund amount')?.value).toBe('120');
      await click(button('Approve'));
      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('opens again under the changed picks: a field turned read-only shows the proposal, the rest keep the draft', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');
      commit(fieldOf('Reply draft')!, 'Hello');

      selection.nodeId = 'draft-1';
      render();
      selection.nodeId = 'human-1';
      render(refundAmountReadOnly());

      expect(fieldOf('Refund amount')?.disabled).toBe(true);
      expect(fieldOf('Refund amount')?.value).toBe('80');
      expect(fieldOf('Reply draft')?.value).toBe('Hello');
      await click(button('Approve'));
      expect(sentEdits()).toEqual({ replyDraft: 'Hello' });
    });

    it('opens again under the changed picks: a field the draft was taken without starts from the proposal', async () => {
      const properties = Object.fromEntries(
        Object.entries(reviewRequest.schema.properties).filter(([key]) => key !== 'replyDraft'),
      );
      render({ ...reviewRequest, schema: { ...reviewRequest.schema, properties } });
      parkHumanOne();
      expect(labelled('Reply draft')).toBeUndefined();
      commit(fieldOf('Refund amount')!, '120');

      selection.nodeId = 'draft-1';
      render();
      selection.nodeId = 'human-1';
      render(reviewRequest);

      expect(fieldOf('Reply draft')?.value).toBe('Dear customer');
      await click(button('Approve'));
      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('opens again with a field the person cleared before leaving still empty, and sends it emptied', async () => {
      parkHumanOne();
      commit(fieldOf('Reply draft')!, '');

      selection.nodeId = 'draft-1';
      render();
      selection.nodeId = 'human-1';
      render();

      expect(fieldOf('Reply draft')?.value).toBe('');
      await click(button('Approve'));
      expect(sentEdits()).toEqual({ replyDraft: '' });
    });

    it('keeps what was typed while the panel shows another node, and measures the edits against the proposal', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');
      await click(button('Reject…'));
      commit(dialogText()!, 'Checked with the customer');
      await click(dialogButton('Cancel'));

      selection.nodeId = 'draft-1';
      render();
      expect(form()).toBeNull();

      selection.nodeId = 'human-1';
      render();
      expect(fieldOf('Refund amount')?.value).toBe('120');
      await click(button('Reject…'));
      expect(dialogText()?.value).toBe('Checked with the customer');
      await click(dialogButton('Cancel'));

      await click(button('Approve'));

      expect(sentEdits()).toEqual({ refundAmount: 120 });
    });

    it('sends no edit for a field it does not show when the stream reconnects, also after a visit elsewhere', async () => {
      parkHumanOne({ ...draftOutput, tags: ['vip'] });
      reconnect();

      selection.nodeId = 'draft-1';
      render();
      reconnect();
      selection.nodeId = 'human-1';
      render();
      await click(button('Approve'));

      expect(sentEdits()).toEqual({});
    });

    it('keeps a separate draft for each waiting node', () => {
      parkHumanOne();
      act(() => {
        applyEvent(event({ type: 'node_completed', nodeId: 'draft-2', payload: { output: { refundAmount: 15 } } }));
        applyEvent(event({ type: 'node_waiting', nodeId: 'human-2' }));
      });
      commit(fieldOf('Refund amount')!, '120');

      selection.nodeId = 'human-2';
      render();
      expect(fieldOf('Refund amount')?.value).toBe('15');
      commit(fieldOf('Refund amount')!, '20');

      selection.nodeId = 'human-1';
      render();
      expect(fieldOf('Refund amount')?.value).toBe('120');

      selection.nodeId = 'human-2';
      render();
      expect(fieldOf('Refund amount')?.value).toBe('20');
    });

    it('starts over on the second wait of the same node and answers that wait, not the first', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');

      act(() => {
        applyEvent(event({ type: 'node_completed', nodeId: 'human-1', payload: { output: { action: 'approve' } } }));
        applyEvent(
          event({
            type: 'node_completed',
            nodeId: 'draft-1',
            payload: { output: { ...draftOutput, refundAmount: 95 } },
          }),
        );
        applyEvent(event({ type: 'node_waiting', nodeId: 'human-1' }));
      });

      expect(fieldOf('Refund amount')?.value).toBe('95');

      await click(button('Approve'));

      expect(submit.mock.calls[0]?.[0]?.attempt).toBe(2);
      expect(sentEdits()).toEqual({});
    });

    it('starts a new run from the proposal, and the closing form of the old one leaves no draft in it', () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');

      act(() => setExecutionStarted('exec-2', 'http://backend/stream'));
      expect(form()).toBeNull();
      expect(useExecutionStore.getState().decisionDrafts).toEqual({});

      parkHumanOne();
      expect(fieldOf('Refund amount')?.value).toBe('80');
    });
  });

  describe('what blocks a decision', () => {
    it('refuses to send while the form fails its schema, even before the button greys out', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '');

      await click(button('Approve'));

      expect(submit).not.toHaveBeenCalled();
    });

    it('refuses to send a required text field emptied to blank text, even before the button greys out', async () => {
      render(replyDraftRequired());
      parkHumanOne();
      commit(fieldOf('Reply draft')!, '   ');

      await click(button('Approve'));

      expect(submit).not.toHaveBeenCalled();
    });

    it.each([
      ['an empty string', ''],
      ['whitespace', '   '],
    ])(
      'holds back Approve while a required text field is emptied to %s, and lets it through once filled again',
      async (_name, blank) => {
        render(replyDraftRequired());
        parkHumanOne();

        commit(fieldOf('Reply draft')!, blank);
        await settle();

        expect(button('Approve').disabled).toBe(true);

        commit(fieldOf('Reply draft')!, 'Refunded');
        await settle();
        await click(button('Approve'));

        expect(sentEdits()).toEqual({ replyDraft: 'Refunded' });
      },
    );

    it('still holds back a required text field the model left null after the person types and clears it', async () => {
      render(replyDraftRequired());
      parkHumanOne({ ...draftOutput, replyDraft: null });

      commit(fieldOf('Reply draft')!, 'x');
      await settle();
      commit(fieldOf('Reply draft')!, '');
      await settle();

      expect(button('Approve').disabled).toBe(true);
    });

    it('opens the reject for a required reason, and confirms it only once the reason is given', async () => {
      parkHumanOne();
      render({
        ...reviewRequest,
        actions: [reviewRequest.actions[0], { ...reviewRequest.actions[1], reasonRequired: true }],
      });

      expect(button('Reject…').disabled).toBe(false);
      await click(button('Reject…'));
      expect(dialogButton('Confirm Rejection').disabled).toBe(true);

      commit(dialogText()!, '   ');
      expect(dialogButton('Confirm Rejection').disabled).toBe(true);

      commit(dialogText()!, 'Outside the policy');

      expect(dialogButton('Confirm Rejection').disabled).toBe(false);
      await click(dialogButton('Confirm Rejection'));
      expect(submit).toHaveBeenCalledTimes(1);
    });

    it('marks and blocks while the form fails its schema, a required field emptied', async () => {
      parkHumanOne();

      commit(fieldOf('Refund amount')!, '');
      await settle();

      expect(hasError('Refund amount')).toBe(true);
      expect(button('Approve').disabled).toBe(true);
      expect(button('Reject…').disabled).toBe(false);
    });

    it('keeps blocking a required field emptied before the picks hide it under the form', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '');
      render({ ...reviewRequest, schema: { type: 'object', properties: {} } });
      await settle();

      expect(button('Approve').disabled).toBe(true);
    });

    it('blocks the approve from the start when the proposal leaves a required field out', async () => {
      parkHumanOne({ orderDate: '2026-09-01' });
      await settle();

      expect(button('Approve').disabled).toBe(true);

      commit(fieldOf('Refund amount')!, '49');
      await settle();

      expect(button('Approve').disabled).toBe(false);
    });

    it('does not block on a read-only field the proposal filled wrongly, which the person cannot correct', async () => {
      parkHumanOne({ ...draftOutput, orderDate: null });
      await settle();

      expect(button('Approve').disabled).toBe(false);

      await click(button('Approve'));

      expect(sentEdits()).toEqual({});
    });

    it.each([
      ['a field the form does not show', 'tags'],
      ['a read-only field', 'orderDate'],
    ])('does not block when the proposal leaves out %s that the schema requires', async (_name, required) => {
      const schema = { ...reviewRequest.schema, required: ['refundAmount', required] };
      render({ ...reviewRequest, schema });
      parkHumanOne(Object.fromEntries(Object.entries(draftOutput).filter(([key]) => key !== required)));
      await settle();

      expect(button('Approve').disabled).toBe(false);

      await click(button('Approve'));

      expect(sentEdits()).toEqual({});
    });
  });

  describe('sending a decision', () => {
    it('sends the decision for the wait the node is on, with no edits when nothing changed', async () => {
      parkHumanOne();

      await click(button('Approve'));

      expect(submit).toHaveBeenCalledWith(humanOneWait, { action: 'approve', edits: {} });
    });

    it('sends what was typed even when Approve is clicked before the form reports the change', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '130');

      await click(button('Approve'));

      expect(sentEdits()).toEqual({ refundAmount: 130 });
    });

    it('sends only the editable fields the person changed', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120.5');
      commit(fieldOf('Reply draft')!, 'Dear customer, refunded.');

      await click(button('Approve'));

      expect(sentEdits()).toEqual({ refundAmount: 120.5, replyDraft: 'Dear customer, refunded.' });
    });

    it('sends a switched boolean field', async () => {
      parkHumanOne();

      // The switch forwards a click to a hidden checkbox; jsdom does not run that forwarding, so the test clicks it.
      await click(labelled('Expedite')!.querySelector('input[type="checkbox"]')!);
      await click(button('Approve'));

      expect(sentEdits()).toEqual({ expedite: true });
    });

    it('asks for the reason in a dialog instead of the panel, and sends nothing on Cancel', async () => {
      parkHumanOne();
      expect(fieldOf('Rejection reason')).toBeUndefined();
      expect(dialog()).toBeNull();

      await click(button('Reject…'));
      expect(labelled('Rejection reason')).toBeUndefined();
      expect(dialog()?.textContent).toContain('Rejection reason');
      commit(dialogText()!, 'Not sure yet');
      await click(dialogButton('Cancel'));

      expect(dialog()).toBeNull();
      expect(submit).not.toHaveBeenCalled();
    });

    it('sends a reject with its reason and without edits, and closes the dialog', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');
      await click(button('Reject…'));
      commit(dialogText()!, 'Outside the policy');

      await click(dialogButton('Confirm Rejection'));

      expect(submit).toHaveBeenCalledWith(humanOneWait, { action: 'reject', reason: 'Outside the policy' });
      expect(dialog()).toBeNull();
    });

    it('sends one reject when Confirm Rejection is pressed twice as the dialog closes', async () => {
      parkHumanOne();
      await click(button('Reject…'));
      const confirm = dialogButton('Confirm Rejection');

      await act(async () => {
        confirm.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        confirm.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(submit).toHaveBeenCalledTimes(1);
    });

    it('shows Confirm Rejection disabled while a decision for the wait is on its way', async () => {
      parkHumanOne();
      await click(button('Reject…'));
      expect(dialogButton('Confirm Rejection').disabled).toBe(false);

      act(() => saveDecisionSend(humanOneWait, { status: 'sending' }));

      expect(dialogButton('Confirm Rejection').disabled).toBe(true);
    });

    it('locks the fields while the decision is on its way, so nothing typed then is lost', async () => {
      parkHumanOne();
      submit.mockReturnValue(new Promise(() => {}));

      await click(button('Approve'));

      expect(fieldOf('Refund amount')?.disabled).toBe(true);
      expect(fieldOf('Reply draft')?.disabled).toBe(true);
      expect(button('Reject…').disabled).toBe(true);
    });

    it('keeps a decision on its way when the person leaves and comes back, so a second one cannot be sent', async () => {
      parkHumanOne();
      submit.mockReturnValue(new Promise(() => {}));
      await click(button('Approve'));

      selection.nodeId = 'draft-1';
      render();
      selection.nodeId = 'human-1';
      render();

      expect(button('Approve').disabled).toBe(true);
      expect(button('Reject…').disabled).toBe(true);
      expect(submit).toHaveBeenCalledTimes(1);
    });

    it('shows a refusal that arrived while the person was on another node', async () => {
      parkHumanOne();
      let answer!: (result: SubmitDecisionResult) => void;
      submit.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await click(button('Approve'));

      selection.nodeId = 'draft-1';
      render();
      await act(async () =>
        answer({ ok: false, status: 409, code: 'decision_already_made', message: 'Someone decided' }),
      );
      selection.nodeId = 'human-1';
      render();

      expect(container.querySelector('[role="alert"]')?.textContent).toBe('Someone decided.');
      expect(button('Approve').disabled).toBe(false);
    });

    it('shows what the backend refused and keeps the values', async () => {
      parkHumanOne();
      commit(fieldOf('Refund amount')!, '120');
      submit.mockResolvedValue({
        ok: false,
        status: 409,
        code: 'decision_attempt_mismatch',
        message: 'The decision names a wait that is not the current one',
        currentAttempt: 2,
      });

      await click(button('Approve'));

      expect(container.querySelector('[role="alert"]')?.textContent).toContain('not the current one');
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('now 2');
      expect(fieldOf('Refund amount')?.value).toBe('120');
      expect(fieldOf('Refund amount')?.disabled).toBe(false);
      expect(button('Approve').disabled).toBe(false);
    });

    it('keeps the buttons down once a decision was accepted, and says so should the run be slow to show it', async () => {
      parkHumanOne();

      await click(button('Approve'));

      expect(button('Approve').disabled).toBe(true);
      expect(container.querySelector('[role="alert"]')).toBeNull();
      // Its style keeps the line hidden for its first second, so a healthy stack never shows it.
      expect(container.querySelector('[role="status"]')?.textContent).toBe(
        'Sent. Waiting for the run to record the decision.',
      );
    });
  });

  describe('several resume actions', () => {
    it('sits between the reject and the first resume action, which stays rightmost', () => {
      parkHumanOne();
      render(withEscalate());

      const buttons = [...form()!.querySelectorAll('button')].map((element) => element.textContent?.trim());

      expect(buttons).toEqual(['Reject…', 'Escalate…', 'Approve']);
    });

    it('mirrors the request: the last-listed resume action sits next to the reject, the first stays rightmost', () => {
      parkHumanOne();
      render(withEscalateAndHold());

      const buttons = [...form()!.querySelectorAll('button')].map((element) => element.textContent?.trim());

      expect(buttons).toEqual(['Reject…', 'Hold', 'Escalate…', 'Approve']);
    });

    it('sends a resume action without the flag in one click, with no dialog', async () => {
      parkHumanOne();
      render(withEscalateAndHold());

      await click(button('Hold'));

      expect(dialog()).toBeNull();
      expect(submit).toHaveBeenCalledWith(humanOneWait, { action: 'hold', edits: {} });
    });

    it('opens a dialog from the primary button when the first resume action carries the flag', async () => {
      parkHumanOne();
      render(withFlaggedApprove());

      await click(button('Approve…'));

      expect(dialog()).not.toBeNull();
      expect(submit).not.toHaveBeenCalled();
    });

    it('asks for a reason in a dialog first, and sends nothing on Cancel', async () => {
      parkHumanOne();
      render(withEscalate());

      await click(button('Escalate…'));
      expect(dialog()?.textContent).toContain('Reason');
      commit(dialogText()!, 'Not sure yet');
      await click(dialogButton('Cancel'));

      expect(dialog()).toBeNull();
      expect(submit).not.toHaveBeenCalled();
    });

    it('confirms only once the reason is given', async () => {
      parkHumanOne();
      render(withEscalate());
      await click(button('Escalate…'));

      expect(dialogButton('Confirm Escalate').disabled).toBe(true);
      commit(dialogText()!, '   ');
      expect(dialogButton('Confirm Escalate').disabled).toBe(true);
      commit(dialogText()!, 'Needs a senior look');

      expect(dialogButton('Confirm Escalate').disabled).toBe(false);
    });

    it('sends its own name with the edits and the reason, and closes the dialog', async () => {
      parkHumanOne();
      render(withEscalate());
      commit(fieldOf('Refund amount')!, '120');
      await click(button('Escalate…'));
      commit(dialogText()!, 'Needs a senior look');

      await click(dialogButton('Confirm Escalate'));

      expect(submit).toHaveBeenCalledWith(humanOneWait, {
        action: 'escalate',
        edits: { refundAmount: 120 },
        reason: 'Needs a senior look',
      });
      expect(dialog()).toBeNull();
    });

    it('is held back with the first one while a required field is emptied, the reject never', async () => {
      parkHumanOne();
      render(withEscalate());

      commit(fieldOf('Refund amount')!, '');
      await settle();

      expect(button('Approve').disabled).toBe(true);
      expect(button('Escalate…').disabled).toBe(true);
      expect(button('Reject…').disabled).toBe(false);
    });

    it('keeps the reason while the panel shows another node', async () => {
      parkHumanOne();
      render(withEscalate());
      await click(button('Escalate…'));
      commit(dialogText()!, 'Needs a senior look');
      await click(dialogButton('Cancel'));

      selection.nodeId = 'draft-1';
      render(withEscalate());
      selection.nodeId = 'human-1';
      render(withEscalate());
      await click(button('Escalate…'));

      expect(dialogText()?.value).toBe('Needs a senior look');
    });

    it('keeps a separate reason for each action', async () => {
      parkHumanOne();
      render(withFlaggedHold());
      await click(button('Escalate…'));
      commit(dialogText()!, 'Needs a senior look');
      await click(dialogButton('Cancel'));

      await click(button('Hold…'));
      expect(dialogText()?.value).toBe('');
      await click(dialogButton('Cancel'));
      await click(button('Reject…'));
      expect(dialogText()?.value).toBe('');
      await click(dialogButton('Cancel'));
      await click(button('Escalate…'));

      expect(dialogText()?.value).toBe('Needs a senior look');
    });

    it.each(['constructor', '__proto__'])(
      'opens empty for an action named after an Object.prototype member: %s',
      async (name) => {
        const [approve, reject] = reviewRequest.actions;
        const named = { name, label: name, effect: 'resume', port: 'source:inner:escalated', reasonRequired: true };
        parkHumanOne();
        render({ ...reviewRequest, actions: [approve, named, reject] });

        await click(button(`${name}…`));
        expect(dialogText()?.value).toBe('');
        expect(dialogButton(`Confirm ${name}`).disabled).toBe(true);
        commit(dialogText()!, 'Odd name');
        await click(dialogButton(`Confirm ${name}`));

        expect(submit).toHaveBeenCalledWith(humanOneWait, { action: name, edits: {}, reason: 'Odd name' });
      },
    );

    it('shows the reason it was sent with once the run moves on', () => {
      parkHumanOne();
      render(withEscalate());
      decideHumanOne({
        action: 'escalate',
        effect: 'resume',
        edits: {},
        reason: 'Needs a senior look',
        resolvedBy: 'human',
      });

      expect(valueOf('Reason')).toBe('Needs a senior look');
    });
  });

  describe('after the decision', () => {
    it('shows the approved values read-only once the run moves on', () => {
      parkHumanOne();
      decideHumanOne({
        action: 'approve',
        effect: 'resume-with-edits',
        edits: { refundAmount: 120 },
        resolvedBy: 'human',
      });

      expect(form()).toBeNull();
      expect(record()).not.toBeNull();
      expect(fieldOf('Refund amount')?.value).toBe('120');
      expect(fieldOf('Refund amount')?.disabled).toBe(true);
      expect(fieldOf('Reply draft')?.value).toBe('Dear customer');
      expect(fieldOf('Reply draft')?.disabled).toBe(true);
      expect(labelled('Decision')).toBeUndefined();
      expect(button('Approve')).toBeUndefined();
      expect(button('Reject…')).toBeUndefined();
    });

    it('shows a rejection with its reason and the proposal it turned down', () => {
      parkHumanOne();
      decideHumanOne({
        action: 'reject',
        effect: 'reject',
        edits: {},
        reason: 'Outside the policy',
        resolvedBy: 'human',
      });

      expect(fieldOf('Refund amount')?.value).toBe('80');
      expect(valueOf('Reason')).toBe('Outside the policy');
    });

    it('does not check a settled decision again: a required field the proposal left out is not an error there', async () => {
      parkHumanOne({ orderDate: '2026-09-01' });
      decideHumanOne({ action: 'reject', effect: 'reject', edits: {}, reason: 'No amount', resolvedBy: 'human' });
      await settle();

      expect(fieldOf('Refund amount')?.value).toBe('');
      expect(hasError('Refund amount')).toBe(false);
    });

    it('keeps showing the decision after the run has ended', () => {
      parkHumanOne();
      decideHumanOne({ action: 'approve', effect: 'resume', edits: {}, resolvedBy: 'human' });
      act(() => applyEvent(event({ type: 'execution_completed', payload: undefined })));

      expect(record()).not.toBeNull();
      expect(fieldOf('Refund amount')?.value).toBe('80');
    });

    it('shows the settled values under the current picks, also when they change after the decision', () => {
      parkHumanOne();
      decideHumanOne({ action: 'approve', effect: 'resume', edits: {}, resolvedBy: 'human' });

      const properties = Object.fromEntries(
        Object.entries(reviewRequest.schema.properties).filter(([key]) => key !== 'replyDraft'),
      );
      render({ ...reviewRequest, schema: { ...reviewRequest.schema, properties } });

      expect(labelled('Reply draft')).toBeUndefined();
      expect(fieldOf('Refund amount')?.value).toBe('80');
    });

    it('says the deadline passed when the timer closes the wait', () => {
      parkHumanOne();
      decideHumanOne({ expired: true, resolvedBy: 'timer' });

      expect(form()).toBeNull();
      expect(container.querySelector('[data-decision-expired]')?.textContent).toBe(
        'The deadline passed before anyone decided.',
      );
      expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    it('says so when the reject the deadline applies closes the wait', () => {
      parkHumanOne();
      decideHumanOne({ action: 'reject', effect: 'reject', edits: {}, resolvedBy: 'timer' });

      expect(record()).toBeNull();
      expect(container.querySelector('[data-decision-expired]')?.textContent).toBe(
        'The deadline passed before anyone decided.',
      );
    });

    it('shows a decision the deadline beat, with what the backend answered', async () => {
      parkHumanOne();
      let answer!: (result: SubmitDecisionResult) => void;
      submit.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await click(button('Approve'));

      decideHumanOne({ expired: true, resolvedBy: 'timer' });
      await act(async () =>
        answer({ ok: false, status: 409, code: 'decision_already_made', message: 'A decision was already made' }),
      );

      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        'Your decision was not recorded: A decision was already made.',
      );
    });

    it('shows nothing when the run is cancelled while parked, because nothing was decided', () => {
      parkHumanOne();
      act(() => applyEvent(event({ type: 'execution_cancelled', payload: {} })));

      expect(form()).toBeNull();
      expect(record()).toBeNull();
    });
  });
});
