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

type HarnessOptions = {
  withClose?: boolean;
  focus?: 'field' | 'dialog';
  initialFocus?: ModalProps['initialFocus'];
};

function Harness({ withClose = true, focus, initialFocus: explicitInitialFocus }: HarnessOptions) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const initialFocus = focus ? { field: fieldRef, dialog: dialogRef }[focus] : explicitInitialFocus;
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

function clickOpen(options: HarnessOptions) {
  act(() => root.render(<Harness {...options} />));
  // A mouse click focuses the button first; a programmatic click() does not.
  act(() => {
    element('Open').focus();
    element('Open').click();
  });
}

async function openModal(options: HarnessOptions = {}) {
  clickOpen(options);
  await waitUntil(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false);
}

// For modals that keep focus outside: there is no focus change to wait for, so wait out the window in which it would move.
async function openModalKeepingFocus(options: HarnessOptions) {
  clickOpen(options);
  await waitUntil(() => document.querySelector('[role="dialog"]') !== null);
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
}

// jsdom does not move focus on a Tab keydown, so this follows the browser's sequential order by hand.
async function pressTab({ shift = false } = {}) {
  const tabbables = [...document.querySelectorAll<HTMLElement>('*')].filter(
    (candidate) => candidate.tabIndex >= 0 && !candidate.matches(':disabled') && !candidate.closest('[inert]'),
  );
  const from = document.activeElement as HTMLElement;
  // Position in the tree, not in the list: focus can sit on the dialog itself, which is not tabbable.
  const before = tabbables.filter(
    (candidate) => from.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_PRECEDING,
  );
  const next = shift
    ? before.at(-1)
    : tabbables.find((candidate) => from.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (!next) {
    throw new Error(`No tabbable element ${shift ? 'before' : 'after'} the focused one`);
  }
  act(() => next.focus());
  await waitUntil(() => document.activeElement !== next);
}

// A Tab row proves a wrap only while Close and OK are the ends of the modal's tab order.
function expectCloseFirstAndOkLast() {
  const inside = [...(document.querySelector('[role="dialog"]')?.querySelectorAll<HTMLElement>('button, input') ?? [])];
  expect(inside.at(0)).toBe(element('Close'));
  expect(inside.at(-1)).toBe(element('OK'));
}

describe('Modal focus by default', () => {
  it('with onClose, focus lands on the Close button on open', async () => {
    await openModal();

    expect(document.activeElement).toBe(element('Close'));
  });

  it('without onClose, focus lands on the first tabbable element in the body on open', async () => {
    await openModal({ withClose: false });

    expect(document.activeElement).toBe(element('Name'));
  });

  it('Tab from the last element in the modal moves focus to the first one', async () => {
    await openModal();
    expectCloseFirstAndOkLast();
    act(() => element('OK').focus());

    await pressTab();

    expect(document.activeElement).toBe(element('Close'));
  });

  it('Shift+Tab from the first element in the modal moves focus to the last one', async () => {
    await openModal();
    expectCloseFirstAndOkLast();
    act(() => element('Close').focus());

    await pressTab({ shift: true });

    expect(document.activeElement).toBe(element('OK'));
  });

  it('closing the modal returns focus to the element that opened it', async () => {
    await openModal();
    const opener = element('Open');

    act(() => element('OK').click());
    await waitUntil(() => document.activeElement === opener);

    expect(document.activeElement).toBe(opener);
  });

  it('closing with Escape returns focus to the element that opened it', async () => {
    await openModal();
    const opener = element('Open');

    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await waitUntil(() => document.activeElement === opener);

    expect(document.activeElement).toBe(opener);
  });
});

describe('Modal initialFocus', () => {
  it('a ref to a field focuses that field on open, not the Close button', async () => {
    await openModal({ focus: 'field' });

    expect(document.activeElement).toBe(element('Name'));
  });

  it('the ref passed to the modal itself focuses the dialog on open', async () => {
    await openModal({ focus: 'dialog' });

    expect(document.activeElement).toBe(document.querySelector('[role="dialog"]'));
  });

  it('Tab and Shift+Tab from the focused dialog stay inside the modal', async () => {
    await openModal({ focus: 'dialog' });
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expectCloseFirstAndOkLast();

    await pressTab();
    expect(document.activeElement).toBe(element('Close'));

    act(() => dialog?.focus());
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(element('OK'));
  });

  it('keeps focus inside while open and returns it to the opener on close', async () => {
    await openModal({ focus: 'field' });
    const opener = element('Open');
    expect(document.activeElement).toBe(element('Name'));
    expectCloseFirstAndOkLast();

    act(() => element('OK').focus());
    await pressTab();
    expect(document.activeElement).toBe(element('Close'));

    await pressTab({ shift: true });
    expect(document.activeElement).toBe(element('OK'));

    act(() => element('OK').click());
    await waitUntil(() => document.activeElement === opener);
    expect(document.activeElement).toBe(opener);
  });

  it('false leaves focus on the opener, outside the modal', async () => {
    await openModalKeepingFocus({ initialFocus: false });

    expect(document.activeElement).toBe(element('Open'));
  });

  it('false leaves Tab free until it reaches the modal, which then keeps it inside', async () => {
    await openModalKeepingFocus({ initialFocus: false });
    expectCloseFirstAndOkLast();

    await pressTab();
    expect(document.activeElement).toBe(element('OK'));

    await pressTab();
    expect(document.activeElement).toBe(element('Close'));
  });

  it('a ref that is still empty on open falls back to the default', async () => {
    await openModal({ initialFocus: { current: null } });

    expect(document.activeElement).toBe(element('Close'));
  });

  it("a function always receives '', because Modal opens through `open`, not a Base UI trigger", async () => {
    const openTypes: string[] = [];

    await openModal({
      initialFocus: (openType) => {
        openTypes.push(openType);
        return true;
      },
    });

    expect(openTypes.length).toBeGreaterThan(0);
    expect(new Set(openTypes)).toEqual(new Set(['']));
    expect(document.activeElement).toBe(element('Close'));
  });

  it('a function returning undefined leaves focus on the opener, like false', async () => {
    await openModalKeepingFocus({ initialFocus: () => {} });

    expect(document.activeElement).toBe(element('Open'));
  });

  it("accepts exactly what Base UI's Dialog.Popup accepts", () => {
    expectTypeOf<ModalProps['initialFocus']>().toEqualTypeOf<DialogPopupProps['initialFocus']>();
  });
});
