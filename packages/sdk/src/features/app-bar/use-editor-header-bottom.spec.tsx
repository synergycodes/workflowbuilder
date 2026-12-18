import { render } from '@testing-library/react';
import { act, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SdkRootProvider } from '../../workflow-builder-root/sdk-root';
import { WorkflowBuilderRoot } from '../../workflow-builder-root/workflow-builder-root';
import '../i18n/index';
import { AppBarContainer } from './app-bar-container';
import { useEditorHeaderBottom } from './use-editor-header-bottom';

const VARIABLE = '--wb-public-editor-header-bottom';

function Header() {
  const ref = useRef<HTMLDivElement>(null);
  useEditorHeaderBottom(ref);
  return <div ref={ref} data-testid="header" />;
}

function Editor({ hasHeader = true }: { hasHeader?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rootRef} data-testid="root">
      <SdkRootProvider value={rootRef}>{hasHeader && <Header />}</SdkRootProvider>
    </div>
  );
}

describe('useEditorHeaderBottom', () => {
  const tops: Record<string, number> = {};
  const bottoms: Record<string, number> = {};
  const hidden = new Set<string>();
  let onResize: ResizeObserverCallback | undefined;
  let observed: Element[] = [];

  beforeEach(() => {
    tops.root = 100;
    bottoms.header = 170;
    hidden.clear();
    onResize = undefined;
    observed = [];
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.dataset.testid ?? '';
      if (hidden.has(id)) return { top: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
      return { top: tops[id] ?? 0, bottom: bottoms[id] ?? 0, width: 100, height: 70 } as DOMRect;
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          onResize = callback;
        }
        observe(element: Element) {
          observed.push(element);
        }
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writes the header bottom, measured from the top of the Root', () => {
    const view = render(<Editor />);

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('70px');
  });

  it('watches the header and the Root for size changes', () => {
    const view = render(<Editor />);

    expect(observed).toEqual([view.getByTestId('header'), view.getByTestId('root')]);
  });

  it('updates it when the header resizes', () => {
    const view = render(<Editor />);

    bottoms.header = 206;
    act(() => onResize?.([], {} as ResizeObserver));

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('106px');
  });

  it('removes it when the header unmounts', () => {
    const view = render(<Editor />);

    view.rerender(<Editor hasHeader={false} />);

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('');
  });

  it('removes it while the header measures 0×0', () => {
    hidden.add('header');

    const view = render(<Editor />);

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('');
  });

  it('writes it again once a hidden header gets a size', () => {
    hidden.add('header');
    const view = render(<Editor />);

    hidden.delete('header');
    act(() => onResize?.([], {} as ResizeObserver));

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('70px');
  });

  it('the editor header under a Root sets it', () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({
      top: 0,
      bottom: 70,
      width: 100,
      height: 70,
    } as DOMRect);

    const view = render(
      <WorkflowBuilderRoot>
        <AppBarContainer />
      </WorkflowBuilderRoot>,
    );

    const root = view.container.querySelector<HTMLElement>('[data-wb-theme]');
    expect(root?.style.getPropertyValue(VARIABLE)).toBe('70px');
  });

  it('does nothing without ResizeObserver', () => {
    Reflect.deleteProperty(globalThis, 'ResizeObserver');

    const view = render(<Editor />);

    expect(view.getByTestId('root').style.getPropertyValue(VARIABLE)).toBe('');
  });
});
