import { type RefObject, useEffect } from 'react';

import { useOptionalSdkRoot } from '../../workflow-builder-root/sdk-root';

const HEADER_BOTTOM_VARIABLE = '--wb-public-editor-header-bottom';

export function useEditorHeaderBottom(headerRef: RefObject<HTMLElement | null>): void {
  const rootRef = useOptionalSdkRoot();

  useEffect(() => {
    const root = rootRef?.current;
    const header = headerRef.current;

    if (!root || !header || typeof ResizeObserver === 'undefined') {
      return;
    }

    const measure = () => {
      const rect = header.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        root.style.removeProperty(HEADER_BOTTOM_VARIABLE);
        return;
      }
      const bottom = rect.bottom - root.getBoundingClientRect().top;
      root.style.setProperty(HEADER_BOTTOM_VARIABLE, `${Math.round(bottom)}px`);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(root);

    return () => {
      observer.disconnect();
      root.style.removeProperty(HEADER_BOTTOM_VARIABLE);
    };
  }, [rootRef, headerRef]);
}
