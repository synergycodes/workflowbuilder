import { type RenderResult, act, fireEvent, render, screen } from '@testing-library/react';
import { Component, type PropsWithChildren, StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type WorkflowBuilderActions, useWorkflowBuilderActions } from '../../hooks/use-workflow-builder-actions';
import type { WorkflowBuilderNode } from '../../node/node-data';
import { saveVariableDefinition } from '../../store/slices/diagram-slice/actions';
import { resetWorkflowStore, useStore } from '../../store/store';
import type { OnSaveExternal } from '../../types/integration';
import { WorkflowBuilderRoot } from '../../workflow-builder-root/workflow-builder-root';
import type { WorkflowBuilderIntegration } from '../../workflow-builder-root/workflow-builder-root.types';
import { trackFutureChange } from '../changes-tracker/stores/use-changes-tracker-store';
import '../i18n/index';
import { SaveButton } from '../integration/components/save-button/save-button';

vi.mock('../../utils/show-translated-snackbar', () => ({ showTranslatedSnackbar: vi.fn() }));

const localStorageKey = 'workflowBuilderDiagram';
const endpoints = { load: '/load', save: '/save' };
const storedNode: WorkflowBuilderNode = {
  id: 'stored',
  position: { x: 0, y: 0 },
  type: 'node',
  data: { type: 'action', icon: 'Plus', properties: {} },
};
const stored = { name: 'Stored', nodes: [storedNode], edges: [] };

type Strategy = 'localStorage' | 'api' | 'props';

type Harness = {
  integration: WorkflowBuilderIntegration;
  writes: () => number;
  failNextWrite: () => void;
};

function harnessFor(strategy: Strategy): Harness {
  if (strategy === 'localStorage') {
    localStorage.setItem(localStorageKey, JSON.stringify(stored));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    return {
      integration: {},
      writes: () => setItem.mock.calls.filter(([key]) => key === localStorageKey).length,
      failNextWrite: () =>
        setItem.mockImplementationOnce(() => {
          throw new Error('QuotaExceededError');
        }),
    };
  }

  if (strategy === 'api') {
    let failNext = false;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === endpoints.load) return new Response(JSON.stringify(stored), { status: 200 });
      const status = failNext ? 500 : 200;
      failNext = false;
      return new Response(null, { status });
    });
    vi.stubGlobal('fetch', fetchMock);
    return {
      integration: { strategy: 'api', endpoints },
      writes: () => fetchMock.mock.calls.filter(([url]) => url === endpoints.save).length,
      failNextWrite: () => {
        failNext = true;
      },
    };
  }

  const onDataSave = vi.fn<OnSaveExternal>().mockResolvedValue('success');
  return {
    integration: { strategy: 'props', onDataSave },
    writes: () => onDataSave.mock.calls.length,
    failNextWrite: () => onDataSave.mockRejectedValueOnce(new Error('refused')),
  };
}

let actions!: WorkflowBuilderActions;

function ActionsProbe() {
  actions = useWorkflowBuilderActions();
  return null;
}

const crashingName = 'Crashes the render';

function CrashOnName() {
  if (useStore((store) => store.workflowName) === crashingName) throw new Error('render crash');
  return null;
}

class HostErrorBoundary extends Component<PropsWithChildren, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <p role="alert">The editor crashed</p> : this.props.children;
  }
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function renderRoot(strategy: Strategy, integration: WorkflowBuilderIntegration) {
  const initialData =
    strategy === 'props' ? { name: stored.name, initialNodes: stored.nodes, initialEdges: stored.edges } : {};
  const view = render(
    <StrictMode>
      <HostErrorBoundary>
        <WorkflowBuilderRoot integration={integration} {...initialData}>
          <ActionsProbe />
          <SaveButton />
          <CrashOnName />
        </WorkflowBuilderRoot>
      </HostErrorBoundary>
    </StrictMode>,
  );
  await settle();
  // HostErrorBoundary would turn an editor that crashes on mount into a test that writes nothing.
  expect(screen.queryByRole('alert')).toBeNull();
  return view;
}

async function closeTheTab() {
  await act(async () => {
    globalThis.dispatchEvent(new Event('beforeunload'));
  });
  await settle(800);
}

// A host SPA route change: no beforeunload, the editor just unmounts.
async function leaveTheRoute(view: RenderResult) {
  view.unmount();
  await settle(800);
}

const edits = {
  'a rename': () => useStore.getState().setWorkflowName('Renamed'),
  'a variable change': () =>
    saveVariableDefinition({ id: 'limit', name: 'limit', type: 'number', defaultValue: '3', description: '' }),
  'a layout direction change': () => useStore.getState().setLayoutDirection('DOWN'),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  resetWorkflowStore();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each<Strategy>(['localStorage', 'api', 'props'])('automatic saves with the %s strategy', (strategy) => {
  it('opening a diagram and closing the tab without a change writes nothing', async () => {
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    await closeTheTab();

    expect(writes()).toBe(0);
  });

  it('selecting a node, the canvas measuring it and a tracked change with no new data write nothing', async () => {
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    await settle(11_000);
    act(() => {
      useStore.getState().onNodesChange([
        { type: 'select', id: storedNode.id, selected: true },
        { type: 'dimensions', id: storedNode.id, dimensions: { width: 120, height: 40 } },
      ]);
      trackFutureChange('nodeDragStop');
    });
    await settle(400);
    await closeTheTab();

    expect(writes()).toBe(0);
  });

  it.each(Object.entries(edits))('%s alone, then closing the tab, writes once', async (_, edit) => {
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    act(edit);
    await closeTheTab();
    await closeTheTab();

    expect(writes()).toBe(1);
  });

  it('opening a diagram and the host app unmounting the editor without a change writes nothing', async () => {
    const { integration, writes } = harnessFor(strategy);
    const view = await renderRoot(strategy, integration);

    await leaveTheRoute(view);

    expect(writes()).toBe(0);
  });

  it.each(Object.entries(edits))('%s alone, then the host app unmounting the editor, writes once', async (_, edit) => {
    const { integration, writes } = harnessFor(strategy);
    const view = await renderRoot(strategy, integration);

    act(edit);
    await leaveTheRoute(view);

    expect(writes()).toBe(1);
  });

  it('a successful manual save, then the host app unmounting the editor, writes nothing more', async () => {
    const { integration, writes } = harnessFor(strategy);
    const view = await renderRoot(strategy, integration);

    act(edits['a rename']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await settle(800);
    await leaveTheRoute(view);

    expect(writes()).toBe(1);
  });

  it('with autoSave: false the host app unmounting an edited editor writes nothing', async () => {
    const { integration, writes } = harnessFor(strategy);
    const view = await renderRoot(strategy, { ...integration, autoSave: false });

    act(edits['a rename']);
    await leaveTheRoute(view);

    expect(writes()).toBe(0);
  });

  it('an edit that crashes the render reaches the host app error boundary and is not written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    act(() => useStore.getState().setWorkflowName(crashingName));
    await settle(800);

    expect(screen.getByRole('alert')).toBeDefined();
    expect(writes()).toBe(0);
  });

  it('a successful manual save, then closing the tab, writes nothing more', async () => {
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    act(edits['a rename']);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await settle(800);
    await closeTheTab();

    expect(writes()).toBe(1);
  });

  it('after a failed automatic save the changes stay unsaved, and the next automatic save writes them', async () => {
    const { integration, writes, failNextWrite } = harnessFor(strategy);
    await renderRoot(strategy, integration);

    act(edits['a rename']);
    failNextWrite();
    await closeTheTab();
    await closeTheTab();
    await closeTheTab();

    expect(writes()).toBe(2);
  });

  it('with autoSave: false the editor never writes on its own; the Save button and actions.save() still write', async () => {
    const { integration, writes } = harnessFor(strategy);
    await renderRoot(strategy, { ...integration, autoSave: false });

    await settle(11_000);
    act(() => {
      edits['a rename']();
      trackFutureChange('nodeDragStop');
    });
    await settle(400);
    await closeTheTab();
    expect(writes()).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await settle(800);
    expect(writes()).toBe(1);

    act(edits['a layout direction change']);
    act(() => {
      void actions.save();
    });
    await settle(800);
    expect(writes()).toBe(2);
  });
});

describe('an edit made while a save is in flight', () => {
  it('stays unsaved, so closing the tab writes it', async () => {
    let finish!: (status: 'success') => void;
    const onDataSave = vi.fn<OnSaveExternal>(() => new Promise((resolve) => (finish = resolve)));
    await renderRoot('props', { strategy: 'props', onDataSave });

    act(edits['a rename']);
    await closeTheTab();
    act(edits['a layout direction change']);
    await act(async () => finish('success'));
    onDataSave.mockResolvedValue('success');
    await closeTheTab();

    expect(onDataSave).toHaveBeenCalledTimes(2);
    expect(onDataSave.mock.calls[1][0].layoutDirection).toBe('DOWN');
  });

  it('is not written when the host app unmounts the editor before that save ends', async () => {
    let finish!: (status: 'success') => void;
    const onDataSave = vi.fn<OnSaveExternal>(() => new Promise((resolve) => (finish = resolve)));
    const view = await renderRoot('props', { strategy: 'props', onDataSave });

    act(edits['a rename']);
    await closeTheTab();
    act(edits['a layout direction change']);
    await leaveTheRoute(view);
    await act(async () => finish('success'));
    await settle(800);

    expect(onDataSave).toHaveBeenCalledTimes(1);
    expect(onDataSave.mock.calls[0][0].layoutDirection).not.toBe('DOWN');
  });
});

describe('a render error React recovered from on its own', () => {
  it('does not turn off the save on unmount once the Root renders again', async () => {
    let throwsLeft = 1;
    function FlakyOnName() {
      if (useStore((store) => store.workflowName) === 'Flaky' && throwsLeft-- > 0) throw new Error('transient');
      return null;
    }
    let renderAgain!: () => void;
    function Host() {
      const [, setTick] = useState(0);
      renderAgain = () => setTick((tick) => tick + 1);
      return (
        <WorkflowBuilderRoot
          integration={{ strategy: 'props', onDataSave }}
          name={stored.name}
          initialNodes={stored.nodes}
          initialEdges={stored.edges}
        >
          <FlakyOnName />
        </WorkflowBuilderRoot>
      );
    }
    const onDataSave = vi.fn<OnSaveExternal>().mockResolvedValue('success');
    const onRecoverableError = vi.fn();
    const view = render(<Host />, { onRecoverableError });
    await settle();

    act(() => useStore.getState().setWorkflowName('Flaky'));
    act(() => renderAgain());
    act(edits['a rename']);
    await leaveTheRoute(view);

    expect(onRecoverableError).toHaveBeenCalled();
    expect(onDataSave).toHaveBeenCalledTimes(1);
  });
});

describe('the host app changing autoSave in the update that removes the editor', () => {
  let removeEditor!: (autoSave: boolean) => void;

  function Host({ onDataSave, autoSave }: { onDataSave: OnSaveExternal; autoSave: boolean }) {
    const [state, setState] = useState({ autoSave, isShown: true });
    removeEditor = (nextAutoSave) => setState({ autoSave: nextAutoSave, isShown: false });

    return state.isShown ? (
      <WorkflowBuilderRoot
        integration={{ strategy: 'props', onDataSave, autoSave: state.autoSave }}
        name={stored.name}
        initialNodes={stored.nodes}
        initialEdges={stored.edges}
      >
        <ActionsProbe />
      </WorkflowBuilderRoot>
    ) : null;
  }

  it.each([
    [true, false, 1],
    [false, true, 0],
  ])('autoSave %s, then %s with the unmount, follows the previous value', async (before, atUnmount, expected) => {
    const onDataSave = vi.fn<OnSaveExternal>().mockResolvedValue('success');
    render(<Host onDataSave={onDataSave} autoSave={before} />);
    await settle();

    act(edits['a rename']);
    act(() => removeEditor(atUnmount));
    await settle(800);

    expect(onDataSave).toHaveBeenCalledTimes(expected);
  });
});

describe('the host app swapping one editor for the next', () => {
  it('writes the first diagram through the first integration before the second one loads', async () => {
    const firstSave = vi.fn<OnSaveExternal>().mockResolvedValue('success');
    const secondSave = vi.fn<OnSaveExternal>().mockResolvedValue('success');
    const view = await renderRoot('props', { strategy: 'props', onDataSave: firstSave });

    act(edits['a rename']);
    view.rerender(
      <StrictMode>
        <WorkflowBuilderRoot
          key="second"
          integration={{ strategy: 'props', onDataSave: secondSave }}
          name="Second"
          initialNodes={stored.nodes}
        >
          <ActionsProbe />
        </WorkflowBuilderRoot>
      </StrictMode>,
    );
    await settle(800);

    expect(firstSave).toHaveBeenCalledTimes(1);
    expect(firstSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed', nodes: [expect.anything()] }), {
      isAutoSave: true,
    });
    expect(secondSave).not.toHaveBeenCalled();
    expect(useStore.getState().workflowName).toBe('Second');
  });
});

describe('two tabs on the default localStorage strategy', () => {
  it('closing the untouched tab does not overwrite the work saved in the other tab', async () => {
    const { integration } = harnessFor('localStorage');
    await renderRoot('localStorage', integration);
    const otherTabWork = JSON.stringify({ ...stored, name: 'Saved in the other tab' });
    localStorage.setItem(localStorageKey, otherTabWork);

    await closeTheTab();

    expect(localStorage.getItem(localStorageKey)).toBe(otherTabWork);
  });
});
