import type { Locator, Page } from '@playwright/test';

export type Viewport = { x: number; y: number; zoom: number };
export type Rect = { x: number; y: number; width: number; height: number };

/** The canvas transform: `x`, `y` in pixels of the canvas element, `zoom` as a scale. */
export async function viewport(page: Page): Promise<Viewport> {
  return page.locator('.react-flow__viewport').evaluate((element) => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
}

async function canvasBox(page: Page): Promise<Rect> {
  const box = await page.locator('.react-flow__renderer').boundingBox();
  if (!box) throw new Error('The canvas is not visible.');
  return box;
}

/** Where an element sits in diagram coordinates, so it can be framed after the view has moved. */
export async function flowRect(page: Page, target: Locator): Promise<Rect> {
  const [box, canvas, view] = await Promise.all([target.boundingBox(), canvasBox(page), viewport(page)]);
  if (!box) throw new Error('The element is not visible.');
  return {
    x: (box.x - canvas.x - view.x) / view.zoom,
    y: (box.y - canvas.y - view.y) / view.zoom,
    width: box.width / view.zoom,
    height: box.height / view.zoom,
  };
}

/** A point of the diagram in page coordinates. */
export async function toScreen(page: Page, point: { x: number; y: number }) {
  const [canvas, view] = await Promise.all([canvasBox(page), viewport(page)]);
  return { x: canvas.x + view.x + point.x * view.zoom, y: canvas.y + view.y + point.y * view.zoom };
}

/** Steps a camera move takes per second; each step is followed by `onFrame`. */
export const CAMERA_FPS = 30;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * Glides the view to a transform with ctrl+wheel events on the canvas, the way a trackpad pinch zooms it, one step
 * per frame, and calls `onFrame` once each step is painted.
 * A zoom keeps one point fixed, so a move that changes zoom and position at once is one pinch about the right point.
 */
export async function moveCamera(page: Page, to: Viewport, ms: number, onFrame: () => Promise<void>) {
  for (const duration of [ms, 0, 0]) {
    const from = await viewport(page);
    const scale = to.zoom / from.zoom;
    if (Math.abs(scale - 1) < 0.005) return;
    const canvas = await canvasBox(page);
    const fixed = {
      x: canvas.x + (to.x - scale * from.x) / (1 - scale),
      y: canvas.y + (to.y - scale * from.y) / (1 - scale),
    };
    const steps = Math.max(1, Math.round((duration / 1000) * CAMERA_FPS));
    // React Flow zooms by 2^(-deltaY * 0.002) per pinch event off macOS.
    const deltas = Array.from(
      { length: steps },
      (_, index) => (-Math.log2(scale) * (ease((index + 1) / steps) - ease(index / steps))) / 0.002,
    );
    for (const deltaY of deltas) {
      await page.locator('.react-flow__pane').evaluate(
        async (pane, { deltaY, fixed }) => {
          const init = { deltaY, ctrlKey: true, clientX: fixed.x, clientY: fixed.y, bubbles: true, cancelable: true };
          pane.dispatchEvent(new WheelEvent('wheel', init));
          // React Flow renders the new transform on the next frame; the second one has it painted.
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
        },
        { deltaY, fixed },
      );
      await onFrame();
    }
  }
}

/** The transform that fits diagram rectangles into an area of the page. */
export async function framing(page: Page, rects: Rect[], area: Rect): Promise<Viewport> {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  const zoom = Math.min(area.width / (right - left), area.height / (bottom - top));
  const canvas = await canvasBox(page);
  return {
    zoom,
    x: area.x - canvas.x + (area.width - (right - left) * zoom) / 2 - left * zoom,
    y: area.y - canvas.y + (area.height - (bottom - top) * zoom) / 2 - top * zoom,
  };
}
