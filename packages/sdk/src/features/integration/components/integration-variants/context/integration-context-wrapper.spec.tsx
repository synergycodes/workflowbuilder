import { render } from '@testing-library/react';
import { act, useContext } from 'react';
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DidSaveStatus, OnSave } from '../../../../../types/integration';
import { trackFutureChange } from '../../../../changes-tracker/stores/use-changes-tracker-store';
import {
  getStoreDataSnapshot,
  getStoreSavingStatus,
  hasUnsavedChanges,
  setStoreSavedData,
  setStoreSavingStatus,
} from '../../../stores/use-integration-store';
import { showSnackbarSaveErrorIfNeeded, showSnackbarSaveSuccessIfNeeded } from '../../../utils/show-snackbar';
import { IntegrationContext, IntegrationContextWrapper } from './integration-context-wrapper';

vi.mock('@/features/integration/stores/use-integration-store', () => ({
  getStoreSavingStatus: vi.fn(),
  setStoreSavingStatus: vi.fn(),
  getStoreDataSnapshot: vi.fn(() => 'sent data'),
  hasUnsavedChanges: vi.fn(),
  setStoreSavedData: vi.fn(),
}));

vi.mock('@/features/integration/utils/show-snackbar', () => ({
  showSnackbarSaveErrorIfNeeded: vi.fn(),
  showSnackbarSaveSuccessIfNeeded: vi.fn(),
}));

vi.mock('@/features/changes-tracker/stores/use-changes-tracker-store', () => ({
  trackFutureChange: vi.fn(),
}));

function renderAndGetOnSave(mockOnSave: OnSave, autoSave = true): OnSave {
  let capturedOnSave!: OnSave;

  function Consumer() {
    capturedOnSave = useContext(IntegrationContext).onSave;
    return null;
  }

  render(
    <IntegrationContextWrapper onSave={mockOnSave} autoSave={autoSave}>
      <Consumer />
    </IntegrationContextWrapper>,
  );

  return capturedOnSave;
}

describe('IntegrationContextWrapper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getStoreSavingStatus).mockReturnValue('waiting');
    vi.mocked(hasUnsavedChanges).mockReturnValue(true);
  });

  it('returns error without calling onSave while the initial load has not finished', async () => {
    vi.mocked(getStoreSavingStatus).mockReturnValue('disabled');
    const mockOnSave = vi.fn();
    const onSave = renderAndGetOnSave(mockOnSave);

    const result = await act(() => onSave({ isAutoSave: true }));

    expect(result).toBe('error');
    expect(mockOnSave).not.toHaveBeenCalled();
    expect(vi.mocked(setStoreSavingStatus)).not.toHaveBeenCalled();
  });

  it.each([
    ['an auto-save', { isAutoSave: true }],
    ['a manual save', { isAutoSave: false }],
  ])('after a failed load refuses %s without calling onSave and reports it like a failed save', async (_, params) => {
    vi.mocked(getStoreSavingStatus).mockReturnValue('loadFailed');
    const mockOnSave = vi.fn();
    const onSave = renderAndGetOnSave(mockOnSave);

    const result = await act(() => onSave(params));

    expect(result).toBe('error');
    expect(mockOnSave).not.toHaveBeenCalled();
    expect(vi.mocked(setStoreSavingStatus)).not.toHaveBeenCalled();
    expect(vi.mocked(showSnackbarSaveErrorIfNeeded)).toHaveBeenCalledWith(params);
  });

  it.each<[DidSaveStatus, string]>([
    ['success', 'success'],
    ['error', 'error'],
    ['alreadyStarted', 'no'],
  ])('a save answered %s shows the %s snackbar', async (status, shown) => {
    const params = { isAutoSave: false };
    const onSave = renderAndGetOnSave(vi.fn().mockResolvedValue(status));

    await act(() => onSave(params));

    expect(vi.mocked(showSnackbarSaveSuccessIfNeeded).mock.calls).toEqual(shown === 'success' ? [[params]] : []);
    expect(vi.mocked(showSnackbarSaveErrorIfNeeded).mock.calls).toEqual(shown === 'error' ? [[params]] : []);
  });

  it('unmounting with unsaved changes sends them as an auto-save', () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const view = render(<IntegrationContextWrapper onSave={mockOnSave} autoSave />);

    view.unmount();

    expect(mockOnSave.mock.calls).toEqual([[{ isAutoSave: true }]]);
  });

  it.each([
    ['nothing is unsaved', { autoSave: true, unsaved: false }],
    ['autoSave is off', { autoSave: false, unsaved: true }],
  ])('unmounting sends nothing when %s', (_, { autoSave, unsaved }) => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(unsaved);
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const view = render(<IntegrationContextWrapper onSave={mockOnSave} autoSave={autoSave} />);

    view.unmount();

    expect(mockOnSave).not.toHaveBeenCalled();
  });

  it('a save kept from an unmounted wrapper resolves error without calling onSave', async () => {
    vi.mocked(hasUnsavedChanges).mockReturnValue(false);
    const mockOnSave = vi.fn().mockResolvedValue('success');
    let onSave!: OnSave;
    function Consumer() {
      onSave = useContext(IntegrationContext).onSave;
      return null;
    }
    const view = render(
      <IntegrationContextWrapper onSave={mockOnSave} autoSave>
        <Consumer />
      </IntegrationContextWrapper>,
    );

    view.unmount();
    const result = await act(() => onSave());

    expect(result).toBe('error');
    expect(mockOnSave).not.toHaveBeenCalled();
  });

  it('a save that settles after the wrapper unmounted leaves the saving status of the next mount alone and shows no snackbar', async () => {
    let settle!: (status: 'success') => void;
    const mockOnSave = vi.fn(() => new Promise<'success'>((resolve) => (settle = resolve)));
    let onSave!: OnSave;
    function Consumer() {
      onSave = useContext(IntegrationContext).onSave;
      return null;
    }
    const view = render(
      <IntegrationContextWrapper onSave={mockOnSave} autoSave>
        <Consumer />
      </IntegrationContextWrapper>,
    );
    const pending = onSave();
    vi.mocked(getStoreSavingStatus).mockReturnValue('saving');

    view.unmount();
    settle('success');

    expect(await pending).toBe('success');
    expect(mockOnSave).toHaveBeenCalledTimes(1);
    expect(vi.mocked(setStoreSavingStatus).mock.calls).toEqual([['saving']]);
    expect(vi.mocked(trackFutureChange)).not.toHaveBeenCalled();
    expect(vi.mocked(showSnackbarSaveSuccessIfNeeded)).not.toHaveBeenCalled();
  });

  describe('a save in flight', () => {
    let snapshot: string;
    let settleFirst!: (status: DidSaveStatus) => void;
    let rejectFirst!: (error: Error) => void;
    let mockOnSave: Mock<OnSave>;

    beforeEach(() => {
      let status: ReturnType<typeof getStoreSavingStatus> = 'waiting';
      vi.mocked(getStoreSavingStatus).mockImplementation(() => status);
      vi.mocked(setStoreSavingStatus).mockImplementation((next) => {
        status = next;
      });
      snapshot = 'v1';
      vi.mocked(getStoreDataSnapshot).mockImplementation(() => snapshot);
      mockOnSave = vi
        .fn<OnSave>()
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              settleFirst = resolve;
              rejectFirst = reject;
            }),
        )
        .mockResolvedValue('success');
    });

    afterEach(() => {
      vi.mocked(getStoreSavingStatus).mockReset();
      vi.mocked(setStoreSavingStatus).mockReset();
      vi.mocked(getStoreDataSnapshot).mockReset();
    });

    function renderWithSaveInFlight() {
      let onSave!: OnSave;
      function Consumer() {
        onSave = useContext(IntegrationContext).onSave;
        return null;
      }
      const view = render(
        <IntegrationContextWrapper onSave={mockOnSave} autoSave>
          <Consumer />
        </IntegrationContextWrapper>,
      );
      const first = onSave({ isAutoSave: true });

      return { view, onSave, first };
    }

    it('a manual save during a save in flight waits, then saves the canvas as it is then', async () => {
      const { onSave, first } = renderWithSaveInFlight();
      snapshot = 'v2';

      const second = onSave();
      expect(mockOnSave).toHaveBeenCalledTimes(1);
      settleFirst('success');

      expect(await second).toBe('success');
      expect(mockOnSave).toHaveBeenCalledTimes(2);
      expect(vi.mocked(setStoreSavedData)).toHaveBeenLastCalledWith('v2');
      expect(await first).toBe('success');
    });

    it('an automatic save during a save in flight resolves alreadyStarted without calling onSave', async () => {
      const { onSave } = renderWithSaveInFlight();

      expect(await onSave({ isAutoSave: true })).toBe('alreadyStarted');
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });

    it('a manual save waiting on a save in flight resolves error without calling onSave once the wrapper unmounts', async () => {
      const { view, onSave } = renderWithSaveInFlight();

      const second = onSave();
      view.unmount();
      settleFirst('success');

      expect(await second).toBe('error');
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });

    it('a manual save waiting on a failed save in flight still saves and returns its own result', async () => {
      const { onSave } = renderWithSaveInFlight();

      const second = onSave();
      settleFirst('error');

      expect(await second).toBe('success');
      expect(mockOnSave).toHaveBeenCalledTimes(2);
    });

    it('a throwing integration ends its save as an error, and the next save goes through', async () => {
      const { onSave, first } = renderWithSaveInFlight();

      const second = onSave();
      rejectFirst(new Error('integration threw'));

      expect(await first).toBe('error');
      expect(vi.mocked(setStoreSavingStatus).mock.calls[1]).toEqual(['waiting']);
      expect(await second).toBe('success');
      expect(mockOnSave).toHaveBeenCalledTimes(2);
    });
  });

  it('sets status to saving before calling onSave', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave());

    expect(vi.mocked(setStoreSavingStatus).mock.calls[0][0]).toBe('saving');
  });

  it('sets status to saved on successful manual save', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave());

    expect(vi.mocked(setStoreSavingStatus)).toHaveBeenCalledWith('saved');
  });

  it('calls trackFutureChange on manual save success', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave());

    expect(vi.mocked(trackFutureChange)).toHaveBeenCalledWith('manualSave');
  });

  it('does not call trackFutureChange on autosave success', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave({ isAutoSave: true }));

    expect(vi.mocked(trackFutureChange)).not.toHaveBeenCalled();
  });

  it('sets status to notSaved on failed manual save', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('error');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave());

    expect(vi.mocked(setStoreSavingStatus)).toHaveBeenCalledWith('notSaved');
  });

  it('sets status to waiting on failed autosave', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('error');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave({ isAutoSave: true }));

    expect(vi.mocked(setStoreSavingStatus)).toHaveBeenCalledWith('waiting');
  });

  it('returns the result from the wrapped onSave', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    const result = await act(() => onSave());

    expect(result).toBe('success');
  });

  it('passes savingParams through to the wrapped onSave', async () => {
    const mockOnSave = vi.fn().mockResolvedValue('success');
    const onSave = renderAndGetOnSave(mockOnSave);

    await act(() => onSave({ isAutoSave: true }));

    expect(mockOnSave).toHaveBeenCalledWith({ isAutoSave: true });
  });

  describe('automatic saves', () => {
    it('with autoSave off sends nothing, while a manual save still goes through', async () => {
      const mockOnSave = vi.fn().mockResolvedValue('success');
      const onSave = renderAndGetOnSave(mockOnSave, false);

      await act(() => onSave({ isAutoSave: true }));
      expect(mockOnSave).not.toHaveBeenCalled();

      await act(() => onSave({ isAutoSave: false }));
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });

    it('without unsaved changes sends nothing, while a manual save still goes through', async () => {
      vi.mocked(hasUnsavedChanges).mockReturnValue(false);
      const mockOnSave = vi.fn().mockResolvedValue('success');
      const onSave = renderAndGetOnSave(mockOnSave);

      await act(() => onSave({ isAutoSave: true }));
      expect(mockOnSave).not.toHaveBeenCalled();
      expect(vi.mocked(setStoreSavingStatus)).not.toHaveBeenCalled();

      await act(() => onSave({ isAutoSave: false }));
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });

    it('autoSave changed after mount applies from the next automatic save', async () => {
      const mockOnSave = vi.fn().mockResolvedValue('success');
      let onSave!: OnSave;
      function Consumer() {
        onSave = useContext(IntegrationContext).onSave;
        return null;
      }
      const view = render(
        <IntegrationContextWrapper onSave={mockOnSave} autoSave>
          <Consumer />
        </IntegrationContextWrapper>,
      );

      view.rerender(
        <IntegrationContextWrapper onSave={mockOnSave} autoSave={false}>
          <Consumer />
        </IntegrationContextWrapper>,
      );
      await act(() => onSave({ isAutoSave: true }));
      expect(mockOnSave).not.toHaveBeenCalled();

      view.rerender(
        <IntegrationContextWrapper onSave={mockOnSave} autoSave>
          <Consumer />
        </IntegrationContextWrapper>,
      );
      await act(() => onSave({ isAutoSave: true }));
      expect(mockOnSave).toHaveBeenCalledTimes(1);
    });
  });

  describe('the data counted as saved', () => {
    it('a successful save records the data it sent', async () => {
      const mockOnSave = vi.fn().mockResolvedValue('success');
      const onSave = renderAndGetOnSave(mockOnSave);

      await act(() => onSave({ isAutoSave: true }));

      expect(vi.mocked(setStoreSavedData)).toHaveBeenCalledWith('sent data');
    });

    it.each([
      ['an auto-save', { isAutoSave: true }],
      ['a manual save', { isAutoSave: false }],
    ])('a failed %s records nothing, so the changes stay unsaved', async (_, params) => {
      const mockOnSave = vi.fn().mockResolvedValue('error');
      const onSave = renderAndGetOnSave(mockOnSave);

      await act(() => onSave(params));

      expect(vi.mocked(setStoreSavedData)).not.toHaveBeenCalled();
    });
  });

  it('provides onSave through context to consumers', () => {
    let contextOnSave!: OnSave;

    function Consumer() {
      contextOnSave = useContext(IntegrationContext).onSave;
      return null;
    }

    const mockOnSave = vi.fn().mockResolvedValue('success');
    render(
      <IntegrationContextWrapper onSave={mockOnSave} autoSave>
        <Consumer />
      </IntegrationContextWrapper>,
    );

    expect(contextOnSave).toBeTypeOf('function');
  });
});
