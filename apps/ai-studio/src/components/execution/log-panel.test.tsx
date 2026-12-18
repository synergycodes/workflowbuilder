import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ExecutionEvent } from '@workflow-builder/types/workflow-execution/execution-events';

import { executionEvent as event } from '../../stores/execution-event.fixture';
import { applyConnectionLost, applyEvent, resetExecution, setExecutionStarted } from '../../stores/use-execution-store';
import { ExecutionLogPanel } from './log-panel';

const sdk = vi.hoisted(() => ({
  selectedNodeId: null as string | null,
  nodes: [] as { id: string; data: { type?: string; properties: { label?: string } } }[],
  edges: [] as { source: string; target: string }[],
}));

vi.mock('@workflowbuilder/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workflowbuilder/sdk')>();
  return {
    ...actual,
    useSingleSelectedElement: () => (sdk.selectedNodeId ? { node: { id: sdk.selectedNodeId } } : null),
    useStore: (selector: (state: Pick<typeof sdk, 'nodes' | 'edges'>) => unknown) =>
      selector({ nodes: sdk.nodes, edges: sdk.edges }),
  };
});

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const observers = new Map<Element, () => void>();

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dated = (iso: string) =>
  new Date(iso).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const snackbarOffset = () =>
  document.head
    .querySelector('style[data-ai-studio-snackbar-offset]')
    ?.textContent?.match(/\.workflow-builder-root \{ --wb-public-snackbar-offset-bottom: (\S+); \}/)?.[1] ?? '';

class ReportingResizeObserver {
  private readonly targets = new Set<Element>();
  constructor(private readonly callback: () => void) {}
  observe(target: Element) {
    this.targets.add(target);
    observers.set(target, this.callback);
  }
  disconnect() {
    for (const target of this.targets) observers.delete(target);
    this.targets.clear();
  }
}

function reportResize(target: Element | null) {
  const callback = target && observers.get(target);
  if (!callback) throw new Error('No ResizeObserver watches this element');
  callback();
}

function sized(element: Element, height: number, rect: Partial<DOMRect>) {
  Object.defineProperty(element, 'offsetHeight', { configurable: true, value: height });
  element.getBoundingClientRect = () => rect as DOMRect;
}

function dockEdge(container: Element, side: 'left' | 'right') {
  return container.querySelector('section')?.style.getPropertyValue(`--log-dock-${side}`);
}

describe('ExecutionLogPanel', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    sdk.selectedNodeId = null;
    sdk.nodes = [
      { id: 'classify-1', data: { properties: { label: 'Classify ticket' } } },
      { id: 'region-1', data: { properties: { label: 'Shipping region' } } },
      { id: 'card-1', data: { properties: { label: 'Charge card' } } },
      { id: 'stock-1', data: { properties: { label: 'Reserve stock' } } },
      { id: 'wait-1', data: { type: 'ai-studio/delay', properties: { label: 'Wait two days' } } },
    ];
    sdk.edges = [
      { source: 'classify-1', target: 'card-1' },
      { source: 'classify-1', target: 'stock-1' },
    ];
    resetExecution();
    setExecutionStarted('exec-1', '/stream');
    vi.stubGlobal('ResizeObserver', ReportingResizeObserver);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    observers.clear();
    vi.unstubAllGlobals();
  });

  function renderAfter(...events: ExecutionEvent[]) {
    act(() => {
      for (const entry of events) applyEvent(entry);
      root.render(<ExecutionLogPanel />);
    });
  }

  const nodeRow = (nodeId: string) => container.querySelector(`[data-node-id="${nodeId}"]`);
  const header = () => container.querySelector('[class*="header"]')?.textContent;

  it('names the outcome, who settled it and where, on the execution completed row', () => {
    renderAfter(
      event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
      event({
        type: 'execution_completed',
        payload: { outcome: { value: 'rejected', resolvedBy: 'human', nodeId: 'human-1' } },
      }),
    );

    expect(container.textContent).toContain('rejected · resolved by human · human-1');
  });

  it('gives a completed row without an outcome no detail line', () => {
    renderAfter(
      event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
      event({ type: 'execution_completed' }),
    );

    expect(container.textContent).toContain('Execution completed');
    expect(container.textContent).not.toContain('resolved by');
  });

  it('names a node row by the label from the diagram, not by its id', () => {
    renderAfter(event({ type: 'node_started', nodeId: 'classify-1' }));

    expect(nodeRow('classify-1')?.textContent).toContain('Classify ticket');
    expect(nodeRow('classify-1')?.textContent).not.toContain('classify-1');
  });

  it('falls back to the node id when the diagram no longer has the node', () => {
    renderAfter(event({ type: 'node_started', nodeId: 'gone-1' }));

    expect(nodeRow('gone-1')?.textContent).toContain('gone-1');
  });

  it('shows the run status in the header chip', () => {
    renderAfter(
      event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
      event({ type: 'execution_failed', payload: { error: { message: 'boom' } } }),
    );

    expect(container.querySelector('[class*="header"]')?.textContent).toContain('Failed');
  });

  it('marks a failed node row as an error', () => {
    renderAfter(event({ type: 'node_failed', nodeId: 'classify-1', payload: { error: { message: 'boom' } } }));

    expect(nodeRow('classify-1')?.className).toMatch(/row--failed/);
  });

  it('highlights the rows of the node selected on the canvas', () => {
    sdk.selectedNodeId = 'classify-1';
    renderAfter(event({ type: 'node_started', nodeId: 'classify-1' }));

    expect(nodeRow('classify-1')?.className).toMatch(/row--highlighted/);
  });

  it('names the parallel branches a node started, from the diagram', () => {
    renderAfter(event({ type: 'branch_spawned', nodeId: 'classify-1', payload: { childPathIds: ['p1', 'p2'] } }));

    expect(nodeRow('classify-1')?.textContent).toContain('Started 2 parallel branches → Charge card · Reserve stock');
  });

  it('says how many inputs a join received', () => {
    renderAfter(event({ type: 'branches_joined', nodeId: 'stock-1', payload: { mergedPathIds: ['p1', 'p2'] } }));

    expect(nodeRow('stock-1')?.textContent).toContain('Branches joined — 2 inputs arrived · continuing');
  });

  it('tells a skipped row why the node did not run', () => {
    renderAfter(event({ type: 'node_skipped', nodeId: 'card-1', payload: { reason: 'branch_not_taken' } }));

    expect(nodeRow('card-1')?.textContent).toContain('Skipped — branch not taken');
  });

  describe('due times', () => {
    // The fixture's events happen at 2026-09-15T12:00:00Z; same-day due times stay within 30 minutes of it,
    // so no time zone puts them on another day.
    it('shows the due time of a waiting step that has one, as the log writes its times', () => {
      renderAfter(event({ type: 'node_waiting', nodeId: 'card-1', payload: { dueAt: '2026-09-15T12:30:00.000Z' } }));

      expect(nodeRow('card-1')?.textContent).toContain(
        `Waiting for decision — due ${clock('2026-09-15T12:30:00.000Z')}`,
      );
    });

    it('adds the date to a due time on another day', () => {
      renderAfter(event({ type: 'node_waiting', nodeId: 'card-1', payload: { dueAt: '2026-09-18T12:00:00.000Z' } }));

      expect(nodeRow('card-1')?.textContent).toContain(
        `Waiting for decision — due ${dated('2026-09-18T12:00:00.000Z')}`,
      );
    });

    it('adds the year to a due time in another year', () => {
      renderAfter(event({ type: 'node_waiting', nodeId: 'card-1', payload: { dueAt: '2027-03-01T12:00:00.000Z' } }));

      const withYear = new Date('2027-03-01T12:00:00.000Z').toLocaleString([], {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      expect(nodeRow('card-1')?.textContent).toContain(`Waiting for decision — due ${withYear}`);
    });

    it('reads a waiting step without a deadline as before', () => {
      renderAfter(event({ type: 'node_waiting', nodeId: 'card-1' }));

      expect(nodeRow('card-1')?.textContent).toContain('Waiting for decision');
      expect(nodeRow('card-1')?.textContent).not.toContain('due');
    });

    it('names who changed a due time, when the change says', () => {
      renderAfter(
        event({ type: 'node_waiting', nodeId: 'card-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
        event({
          type: 'node_deadline_changed',
          nodeId: 'card-1',
          payload: {
            dueAt: '2026-09-15T12:30:00.000Z',
            previousDueAt: '2026-09-15T12:20:00.000Z',
            changedBy: 'user-42',
          },
        }),
      );

      const rows = [...container.querySelectorAll('[data-node-id="card-1"]')].map((row) => row.textContent);
      expect(rows[1]).toContain(`was ${clock('2026-09-15T12:20:00.000Z')} · by user-42`);
    });

    it('gives each change of a due time a line with the new time and the previous one', () => {
      renderAfter(
        event({ type: 'node_waiting', nodeId: 'card-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
        event({
          type: 'node_deadline_changed',
          nodeId: 'card-1',
          payload: { dueAt: '2026-09-15T12:30:00.000Z', previousDueAt: '2026-09-15T12:20:00.000Z' },
        }),
      );

      const rows = [...container.querySelectorAll('[data-node-id="card-1"]')].map((row) => row.textContent);
      expect(rows).toHaveLength(2);
      expect(rows[1]).toContain(
        `Due time changed — now ${clock('2026-09-15T12:30:00.000Z')}, was ${clock('2026-09-15T12:20:00.000Z')}`,
      );
    });
  });

  describe('a waiting Delay', () => {
    it('reads as waiting until its due time, not as a decision', () => {
      renderAfter(event({ type: 'node_waiting', nodeId: 'wait-1', payload: { dueAt: '2026-09-18T12:00:00.000Z' } }));

      expect(nodeRow('wait-1')?.textContent).toContain(`Waiting until ${dated('2026-09-18T12:00:00.000Z')}`);
      expect(nodeRow('wait-1')?.textContent).not.toContain('decision');
    });

    it('gives a change of its due time the line a decision step gets', () => {
      renderAfter(
        event({ type: 'node_waiting', nodeId: 'wait-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
        event({
          type: 'node_deadline_changed',
          nodeId: 'wait-1',
          payload: { dueAt: '2026-09-15T12:30:00.000Z', previousDueAt: '2026-09-15T12:20:00.000Z' },
        }),
      );

      const rows = [...container.querySelectorAll('[data-node-id="wait-1"]')].map((row) => row.textContent);
      expect(rows[1]).toContain(
        `Due time changed — now ${clock('2026-09-15T12:30:00.000Z')}, was ${clock('2026-09-15T12:20:00.000Z')}`,
      );
    });

    it('leaves the decision out of the run status while only Delays wait', () => {
      renderAfter(
        event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
        event({ type: 'node_waiting', nodeId: 'wait-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
      );

      expect(header()).toContain('Waiting for timer');
      expect(header()).not.toContain('decision');
    });

    it('reads Disconnected, not Waiting for timer, once the stream is lost while only Delays wait', () => {
      renderAfter(
        event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
        event({ type: 'node_waiting', nodeId: 'wait-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
      );
      act(() => applyConnectionLost());

      expect(header()).toContain('Disconnected');
      expect(header()).not.toContain('Waiting for timer');
    });

    it('names the decision in the run status while a decision step waits beside a Delay', () => {
      renderAfter(
        event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
        event({ type: 'node_waiting', nodeId: 'wait-1', payload: { dueAt: '2026-09-15T12:20:00.000Z' } }),
        event({ type: 'node_waiting', nodeId: 'card-1' }),
      );

      expect(header()).toContain('Waiting for decision');
    });
  });

  it('names the step and the output with no connection on an incomplete run', () => {
    renderAfter(
      event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }),
      event({ type: 'execution_incomplete', payload: { deadEnds: [{ nodeId: 'region-1', port: 'Outside EU' }] } }),
    );

    expect(container.textContent).toContain(
      'Shipping region took “Outside EU”, an output with no connection. Draw the missing connection to finish this path.',
    );
    expect(container.querySelector('[class*="header"]')?.textContent).toContain('Incomplete');
  });

  it('clamps the detail box under the message until the row is expanded', () => {
    renderAfter(event({ type: 'node_failed', nodeId: 'classify-1', payload: { error: { message: 'boom' } } }));
    const row = nodeRow('classify-1') as HTMLElement;
    const detail = () => row.querySelector('[class*="detail"]');

    expect(row.textContent).not.toContain('Failed — boom');
    expect(detail()?.textContent).toBe('boom');
    expect(detail()?.className).toContain('detail--clamped');

    act(() => row.click());

    expect(detail()?.className).not.toContain('detail--clamped');
  });

  it('resizes the log from the keyboard and goes back to the default height on Home', () => {
    renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));
    const handle = container.querySelector('[role="separator"]') as HTMLElement;
    const dock = container.querySelector('section') as HTMLElement;
    const press = (key: string) =>
      act(() => {
        handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });

    press('ArrowUp');
    expect(dock.style.getPropertyValue('--log-body-height')).toBe('120px');

    press('Home');
    expect(dock.style.getPropertyValue('--log-body-height')).toBe('');
  });

  it('reports the default height and both bounds on the resize handle before any resize', () => {
    renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));
    const handle = container.querySelector('[role="separator"]') as HTMLElement;

    expect(handle.getAttribute('aria-valuenow')).toBe('200');
    expect(handle.getAttribute('aria-valuemin')).toBe('120');
    expect(handle.getAttribute('aria-valuemax')).toBe(String(Math.round(window.innerHeight * 0.6)));
  });

  describe('dock edges', () => {
    let layout: HTMLDivElement | undefined;

    // The SDK's default layout as the anchor hooks read it: palette, #viewport-bounds, right panel.
    function mountLayout({ isLeftExpanded, isRightExpanded }: { isLeftExpanded: boolean; isRightExpanded: boolean }) {
      layout = document.createElement('div');
      layout.innerHTML =
        '<div><div id="palette"></div></div><div id="viewport-bounds"></div><div><div><div id="properties"></div></div></div>';
      document.body.prepend(layout);

      sized(layout.children[0], 800, {});
      sized(layout.children[2], 800, {});
      sized(layout.querySelector('#palette')!, isLeftExpanded ? 800 : 60, { right: 332 });
      sized(layout.querySelector('#properties')!, isRightExpanded ? 800 : 60, { left: window.innerWidth - 412 });
    }

    afterEach(() => {
      layout?.remove();
      layout = undefined;
    });

    it('passes the expanded panels’ edges to the dock without a gap', () => {
      mountLayout({ isLeftExpanded: true, isRightExpanded: true });
      renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));

      expect(dockEdge(container, 'left')).toBe('332px');
      expect(dockEdge(container, 'right')).toBe('412px');
    });

    // Vitest stubs CSS modules, so the rule is read from disk.
    it('adds the layout spacing to the dock’s bottom and both side edges in the stylesheet', () => {
      const css = readFileSync(path.join(import.meta.dirname, 'log-panel.module.css'), 'utf8').replaceAll(
        /\/\*[\s\S]*?\*\//g,
        '',
      );

      expect(css).toMatch(/\.dock\s*\{[^}]*(?<![\w-])bottom:\s*var\(--wb-public-layout-spacing\)/);
      expect(css).toMatch(
        /\.dock\s*\{[^}]*(?<![\w-])left:\s*calc\(var\(--log-dock-left, 0px\) \+ var\(--wb-public-layout-spacing\)\)/,
      );
      expect(css).toMatch(
        /\.dock\s*\{[^}]*(?<![\w-])right:\s*calc\(var\(--log-dock-right, 0px\) \+ var\(--wb-public-layout-spacing\)\)/,
      );
    });

    it('runs the dock to the canvas edge on each side whose panel is collapsed', () => {
      mountLayout({ isLeftExpanded: false, isRightExpanded: false });
      renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));

      expect(dockEdge(container, 'left')).toBe('0px');
      expect(dockEdge(container, 'right')).toBe('0px');
    });
  });

  describe('snackbar offset', () => {
    let dockTop = 600;

    beforeEach(() => {
      dockTop = 600;
      const measure = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.matches('section[aria-label="Execution log"]') ? ({ top: dockTop } as DOMRect) : measure.call(this);
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('lifts the snackbars 12px above the log while it is on screen', () => {
      renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));

      expect(snackbarOffset()).toBe(`${window.innerHeight - 600 + 12}px`);
    });

    it('moves the snackbars with the log when it changes size', () => {
      renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));

      dockTop = 500;
      act(() => reportResize(container.querySelector('section')));

      expect(snackbarOffset()).toBe(`${window.innerHeight - 500 + 12}px`);
    });

    it('gives the snackbars their own place back when the run is reset', () => {
      renderAfter(event({ type: 'execution_started', payload: { workflowId: 'wf-1' } }));

      act(() => resetExecution());

      expect(container.querySelector('section')).toBeNull();
      expect(observers.size).toBe(0);
      expect(document.head.querySelector('style[data-ai-studio-snackbar-offset]')).toBeNull();
    });
  });
});
