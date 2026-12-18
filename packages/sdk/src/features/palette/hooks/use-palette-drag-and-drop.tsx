import { type DragEvent, useRef } from 'react';
import { flushSync } from 'react-dom';

import { useStore } from '../../../store/store';
import { dataFormat } from '../../../utils/consts';

export function usePaletteDragAndDrop(canDrag: boolean) {
  const setDraggedItem = useStore((state) => state.setDraggedItem);
  const draggedItem = useStore((state) => state.draggedItem);
  const zoom = useStore((state) => state.reactFlowInstance?.getZoom() || 1);

  const ref = useRef<HTMLDivElement>(null);

  function onPointerDown(type: string) {
    if (canDrag) {
      setDraggedItem({ type });
    }
  }

  function onDragStart(event: DragEvent, type: string) {
    if (!canDrag) {
      return event.preventDefault();
    }
    if (draggedItem?.type !== type) {
      flushSync(() => setDraggedItem({ type }));
    }
    event.dataTransfer.setDragImage(ref.current as Element, 0, 0);
    event.dataTransfer.setData(dataFormat, JSON.stringify({ type }));
  }

  return {
    draggedItem,
    zoom,
    ref,
    onPointerDown,
    onDragStart,
  };
}
