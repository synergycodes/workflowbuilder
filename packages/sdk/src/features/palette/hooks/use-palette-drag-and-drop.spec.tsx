import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetWorkflowStore, useStore } from '../../../store/store';
import { dataFormat } from '../../../utils/consts';
import { usePaletteDragAndDrop } from './use-palette-drag-and-drop';

function dragEvent() {
  const setData = vi.fn();
  const event = { dataTransfer: { setData, setDragImage: vi.fn() }, preventDefault: vi.fn() };
  return { event: event as unknown as DragEvent, setData };
}

beforeEach(() => {
  resetWorkflowStore();
});

describe('usePaletteDragAndDrop', () => {
  it('drags the item it starts on when no pointerdown preceded the drag', () => {
    const { result } = renderHook(() => usePaletteDragAndDrop(true));
    act(() => result.current.onPointerDown('first'));

    const { event, setData } = dragEvent();
    act(() => result.current.onDragStart(event, 'second'));

    expect(setData).toHaveBeenCalledWith(dataFormat, JSON.stringify({ type: 'second' }));
    expect(useStore.getState().draggedItem).toEqual({ type: 'second' });
  });

  it('scales the drag preview with the canvas zoom before any drag starts', () => {
    const { result } = renderHook(() => usePaletteDragAndDrop(true));

    act(() => useStore.getState().setCanvasZoom(1.5));

    expect(result.current.zoom).toBe(1.5);
  });

  it('cancels the drag when dragging is off', () => {
    const { result } = renderHook(() => usePaletteDragAndDrop(false));

    const { event, setData } = dragEvent();
    result.current.onDragStart(event, 'second');

    expect(event.preventDefault).toHaveBeenCalled();
    expect(setData).not.toHaveBeenCalled();
  });
});
