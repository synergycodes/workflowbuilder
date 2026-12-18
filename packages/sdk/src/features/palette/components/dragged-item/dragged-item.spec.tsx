import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DraggedItem } from './dragged-item';

vi.mock('../../../../utils/browser', () => ({ isSafari: true, isChrome: false, isOpera: false, isFirefox: false }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DraggedItem in Safari', () => {
  it('sizes the drag image box to the scaled preview, so Safari does not crop it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(258);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80);

    render(
      <DraggedItem zoom={2}>
        <span>node</span>
      </DraggedItem>,
    );

    const preview = document.body.querySelector('span')!.parentElement!;
    const box = preview.parentElement!;
    expect(preview.style.scale).toBe('2');
    expect(box.style.scale).toBe('');
    expect(box.style.width).toBe('516px');
    expect(box.style.height).toBe('160px');
  });
});
