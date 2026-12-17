import { type RenderResult, act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type WorkflowBuilderActions, useWorkflowBuilderActions } from '../../hooks/use-workflow-builder-actions';
import { resetWorkflowStore, useStore } from '../../store/store';
import type { DidSaveStatus, IntegrationDataFormat, OnSaveExternal } from '../../types/integration';
import { showTranslatedSnackbar } from '../../utils/show-translated-snackbar';
import { WorkflowBuilderRoot } from '../../workflow-builder-root/workflow-builder-root';
import type { WorkflowBuilderIntegration } from '../../workflow-builder-root/workflow-builder-root.types';
import { trackFutureChange } from '../changes-tracker/stores/use-changes-tracker-store';
import '../i18n/index';
import { getStoreSavingStatus, hasUnsavedChanges } from '../integration/stores/use-integration-store';

vi.mock('../../utils/show-translated-snackbar', () => ({ showTranslatedSnackbar: vi.fn() }));

const endpoints = { load: '/load', save: '/save' };

let actions!: WorkflowBuilderActions;

function ActionsProbe() {
  actions = useWorkflowBuilderActions();
  return null;
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function renderRoot(integration: WorkflowBuilderIntegration) {
  const view = render(
    <StrictMode>
      <WorkflowBuilderRoot integration={integration} name="Opened">
        <ActionsProbe />
      </WorkflowBuilderRoot>
    </StrictMode>,
  );
  await settle();
  return view;
}

function rename(name: string) {
  act(() => {
    useStore.getState().setWorkflowName(name);
    trackFutureChange('nodeChange');
  });
}

async function saveManually() {
  let result: DidSaveStatus | undefined;
  await act(async () => {
    const pending = actions.save();
    await vi.advanceTimersByTimeAsync(800);
    result = await pending;
  });
  return result;
}

type PendingCall = {
  data: IntegrationDataFormat;
  isAutoSave: boolean | undefined;
  settle: (status: DidSaveStatus) => void;
};

function deferredOnDataSave() {
  const calls: PendingCall[] = [];
  const onDataSave = vi.fn<OnSaveExternal>(
    (data, savingParams) =>
      new Promise((resolve) => {
        calls.push({ data, isAutoSave: savingParams?.isAutoSave, settle: resolve });
      }),
  );
  return { calls, onDataSave };
}

function toasts(title: 'saveDiagramSuccess' | 'saveDiagramError') {
  return vi.mocked(showTranslatedSnackbar).mock.calls.filter(([options]) => options.title === title).length;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  resetWorkflowStore();
  localStorage.clear();
  vi.mocked(showTranslatedSnackbar).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the status onDataSave returns', () => {
  it.each([
    { returns: 'success', result: 'success', success: 1, error: 0, unsaved: false, status: 'saved' },
    { returns: 'error', result: 'error', success: 0, error: 1, unsaved: true, status: 'notSaved' },
    { returns: 'alreadyStarted', result: 'alreadyStarted', success: 0, error: 0, unsaved: true, status: 'waiting' },
    { returns: undefined, result: 'error', success: 0, error: 1, unsaved: true, status: 'notSaved' },
    { returns: '', result: 'error', success: 0, error: 1, unsaved: true, status: 'notSaved' },
    { returns: true, result: 'error', success: 0, error: 1, unsaved: true, status: 'notSaved' },
  ])(
    '$returns from a manual save: save() gives $result, $success success and $error error snackbars, status $status',
    async ({ returns, result, success, error, unsaved, status }) => {
      const onDataSave = vi.fn<OnSaveExternal>().mockResolvedValue(returns as never);
      await renderRoot({ strategy: 'props', onDataSave, autoSave: false });
      rename('Renamed');

      expect(await saveManually()).toBe(result);
      expect(toasts('saveDiagramSuccess')).toBe(success);
      expect(toasts('saveDiagramError')).toBe(error);
      expect(hasUnsavedChanges()).toBe(unsaved);
      expect(getStoreSavingStatus()).toBe(status);
    },
  );

  it('a rejected onDataSave gives error, the error snackbar, and keeps the changes unsaved', async () => {
    const onDataSave = vi.fn<OnSaveExternal>().mockRejectedValue(new Error('refused'));
    await renderRoot({ strategy: 'props', onDataSave, autoSave: false });
    rename('Renamed');

    expect(await saveManually()).toBe('error');
    expect(toasts('saveDiagramSuccess')).toBe(0);
    expect(toasts('saveDiagramError')).toBe(1);
    expect(hasUnsavedChanges()).toBe(true);
  });

  it("an automatic save answered 'error' shows nothing, and the next automatic save writes the changes again", async () => {
    const onDataSave = vi.fn<OnSaveExternal>().mockResolvedValueOnce('error').mockResolvedValue('success');
    await renderRoot({ strategy: 'props', onDataSave });

    await settle(11_000);
    rename('Renamed');
    await settle(400);
    expect(hasUnsavedChanges()).toBe(true);

    await settle(11_000);
    rename('Renamed again');
    await settle(400);

    expect(onDataSave).toHaveBeenCalledTimes(2);
    expect(onDataSave.mock.calls[1]?.[0].name).toBe('Renamed again');
    expect(hasUnsavedChanges()).toBe(false);
    expect(toasts('saveDiagramSuccess') + toasts('saveDiagramError')).toBe(0);
  });

  it.each<DidSaveStatus>(['success', 'error'])(
    "a '%s' that settles after the editor was replaced shows nothing in the new editor",
    async (status) => {
      const { calls, onDataSave } = deferredOnDataSave();
      const first = await renderRoot({ strategy: 'props', onDataSave, autoSave: false });
      rename('Renamed');
      act(() => {
        void actions.save();
      });
      first.unmount();
      await renderRoot({ strategy: 'props', onDataSave, autoSave: false });

      await act(async () => calls[0]?.settle(status));
      await settle();

      expect(calls).toHaveLength(1);
      expect(toasts('saveDiagramSuccess') + toasts('saveDiagramError')).toBe(0);
    },
  );

  it('a localStorage save that settles after the editor was replaced shows nothing in the new editor', async () => {
    const first: RenderResult = await renderRoot({ autoSave: false });
    rename('Renamed');
    act(() => {
      void actions.save();
    });
    first.unmount();
    await renderRoot({ autoSave: false });

    await settle(800);

    expect(toasts('saveDiagramSuccess') + toasts('saveDiagramError')).toBe(0);
  });

  it.each([
    ['localStorage', 'saveDiagramSuccess', 200],
    ['api answering 200', 'saveDiagramSuccess', 200],
    ['api answering 500', 'saveDiagramError', 500],
  ] as const)('a manual save with %s shows one %s snackbar', async (strategy, title, status) => {
    const fetchMock = vi.fn(async (url: string) =>
      url === endpoints.load ? new Response('', { status: 200 }) : new Response(null, { status }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const integration: WorkflowBuilderIntegration =
      strategy === 'localStorage' ? { autoSave: false } : { strategy: 'api', endpoints, autoSave: false };
    await renderRoot(integration);
    rename('Renamed');

    await saveManually();

    expect(toasts(title)).toBe(1);
    expect(toasts('saveDiagramSuccess') + toasts('saveDiagramError')).toBe(1);
  });
});

describe('manual saves during a save in flight', () => {
  it('five Save clicks during one slow save make one follow-up write', async () => {
    const { calls, onDataSave } = deferredOnDataSave();
    await renderRoot({ strategy: 'props', onDataSave, autoSave: false });
    rename('v1');
    const saves: Promise<DidSaveStatus>[] = [];
    act(() => {
      saves.push(actions.save());
    });
    rename('v2');
    act(() => {
      for (let click = 0; click < 5; click++) saves.push(actions.save());
    });

    for (const call of calls) {
      await act(async () => call?.settle('success'));
      await settle();
    }
    await act(async () => {
      await Promise.all(saves);
    });

    expect(calls.map((call) => call.data.name)).toEqual(['v1', 'v2']);
    expect(toasts('saveDiagramSuccess')).toBe(2);
  });

  it('a Save clicked during a follow-up save queues the next follow-up save', async () => {
    const { calls, onDataSave } = deferredOnDataSave();
    await renderRoot({ strategy: 'props', onDataSave, autoSave: false });
    rename('v1');
    const saves: Promise<DidSaveStatus>[] = [];
    act(() => {
      saves.push(actions.save());
    });

    for (const name of ['v2', 'v3', 'v4']) {
      rename(name);
      act(() => {
        saves.push(actions.save());
      });
      await act(async () => calls.at(-1)?.settle('success'));
      await settle();
    }
    await act(async () => calls.at(-1)?.settle('success'));
    await act(async () => {
      await Promise.all(saves);
    });

    expect(calls.map((call) => call.data.name)).toEqual(['v1', 'v2', 'v3', 'v4']);
  });
});
