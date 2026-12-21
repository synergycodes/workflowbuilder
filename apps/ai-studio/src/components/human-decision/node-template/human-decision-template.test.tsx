import { useStore } from '@workflowbuilder/sdk';
import { type Node, ReactFlowProvider, type ReactFlowState, useStoreApi } from '@xyflow/react';
import { type ReactNode, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultDecisionRequest } from '../../../nodes/human-decision/default-properties-data';
import { applyEvent, applySnapshot, resetExecution, useExecutionStore } from '../../../stores/use-execution-store';
import { nodeEvent, snapshotFrame } from '../../../test/execution-history';
import { EXPIRED_PORT, withDeadlineAfter } from '../../../utils/human-decision/deadline';
import { HumanDecisionNodeTemplate } from './human-decision-template';

// The slots are observed through marker elements; the real ones render their children unchanged.
vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  const slots = Object.fromEntries(
    [
      ['OptionalNodeContent', 'content'],
      ['OptionalNodeHeaderEnd', 'header-end'],
      ['OptionalNodeFooter', 'footer'],
    ].map(([component, name]) => [
      component,
      ({ nodeId, children }: { nodeId: string; children?: ReactNode }) => (
        <div data-slot={name} data-node-id={nodeId}>
          {children}
        </div>
      ),
    ]),
  );
  const NodeOverlaySlots = (props: { nodeId: string; isValid?: boolean }) => (
    <div data-slot="overlay-slots" data-node-id={props.nodeId}>
      <actual.NodeOverlaySlots {...props} />
    </div>
  );
  return { ...actual, ...slots, NodeOverlaySlots, Icon: () => null };
});

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const data = {
  type: 'ai-studio/human-decision',
  icon: 'UserCheck' as const,
  properties: { label: 'Human decision', description: '', decisionRequest: defaultDecisionRequest },
};

const parkOnHuman1 = () => act(() => applySnapshot(snapshotFrame('waiting')));

function handles(container: HTMLElement, type: 'source' | 'target') {
  return [...container.querySelectorAll<HTMLElement>(`.react-flow__handle.${type}`)];
}

describe('HumanDecisionNodeTemplate', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    resetExecution();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(element: ReactNode) {
    act(() => root.render(<ReactFlowProvider>{element}</ReactFlowProvider>));
  }

  it('mounts one source handle per action, with the action port as the handle id', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual([
      'source:inner:approved',
      'source:inner:rejected',
    ]);
    expect(container.textContent).toContain('Approve');
    expect(container.textContent).toContain('Reject');
  });

  it('derives the handles from the request: labels, ports and count come from its actions', () => {
    const request = {
      version: 1,
      actions: [
        { name: 'ship', label: 'Ship it', effect: 'resume', port: 'source:inner:shipped' },
        { name: 'escalate', label: 'Escalate', effect: 'resume', port: 'source:inner:escalated' },
        { name: 'send-back', label: 'Send back', effect: 'reject', port: 'source:inner:sent-back' },
        { name: 'ask-again', label: 'Ask again', effect: 'rerun-source', maxIterations: 3 },
      ],
      schema: { type: 'object', properties: {} },
    };

    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={{ ...data, properties: { ...data.properties, decisionRequest: request } }}
      />,
    );

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual([
      'source:inner:shipped',
      'source:inner:escalated',
      'source:inner:sent-back',
    ]);
    for (const label of ['Ship it', 'Escalate', 'Send back']) {
      expect(container.textContent).toContain(label);
    }
    expect(container.textContent).not.toContain('Ask again');
    expect(container.textContent).not.toContain('Approve');
  });

  it('draws the Expired handle after the action handles while the node has a deadline, and drops it once cleared', () => {
    const withDeadline = withDeadlineAfter(defaultDecisionRequest, '3d');
    const renderWith = (decisionRequest: unknown) =>
      render(
        <HumanDecisionNodeTemplate
          id="human-1"
          icon="UserCheck"
          label="Human decision"
          description=""
          data={{ ...data, properties: { ...data.properties, decisionRequest } }}
        />,
      );

    renderWith(withDeadline);

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual([
      'source:inner:approved',
      'source:inner:rejected',
      EXPIRED_PORT,
    ]);
    expect(container.textContent).toContain('Expired');

    renderWith(withDeadlineAfter(withDeadline, ''));

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual([
      'source:inner:approved',
      'source:inner:rejected',
    ]);
    expect(container.textContent).not.toContain('Expired');
  });

  it('shows the period after the Expired label, the whole of it on hover when it is cut short', () => {
    const after = '{{trigger.settings.waitDays}}d';
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={{
          ...data,
          properties: { ...data.properties, decisionRequest: withDeadlineAfter(defaultDecisionRequest, after) },
        }}
      />,
    );

    const expiredRow = handles(container, 'source').at(-1)!.parentElement!;
    const texts = [...expiredRow.querySelectorAll('span')].map((span) => span.textContent);

    expect(texts).toEqual(['Expired', after]);
    expect(expiredRow.querySelector(`[title="${after}"]`)).not.toBeNull();
  });

  it('draws no second handle for a deadline that routes on an action port, which publish refuses', () => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={{
          ...data,
          properties: {
            ...data.properties,
            decisionRequest: {
              ...defaultDecisionRequest,
              deadline: { after: '3d', policy: 'route', port: 'source:inner:approved' },
            },
          },
        }}
      />,
    );

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual([
      'source:inner:approved',
      'source:inner:rejected',
    ]);
  });

  it('draws no Expired handle for a deadline that rejects instead of routing', () => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={{
          ...data,
          properties: {
            ...data.properties,
            decisionRequest: { ...defaultDecisionRequest, deadline: { after: '3d', policy: 'reject' } },
          },
        }}
      />,
    );

    expect(handles(container, 'source')).toHaveLength(2);
  });

  it.each([
    ['no request', undefined],
    ['actions that are not a list', { version: 1, actions: 'nope' }],
    ['a request that is not an object', 'nope'],
  ])('renders the header and only the target handle with %s', (_case, decisionRequest) => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        isValid={false}
        data={{ ...data, properties: { ...data.properties, decisionRequest } }}
      />,
    );

    expect(container.textContent).toContain('Human decision');
    expect(handles(container, 'source')).toHaveLength(0);
    expect(handles(container, 'target').map((handle) => handle.dataset['handleid'])).toEqual(['target']);
  });

  it('skips actions without a port and shows the port when an action has no label', () => {
    const request = {
      version: 1,
      actions: [{ name: 'go', port: 'source:inner:go' }, { name: 'stay', label: 'No port here' }, null, 'garbage'],
    };

    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={{ ...data, properties: { ...data.properties, decisionRequest: request } }}
      />,
    );

    expect(handles(container, 'source').map((handle) => handle.dataset['handleid'])).toEqual(['source:inner:go']);
    expect(container.textContent).toContain('source:inner:go');
    expect(container.textContent).not.toContain('No port here');
  });

  it('mounts one target handle', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );

    expect(handles(container, 'target').map((handle) => handle.dataset['handleid'])).toEqual(['target']);
  });

  it("tints its icon with the node type's accent", () => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        accent="violet"
        label="Human decision"
        description=""
        data={data}
      />,
    );

    expect(container.querySelector('[style*="--wb-public-node-icon-color-violet"]')).not.toBeNull();
  });

  it('renders the actions inside the OptionalNodeContent slot', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );

    const slot = container.querySelector('[data-slot="content"][data-node-id="human-1"]');
    expect(slot).not.toBeNull();
    expect(slot?.querySelectorAll('.react-flow__handle.source')).toHaveLength(2);
  });

  it('puts the overlay slots in the node overlay with the validation status, the header-end slot last', () => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        isValid={false}
        data={data}
      />,
    );

    const overlaySlots = container.querySelector('[data-slot="overlay-slots"][data-node-id="human-1"]');
    expect(overlaySlots?.parentElement?.className).toMatch(/overlay/);
    expect(overlaySlots?.querySelector('[class*="status-container--critical"]')).toBeInstanceOf(HTMLElement);
    expect(container.querySelector('[data-slot="content"] [class*="status-container"]')).toBeNull();
    const headerEnd = container.querySelector('[data-slot="header-end"][data-node-id="human-1"]');
    expect(headerEnd?.parentElement?.lastElementChild).toBe(headerEnd);
  });

  it('follows the layout direction: handles hang below and above in a top-down diagram', () => {
    render(
      <HumanDecisionNodeTemplate
        id="human-1"
        icon="UserCheck"
        label="Human decision"
        description=""
        data={data}
        layoutDirection="DOWN"
      />,
    );

    expect(handles(container, 'source').map((handle) => handle.dataset['handlepos'])).toEqual(['bottom', 'bottom']);
    expect(handles(container, 'target').map((handle) => handle.dataset['handlepos'])).toEqual(['top']);
  });

  it('shows only the header in the palette preview: no handles, no slots', () => {
    render(
      <HumanDecisionNodeTemplate id="" icon="UserCheck" label="Human decision" description="" showHandles={false} />,
    );

    expect(container.querySelectorAll('.react-flow__handle')).toHaveLength(0);
    expect(container.querySelector('[data-slot]')).toBeNull();
    expect(container.textContent).toContain('Human decision');
  });

  it('greys out in the palette while it cannot be added, the same as the built-in nodes', () => {
    render(
      <HumanDecisionNodeTemplate
        id=""
        icon="UserCheck"
        label="Human decision"
        description=""
        showHandles={false}
        disabled
      />,
    );

    // The panel shell, the icon and the label each carry the disabled state.
    expect(container.querySelectorAll('[class*="disabled"]')).toHaveLength(3);
  });

  const decideButton = () =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Decide');

  it('shows the wait and Decide only while the run waits on this node', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    expect(container.textContent).not.toContain('Decision needed');
    expect(decideButton()).toBeUndefined();

    parkOnHuman1();
    expect(container.textContent).toContain('Decision needed');
    expect(decideButton()?.closest('[data-slot="footer"][data-node-id="human-1"]')).not.toBeNull();

    act(() => applyEvent(nodeEvent('node_completed', 'human-1')));
    expect(container.textContent).not.toContain('Decision needed');
    expect(decideButton()).toBeUndefined();
  });

  it('clears the wait and Decide on Reset', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    parkOnHuman1();
    expect(decideButton()).toBeDefined();

    act(() => resetExecution());

    expect(container.textContent).not.toContain('Decision needed');
    expect(decideButton()).toBeUndefined();
  });

  it('keeps each action port in its content row while the wait shows in the footer', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    parkOnHuman1();

    const footer = container.querySelector('[data-slot="footer"]');
    expect(footer?.contains(decideButton()!)).toBe(true);
    const sources = handles(container, 'source');
    expect(sources.map((handle) => handle.parentElement?.textContent)).toEqual(['Approve', 'Reject']);
    for (const handle of sources) {
      expect(handle.closest('[data-slot="content"]')).not.toBeNull();
      expect(footer?.contains(handle)).toBe(false);
    }
  });

  it('keeps the wait off while the run is cancelling, since the backend refuses a decision then', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );

    act(() => applySnapshot(snapshotFrame('cancelling')));

    expect(container.textContent).not.toContain('Decision needed');
  });

  it('names Decide after its node, and a press on it does not drag the node', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    parkOnHuman1();

    expect(decideButton()?.getAttribute('aria-label')).toBe('Decide: Human decision');
    expect(decideButton()?.classList.contains('nodrag')).toBe(true);
  });

  it('asks for no focus when the canvas has no such node to select', () => {
    render(
      <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    parkOnHuman1();

    act(() => decideButton()?.click());

    expect(useExecutionStore.getState().decisionFocusRequest).toBeUndefined();
  });

  it('keeps the wait off a decision node the run is not parked on', () => {
    render(
      <HumanDecisionNodeTemplate id="human-2" icon="UserCheck" label="Human decision" description="" data={data} />,
    );
    parkOnHuman1();

    expect(decideButton()).toBeUndefined();
  });

  it('on Decide selects the node through React Flow, replacing the selection, opens the properties panel and asks its form for the focus', () => {
    const nodes: Node[] = [
      { id: 'human-1', position: { x: 0, y: 0 }, data: {} },
      { id: 'other', position: { x: 300, y: 0 }, data: {}, selected: true },
    ];
    let store: { getState: () => ReactFlowState } | undefined;
    function StoreProbe() {
      store = useStoreApi();
      return null;
    }
    act(() =>
      root.render(
        <ReactFlowProvider defaultNodes={nodes}>
          <StoreProbe />
          <HumanDecisionNodeTemplate id="human-1" icon="UserCheck" label="Human decision" description="" data={data} />
        </ReactFlowProvider>,
      ),
    );
    parkOnHuman1();
    useStore.getState().setPropertiesPanelOpen(false);

    act(() => decideButton()?.click());

    expect(
      store
        ?.getState()
        .nodes.filter((node) => node.selected)
        .map((node) => node.id),
    ).toEqual(['human-1']);
    expect(useStore.getState().isPropertiesPanelOpen).toBe(true);
    expect(useExecutionStore.getState().decisionFocusRequest).toBe('human-1');
  });
});
