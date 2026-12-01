import { useFitView, useStore } from '@workflowbuilder/sdk';
import { useEffect, useRef } from 'react';

import { useExecutionStore } from '../stores/use-execution-store';

type PanelsBeforeRun = { isPaletteOpen: boolean; isPropertiesPanelOpen: boolean };

/**
 * A run collapses the node library and the properties panel once, when it starts, and fits the diagram into the room
 * they leave; Reset brings back only a panel still collapsed, so what the person opened during the run stays open,
 * and fits the diagram again. The selection stays as it is; selecting something else until Reset opens the properties
 * panel again.
 */
export function useRunFitsCanvas() {
  const executionId = useExecutionStore((state) => state.executionId);
  const selection = useStore((state) => [...state.selectedNodesIds, ...state.selectedEdgesIds].join(','));
  const fitView = useFitView();
  const beforeRunRef = useRef<PanelsBeforeRun | undefined>(undefined);
  const shownRunRef = useRef<string | undefined>(undefined);
  const shownSelectionRef = useRef(selection);

  useEffect(() => {
    const { isPaletteOpen, isPropertiesPanelOpen, setPaletteOpen, setPropertiesPanelOpen } = useStore.getState();

    if (executionId === undefined) {
      const before = beforeRunRef.current;
      if (!before) return;
      beforeRunRef.current = undefined;
      if (!isPaletteOpen) setPaletteOpen(before.isPaletteOpen);
      if (!isPropertiesPanelOpen) setPropertiesPanelOpen(before.isPropertiesPanelOpen);
      return;
    }

    // Kept from the first run: a second Run before Reset would remember the panels already collapsed.
    beforeRunRef.current ??= { isPaletteOpen, isPropertiesPanelOpen };
    setPaletteOpen(false);
    setPropertiesPanelOpen(false);
  }, [executionId]);

  // After the effect above, so the fit measures the canvas the panels leave, on Run and on Reset. The callback changes
  // with the React Flow instance, which a run opened from its address can wait for.
  useEffect(() => {
    if (executionId !== undefined || shownRunRef.current !== undefined) fitView();
    shownRunRef.current = executionId;
  }, [executionId, fitView]);

  // Keyed on the selection alone, so a run start, which keeps the selection, does not undo the collapse.
  useEffect(() => {
    if (selection === shownSelectionRef.current) return;
    shownSelectionRef.current = selection;
    if (selection && useExecutionStore.getState().executionId !== undefined) {
      useStore.getState().setPropertiesPanelOpen(true);
    }
  }, [selection]);
}
