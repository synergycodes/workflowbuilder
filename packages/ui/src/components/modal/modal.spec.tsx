import type { DialogPopupProps } from '@base-ui/react/dialog';
import { act, useRef, useState } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';

import { Modal, type ModalProps } from './modal';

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

type FocusTarget = 'field' | 'dialog';

function Harness({ withClose, focus }: { withClose: boolean; focus?: FocusTarget }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const initialFocus = focus && { field: fieldRef, dialog: dialogRef }[focus];
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal
        ref={dialogRef}
        open={open}
        title="Focus"
        onClose={withClose ? () => setOpen(false) : undefined}
        initialFocus={initialFocus}
        footer={<button onClick={() => setOpen(false)}>OK</button>}
      >
        <input ref={fieldRef} aria-label="Name" />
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

async function openModal(withClose: boolean, focus?: FocusTarget) {
  act(() => root.render(<Harness withClose={withClose} focus={focus} />));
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

describe('Modal initialFocus', () => {
  it('a ref to a field focuses that field on open, not the Close button', async () => {
    await openModal(true, 'field');

    expect(document.activeElement).toBe(element('Name'));
  });

  it('the ref passed to the modal itself focuses the dialog on open', async () => {
    await openModal(true, 'dialog');

    expect(document.activeElement).toBe(document.querySelector('[role="dialog"]'));
  });

  it('keeps focus inside while open and returns it to the opener on close', async () => {
    await openModal(true, 'field');
    const opener = element('Open');

    act(() => element('OK').focus());
    await pressTab();
    expect(document.activeElement).toBe(element('Close'));

    await pressTab({ shift: true });
    expect(document.activeElement).toBe(element('OK'));

    act(() => element('OK').click());
    await waitUntil(() => document.activeElement === opener);
    expect(document.activeElement).toBe(opener);
  });

  it("accepts exactly what Base UI's Dialog.Popup accepts", () => {
    expectTypeOf<ModalProps['initialFocus']>().toEqualTypeOf<DialogPopupProps['initialFocus']>();
  });
});
