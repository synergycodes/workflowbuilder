import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setCustomPaletteNodes } from '../../data/palette';
import type { PaletteItem } from '../../node/common';
import { loadNodeDefinitions } from '../../store/slices/palette/actions';
import { resetWorkflowStore, useStore } from '../../store/store';
import { dataFormat } from '../../utils/consts';
import '../i18n/index';
import { renderInRoot } from '../ui-extensions/test-utils';
import { PaletteContainer } from './palette-container';

vi.mock('../../utils/browser', () => ({ isSafari: true, isChrome: false, isOpera: false, isFirefox: false }));

vi.mock('./node-preview-container', () => ({
  NodePreviewContainer: ({ type }: { type: string }) => <span>{type}</span>,
}));

let zoom = 1;

function item(type: string) {
  return screen
    .getAllByText(type)
    .find((element) => element.closest('[draggable]'))!
    .closest('[draggable]')!;
}

function preview() {
  return document.querySelector<HTMLElement>('[style*="scale"]');
}

function startDrag(element: Element) {
  const drag: { imageText?: string; imageScale?: string; data?: string } = {};
  fireEvent.dragStart(element, {
    dataTransfer: {
      setDragImage: (image: HTMLElement) => {
        drag.imageText = image.textContent ?? undefined;
        drag.imageScale = image.querySelector<HTMLElement>('[style*="scale"]')?.style.scale;
      },
      setData: (format: string, data: string) => {
        if (format === dataFormat) drag.data = data;
      },
    },
  });
  fireEvent.dragEnd(element);
  return drag;
}

beforeEach(() => {
  setCustomPaletteNodes([
    { type: 'alpha', label: 'Alpha' },
    { type: 'beta', label: 'Beta' },
  ] as unknown as PaletteItem[]);
  resetWorkflowStore();
  loadNodeDefinitions();
  zoom = 1;
  useStore.setState({
    isPaletteOpen: true,
    reactFlowInstance: { getZoom: () => zoom } as never,
  });
});

afterEach(() => {
  setCustomPaletteNodes(null);
  resetWorkflowStore();
});

describe('palette drag and drop', () => {
  it('prepares the next item and the current zoom on mousedown when Safari skips pointerdown', () => {
    renderInRoot(<PaletteContainer />);
    fireEvent.pointerDown(item('alpha'));
    fireEvent.mouseDown(item('alpha'));
    startDrag(item('alpha'));

    zoom = 0.8;
    fireEvent.mouseDown(item('beta'));

    expect(preview()?.textContent).toBe('beta');
    expect(preview()?.style.scale).toBe('0.8');

    const drag = startDrag(item('beta'));
    expect(drag.data).toBe(JSON.stringify({ type: 'beta' }));
    expect(drag.imageText).toBe('beta');
    expect(drag.imageScale).toBe('0.8');
  });

  it('drags the item it starts on when no press preceded the drag', () => {
    renderInRoot(<PaletteContainer />);
    fireEvent.mouseDown(item('alpha'));
    startDrag(item('alpha'));

    const drag = startDrag(item('beta'));

    expect(drag.data).toBe(JSON.stringify({ type: 'beta' }));
    expect(drag.imageText).toBe('beta');
  });
});
