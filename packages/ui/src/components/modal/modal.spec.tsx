import { act, useState } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Modal } from './modal';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Harness({ withClose }: { withClose: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal
        open={open}
        title="Focus"
        onClose={withClose ? () => setOpen(false) : undefined}
        footer={<button onClick={() => setOpen(false)}>OK</button>}
      >
        <input aria-label="Name" />
      </Modal>
    </>
  );
}

function element(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('button, input')].find(
    (candidate) => candidate.textContent === name || candidate.getAttribute('aria-label') === name,
  );
  if (!found) {
    throw new Error(`No element named "${name}"`);
  }
  return found;
}

async function waitUntil(condition: () => boolean) {
  for (let round = 0; round < 25 && !condition(); round++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

async function openModal(withClose: boolean) {
  act(() => root.render(<Harness withClose={withClose} />));
  // A mouse click focuses the button first; a programmatic click() does not.
  act(() => {
    element('Open').focus();
    element('Open').click();
  });
  await waitUntil(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false);
}

// jsdom does not move focus on a Tab keydown, so this follows the browser's sequential order by hand.
async function pressTab({ shift = false } = {}) {
  const tabbables = [...document.querySelectorAll<HTMLElement>('*')].filter(
    (candidate) => candidate.tabIndex >= 0 && !candidate.matches(':disabled') && !candidate.closest('[inert]'),
  );
  const from = document.activeElement as HTMLElement;
  const next = tabbables[tabbables.indexOf(from) + (shift ? -1 : 1)];
  act(() => next.focus());
  await waitUntil(() => document.activeElement !== next);
}

describe('Modal focus by default', () => {
  it('with onClose, focus lands on the Close button on open', async () => {
    await openModal(true);

    expect(document.activeElement).toBe(element('Close'));
  });

  it('without onClose, focus lands on the first tabbable element in the body on open', async () => {
    await openModal(false);

    expect(document.activeElement).toBe(element('Name'));
  });

  it('Tab from the last element in the modal moves focus to the first one', async () => {
    await openModal(true);
    act(() => element('OK').focus());

    await pressTab();

    expect(document.activeElement).toBe(element('Close'));
  });

  it('Shift+Tab from the first element in the modal moves focus to the last one', async () => {
    await openModal(true);
    act(() => element('Close').focus());

    await pressTab({ shift: true });

    expect(document.activeElement).toBe(element('OK'));
  });

  it('closing the modal returns focus to the element that opened it', async () => {
    await openModal(true);
    const opener = element('Open');

    act(() => element('OK').click());
    await waitUntil(() => document.activeElement === opener);

    expect(document.activeElement).toBe(opener);
  });
});
