import type { Locator, Page } from '@playwright/test';

type Point = { x: number; y: number };

/** Draws a pointer that follows the mouse, with a ring on press: headless video and screencast frames have none. */
export async function showCursor(page: Page) {
  await page.addInitScript(() => {
    const install = () => {
      const cursor = document.createElement('div');
      cursor.innerHTML =
        '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l16 10-7 1.5L9.5 21z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
      Object.assign(cursor.style, {
        position: 'fixed',
        left: '-40px',
        top: '-40px',
        zIndex: '2147483647',
        pointerEvents: 'none',
        transform: 'translate(-4px, -2px)',
      });
      const ring = document.createElement('div');
      Object.assign(ring.style, {
        position: 'fixed',
        width: '28px',
        height: '28px',
        margin: '-14px 0 0 -14px',
        borderRadius: '50%',
        background: 'rgba(99, 102, 241, 0.35)',
        zIndex: '2147483646',
        pointerEvents: 'none',
        opacity: '0',
        transition: 'opacity 120ms',
      });
      document.documentElement.append(ring, cursor);
      const place = (event: MouseEvent) => {
        // The last dragover of a drop can report 0, 0.
        if (event.clientX === 0 && event.clientY === 0) return;
        for (const element of [cursor, ring]) {
          element.style.left = `${event.clientX}px`;
          element.style.top = `${event.clientY}px`;
        }
      };
      // An HTML5 drag (the palette) fires dragover instead of mousemove.
      for (const type of ['mousemove', 'dragover']) {
        globalThis.addEventListener(type, (event) => place(event as MouseEvent), true);
      }
      globalThis.addEventListener('mousedown', () => (ring.style.opacity = '1'), true);
      for (const type of ['mouseup', 'drop', 'dragend']) {
        globalThis.addEventListener(type, () => (ring.style.opacity = '0'), true);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
  });
}

/** Mouse moves that glide instead of jumping, so the viewer can follow them. */
export function glidingMouse(page: Page) {
  let at: Point = { x: 640, y: 360 };

  async function moveTo(to: Point) {
    const from = at;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    // Playwright's own `steps` fire back to back, so the glide is paced by the clock: 120-260 ms, eased.
    const duration = Math.min(260, Math.max(120, distance * 0.35));
    const start = Date.now();
    for (let t = 0; t < 1; ) {
      t = Math.min(1, (Date.now() - start) / duration);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      await page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
      await page.waitForTimeout(8);
    }
    at = to;
  }

  async function centerOf(target: Locator): Promise<Point> {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error('The element is not visible.');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  return {
    moveTo,
    centerOf,
    async click(target: Locator) {
      await moveTo(await centerOf(target));
      await page.mouse.down();
      await page.mouse.up();
    },
    async drag(from: Point, to: Point) {
      await moveTo(from);
      await page.mouse.down();
      await moveTo(to);
      await page.mouse.up();
    },
  };
}
