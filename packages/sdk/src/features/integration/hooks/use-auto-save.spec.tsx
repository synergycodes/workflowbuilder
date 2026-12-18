import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OnSave } from '../../../types/integration';
import { useChangesTrackerStore } from '../../changes-tracker/stores/use-changes-tracker-store';
import { IntegrationContext } from '../components/integration-variants/context/integration-context-wrapper';
import { useIntegrationStore } from '../stores/use-integration-store';
import { useAutoSave } from './use-auto-save';

describe('useAutoSave', () => {
  const onSave = vi.fn<OnSave>().mockResolvedValue('success');

  function wrapper({ children }: PropsWithChildren) {
    return (
      <IntegrationContext.Provider value={{ onSave, actions: {} as never }}>{children}</IntegrationContext.Provider>
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    onSave.mockClear();
    const now = Date.now();
    useChangesTrackerStore.setState({ lastChangeName: 'addEdge', lastChangeTimestamp: now });
    useIntegrationStore.setState({ lastSaveAttemptTimestamp: now - 11_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves 400 ms after a change that follows the last save by more than 10 s', () => {
    renderHook(() => useAutoSave(), { wrapper });

    vi.advanceTimersByTime(400);

    expect(onSave).toHaveBeenCalledWith({ isAutoSave: true });
  });

  it('drops a scheduled save when it unmounts', () => {
    const { unmount } = renderHook(() => useAutoSave(), { wrapper });

    unmount();
    vi.advanceTimersByTime(1000);

    expect(onSave).not.toHaveBeenCalled();
  });
});
