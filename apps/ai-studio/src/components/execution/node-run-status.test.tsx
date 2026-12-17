import { OptionalNodeCorner, OptionalNodeHeaderEnd, OptionalNodeOverlay, useStore } from '@workflowbuilder/sdk';
import { Status } from '@workflowbuilder/ui';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { delayNodeType } from '../../nodes/delay';
import { plugin } from '../../plugin';
import { type NodeExecutionState, resetExecution, useExecutionStore } from '../../stores/use-execution-store';

const setStatus = (status: NodeExecutionState['status']) =>
  act(() => useExecutionStore.setState({ nodeStates: { 'node-1': { status } } }));

const waiting = (sequence: number, timestamp: string) =>
  ({ type: 'node_waiting', executionId: 'run-1', nodeId: 'node-1', sequence, timestamp }) as const;

const waitingUntil = (dueAt: string) => ({ ...waiting(1, '2026-11-06T08:00:00.000Z'), payload: { dueAt } });
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

describe('node run status decorators', () => {
  let canvasNode: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeAll(() => plugin());

  beforeEach(() => {
    resetExecution();
    canvasNode = document.createElement('div');
    document.body.append(canvasNode);
    root = createRoot(canvasNode);
    act(() =>
      root.render(
        <>
          <OptionalNodeHeaderEnd nodeId="node-1" />
          <OptionalNodeOverlay nodeId="node-1" />
          <OptionalNodeCorner nodeId="node-1">
            <Status tone="critical" />
          </OptionalNodeCorner>
        </>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    canvasNode.remove();
  });

  const query = (selector: string) => canvasNode.querySelector(selector);
  // The ring is the only run part with neither text nor children.
  const ring = () => query('[data-tone]:empty');
  const badge = () =>
    [...canvasNode.querySelectorAll<HTMLElement>('[data-tone]')].find((element) => element.textContent);

  it('keeps the validation badge and draws nothing while the node has no run status', () => {
    expect(query('[class*="status-container--critical"]')).not.toBeNull();
    expect(query('[data-tone]')).toBeNull();
  });

  it('keeps the validation badge on an idle node', () => {
    setStatus('idle');

    expect(query('[class*="status-container--critical"]')).not.toBeNull();
    expect(query('[data-tone]')).toBeNull();
  });

  it.each([
    ['running', 'info', 'Running'],
    ['waiting', 'human', 'Waiting'],
    ['completed', 'success', 'Completed'],
    ['failed', 'critical', 'Failed'],
    ['skipped', 'neutral', 'Skipped'],
  ] as const)(
    'draws a %s node with ring tone %s and a "%s" badge in place of the validation badge',
    (status, tone, label) => {
      setStatus(status);

      expect(ring()?.getAttribute('data-tone')).toBe(tone);
      expect(badge()?.textContent).toBe(label);
      expect(badge()?.dataset['tone']).toBe(tone);
      expect(query('[class*="status-container"]')).toBeNull();
    },
  );

  it('gives a running node a spinner indicator', () => {
    setStatus('running');

    expect(query('[aria-hidden="true"][data-tone="info"] [data-spinner="running"]')).not.toBeNull();
  });

  it('shows "No signal" with a slow spinner on a running node once the stream is lost', () => {
    act(() => useExecutionStore.setState({ status: 'disconnected', nodeStates: { 'node-1': { status: 'running' } } }));

    expect(badge()?.textContent).toBe('No signal');
    expect(ring()?.getAttribute('data-tone')).toBe('warning');
    expect(query('[data-spinner="slow"]')).not.toBeNull();
  });

  it('pulses the halo of a node waiting for a human', () => {
    setStatus('waiting');

    expect(ring()?.getAttribute('data-halo')).toBe('waiting');
  });

  it('adds the time of the latest wait to a waiting badge', () => {
    act(() =>
      useExecutionStore.setState({
        nodeStates: { 'node-1': { status: 'waiting' } },
        events: [waiting(1, '2026-11-06T08:00:00.000Z'), waiting(2, '2026-11-06T10:30:00.000Z')],
      }),
    );
    const time = new Date('2026-11-06T10:30:00.000Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    expect(badge()?.textContent).toBe(`Waiting · since ${time}`);
  });

  describe('on a Delay', () => {
    beforeEach(() => {
      act(() =>
        useStore.setState({
          nodes: [
            {
              id: 'node-1',
              position: { x: 0, y: 0 },
              data: { type: delayNodeType, icon: 'Hourglass', properties: {} },
            },
          ],
        }),
      );
    });

    afterEach(() => {
      act(() => useStore.setState({ nodes: [] }));
    });

    it('draws a waiting Delay as waiting until its due time, with no call for a person', () => {
      act(() =>
        useExecutionStore.setState({
          nodeStates: { 'node-1': { status: 'waiting' } },
          events: [waitingUntil('2026-11-06T08:20:00.000Z')],
        }),
      );

      expect(badge()?.textContent).toBe(`Waiting until ${clock('2026-11-06T08:20:00.000Z')}`);
      expect(badge()?.dataset['tone']).toBe('neutral');
      expect(ring()?.getAttribute('data-halo')).toBeNull();
    });

    it('follows a change of the due time', () => {
      act(() =>
        useExecutionStore.setState({
          nodeStates: { 'node-1': { status: 'waiting' } },
          events: [
            waitingUntil('2026-11-06T08:20:00.000Z'),
            {
              type: 'node_deadline_changed',
              executionId: 'run-1',
              nodeId: 'node-1',
              sequence: 2,
              timestamp: '2026-11-06T08:05:00.000Z',
              payload: { dueAt: '2026-11-06T09:45:00.000Z', previousDueAt: '2026-11-06T08:20:00.000Z' },
            },
          ],
        }),
      );

      expect(badge()?.textContent).toBe(`Waiting until ${clock('2026-11-06T09:45:00.000Z')}`);
    });

    it('adds the date to a due time on another day', () => {
      act(() =>
        useExecutionStore.setState({
          nodeStates: { 'node-1': { status: 'waiting' } },
          events: [waitingUntil('2026-11-09T08:00:00.000Z')],
        }),
      );
      const dated = new Date('2026-11-09T08:00:00.000Z').toLocaleString([], {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });

      expect(badge()?.textContent).toBe(`Waiting until ${dated}`);
    });

    it('adds the year to a due time in another year', () => {
      act(() =>
        useExecutionStore.setState({
          nodeStates: { 'node-1': { status: 'waiting' } },
          events: [waitingUntil('2027-03-01T12:00:00.000Z')],
        }),
      );
      const withYear = new Date('2027-03-01T12:00:00.000Z').toLocaleString([], {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      expect(badge()?.textContent).toBe(`Waiting until ${withYear}`);
    });

    it('shows its own due time while another Delay waits with a later one', () => {
      act(() =>
        useExecutionStore.setState({
          nodeStates: { 'node-1': { status: 'waiting' }, 'node-2': { status: 'waiting' } },
          events: [
            waitingUntil('2026-11-06T08:20:00.000Z'),
            {
              ...waiting(2, '2026-11-06T08:01:00.000Z'),
              nodeId: 'node-2',
              payload: { dueAt: '2026-11-06T10:00:00.000Z' },
            },
          ],
        }),
      );

      expect(badge()?.textContent).toBe(`Waiting until ${clock('2026-11-06T08:20:00.000Z')}`);
    });

    it.each([
      ['running', 'Running'],
      ['completed', 'Completed'],
    ] as const)('draws a %s Delay like any other node', (status, label) => {
      setStatus(status);

      expect(badge()?.textContent).toBe(label);
    });
  });

  it('veils a skipped node and gives it no indicator', () => {
    setStatus('skipped');

    expect(query('[class*="veil"]')).not.toBeNull();
    expect(query('[aria-hidden="true"][data-tone]')).toBeNull();
  });
});
