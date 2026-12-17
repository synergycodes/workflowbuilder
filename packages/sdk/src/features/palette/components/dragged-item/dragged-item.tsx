import { usePortalContainer } from '@workflowbuilder/ui';
import { type PropsWithChildren, forwardRef, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import styles from './dragged-item.module.css';

import { isChrome, isFirefox, isOpera, isSafari } from '../../../../utils/browser';

type DraggedItemProps = {
  zoom: number;
};

const isWebKitSafari = isSafari && !isOpera && !isChrome;

export const DraggedItem = forwardRef<HTMLDivElement, PropsWithChildren<DraggedItemProps>>(
  ({ children, zoom }: PropsWithChildren<DraggedItemProps>, ref) => {
    const portal = usePortalContainer();
    const scaledRef = useRef<HTMLDivElement>(null);

    // Safari crops the drag image to the untransformed box, so the box takes the scaled size.
    useLayoutEffect(() => {
      const scaled = scaledRef.current;
      const box = scaled?.parentElement;
      if (!scaled || !box) return;
      box.style.width = `${scaled.offsetWidth * zoom}px`;
      box.style.height = `${scaled.offsetHeight * zoom}px`;
    });

    // `null` is the Root without a DOM (server rendering); `undefined` (no provider) means <body>.
    if (portal === null) return null;

    if (isWebKitSafari) {
      return createPortal(
        <div ref={ref} className={`${styles['container']} workflow-builder-root`}>
          <div ref={scaledRef} className={styles['scaled']} style={{ scale: `${zoom}` }}>
            {children}
          </div>
        </div>,
        portal ?? document.body,
      );
    }

    return createPortal(
      <div
        ref={ref}
        className={`${styles['container']} workflow-builder-root`}
        style={isFirefox ? { scale: `${zoom}` } : { zoom: `${zoom}` }}
      >
        {children}
      </div>,
      portal ?? document.body,
    );
  },
);
