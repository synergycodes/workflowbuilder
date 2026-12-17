import { act, render } from '@testing-library/react';
import { ReactFlowProvider, type ReactFlowState, useStoreApi } from '@xyflow/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand';

import { resetWorkflowStore, useStore } from '../../store/store';
import { CanvasZoomSync } from './canvas-zoom-sync';

beforeEach(() => {
  resetWorkflowStore();
});

describe('CanvasZoomSync', () => {
  it('writes the canvas zoom to the editor store as it changes', () => {
    let flow: StoreApi<ReactFlowState> | undefined;
    function CaptureFlow() {
      flow = useStoreApi() as unknown as StoreApi<ReactFlowState>;
      return null;
    }
    render(
      <ReactFlowProvider>
        <CaptureFlow />
        <CanvasZoomSync />
      </ReactFlowProvider>,
    );

    act(() => flow!.setState({ transform: [0, 0, 1.5] }));

    expect(useStore.getState().canvasZoom).toBe(1.5);
  });
});
