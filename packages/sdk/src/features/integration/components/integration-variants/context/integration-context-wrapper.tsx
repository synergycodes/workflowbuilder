import {
  Component,
  type PropsWithChildren,
  type RefObject,
  createContext,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { createWorkflowBuilderActions } from '../../../../../hooks/create-workflow-builder-actions';
import type { WorkflowBuilderActions } from '../../../../../hooks/use-workflow-builder-actions';
import type { DidSaveStatus, OnSave } from '../../../../../types/integration';
import { trackFutureChange } from '../../../../changes-tracker/stores/use-changes-tracker-store';
import { useUiExtensionRegistry } from '../../../../ui-extensions/ui-extension-context';
import { useAutoSaveOnUnmount } from '../../../hooks/use-auto-save-on-unmount';
import {
  getStoreDataSnapshot,
  getStoreSavingStatus,
  hasUnsavedChanges,
  setStoreSavedData,
  setStoreSavingStatus,
} from '../../../stores/use-integration-store';
import { showSnackbarSaveErrorIfNeeded, showSnackbarSaveSuccessIfNeeded } from '../../../utils/show-snackbar';

/*
  Context carries the Root's save and actions, so a save deep inside the application
  goes through the integration of this Root mount and never through a previous one.
*/

type IntegrationContextType = {
  onSave: OnSave;
  actions: WorkflowBuilderActions;
};

const missingOnSave: OnSave = async () => {
  console.error('Missing onSave callback in the context.');

  return 'error';
};

export const IntegrationContext = createContext<IntegrationContextType>({
  // Default value
  onSave: missingOnSave,
  actions: createWorkflowBuilderActions({
    save: () => missingOnSave({ isAutoSave: false }),
    isActive: () => true,
    registry: null,
  }),
});

type Props = PropsWithChildren<{ onSave: OnSave; autoSave: boolean }>;

type Session = {
  onSave: OnSave;
  autoSave: boolean;
  isMounted: boolean;
  hasCrashed: boolean;
  inFlight: Promise<DidSaveStatus> | null;
  next: Promise<DidSaveStatus> | null;
};

export function IntegrationContextWrapper({ onSave, autoSave, children }: Props) {
  const sessionRef = useRef<Session>({
    onSave,
    autoSave,
    isMounted: false,
    hasCrashed: false,
    inFlight: null,
    next: null,
  });
  const registry = useUiExtensionRegistry();

  useLayoutEffect(() => {
    sessionRef.current.onSave = onSave;
    sessionRef.current.autoSave = autoSave;
  }, [onSave, autoSave]);

  const [value] = useState<IntegrationContextType>(() => {
    const isActive = () => sessionRef.current.isMounted;
    const save: OnSave = (savingParams) => {
      if (!isActive()) return Promise.resolve('error');
      if (savingParams?.isAutoSave && !(sessionRef.current.autoSave && hasUnsavedChanges())) {
        return Promise.resolve('success');
      }
      return saveThroughIntegration(sessionRef.current, savingParams, isActive);
    };

    return {
      onSave: save,
      actions: createWorkflowBuilderActions({ save: () => save({ isAutoSave: false }), isActive, registry }),
    };
  });

  const hasCrashed = useCallback(() => sessionRef.current.hasCrashed, []);

  useAutoSaveOnUnmount({ onSave: value.onSave, autoSave, hasCrashed });

  return (
    <IntegrationContext.Provider value={value}>
      <MountTracker session={sessionRef} />
      <CrashMarker session={sessionRef}>{children}</CrashMarker>
    </IntegrationContext.Provider>
  );
}

function MountTracker({ session }: { session: RefObject<Session> }) {
  useLayoutEffect(() => {
    const current = session.current;
    current.isMounted = true;
    return () => {
      current.isMounted = false;
    };
  }, [session]);

  return null;
}

type CrashMarkerState = { hasFailed: boolean; error: unknown };

/**
 * Marks the session when a render below throws, then rethrows, so the host still gets the error.
 * Marked in render: `componentDidCatch` runs after the cleanup of the removed editor, and the save in it.
 */
class CrashMarker extends Component<PropsWithChildren<{ session: RefObject<Session> }>, CrashMarkerState> {
  override state: CrashMarkerState = { hasFailed: false, error: undefined };

  static getDerivedStateFromError(error: unknown): CrashMarkerState {
    return { hasFailed: true, error };
  }

  override render() {
    if (this.state.hasFailed) {
      // Not cleared here: React 18 in development replays the failed render with the old state.
      this.props.session.current.hasCrashed = true;
      throw this.state.error;
    }

    return this.props.children;
  }

  // A failed CrashMarker never commits, so the next render of the Root clears the mark.
  override componentDidUpdate() {
    this.props.session.current.hasCrashed = false;
  }
}

/*
  This handler wraps the onSave function from the selected integration
  and adds support for pending status.
*/
const saveThroughIntegration = async (
  session: Session,
  savingParams: Parameters<OnSave>[0],
  isActive: () => boolean,
): Promise<DidSaveStatus> => {
  const savingStatus = getStoreSavingStatus();

  // 'disabled' until loadData ran: a save before that would send the reset, empty store over the stored diagram.
  if (savingStatus === 'disabled') {
    return 'error';
  }

  if (savingStatus === 'loadFailed') {
    showSnackbarSaveErrorIfNeeded(savingParams);
    return 'error';
  }

  if (savingStatus === 'saving') {
    if (savingParams?.isAutoSave || !session.inFlight) {
      return 'alreadyStarted';
    }

    session.next ??= session.inFlight
      .catch(() => {})
      .then(() => {
        session.next = null;
        return isActive() ? saveThroughIntegration(session, savingParams, isActive) : 'error';
      });

    return session.next;
  }

  setStoreSavingStatus('saving');

  const inFlight = sendThroughIntegration(session.onSave, savingParams, isActive);
  const forget = () => {
    if (session.inFlight === inFlight) {
      session.inFlight = null;
    }
  };
  session.inFlight = inFlight;
  inFlight.then(forget, forget);

  return inFlight;
};

const sendThroughIntegration = async (
  onSave: OnSave,
  savingParams: Parameters<OnSave>[0],
  isActive: () => boolean,
): Promise<DidSaveStatus> => {
  const sentData = getStoreDataSnapshot();
  let didSaveStatus: DidSaveStatus;
  try {
    didSaveStatus = await onSave(savingParams);
  } catch {
    didSaveStatus = 'error';
  }

  if (!isActive()) {
    return didSaveStatus;
  }

  if (didSaveStatus === 'success') {
    setStoreSavingStatus('saved');
    setStoreSavedData(sentData);

    if (!savingParams?.isAutoSave) {
      trackFutureChange('manualSave');
    }
    showSnackbarSaveSuccessIfNeeded(savingParams);
  } else {
    // It doesn't show errors for autosaving, but you can make it do so if you wish.
    const hasManualSaveFailed = didSaveStatus === 'error' && !savingParams?.isAutoSave;
    setStoreSavingStatus(hasManualSaveFailed ? 'notSaved' : 'waiting');
    if (hasManualSaveFailed) {
      showSnackbarSaveErrorIfNeeded(savingParams);
    }
  }

  return didSaveStatus;
};
