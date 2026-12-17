import { Dialog } from '@base-ui/react/dialog';
import xIcon from '@iconify-icons/ph/x';
import { NavButton } from '@ui/components/button/nav-button/nav-button';
import { Icon } from '@ui/components/icon';
import { usePortalContainer } from '@ui/shared/portal-container/portal-container';
import type { WithIcon } from '@ui/shared/types/with-icon';
import clsx from 'clsx';
import { type ReactNode, forwardRef } from 'react';

import styles from './modal.module.css';

import type { ModalFooterVariant } from './types';

export type ModalProps = React.DetailedHTMLProps<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement> &
  // Plain WithIcon, not Partial<WithIcon>: `icon` is already optional there, and
  // the generator's collectProps doesn't unwrap mapped types - Partial would
  // silently drop `icon` from the docs Props table.
  WithIcon & {
    /**
     * Title displayed in the modal header
     */
    title: string;
    /**
     * Optional subtitle displayed below the title
     */
    subtitle?: string;
    /**
     * Content to be displayed in the modal body
     */
    children?: ReactNode;
    /**
     * Content to be displayed in the modal footer
     */
    footer?: ReactNode;
    /**
     * Size of the modal
     * @default 'm'
     */
    size?: 'm' | 'l';
    /**
     * Variant of the footer styling
     * @default 'integrated'
     */
    footerVariant?: ModalFooterVariant;
    /**
     * Controls the visibility of the modal
     */
    open: boolean;
    /**
     * Callback function called when the modal is closed
     */
    onClose?: () => void;
    /**
     * Accessible label for the close button
     * @default 'Close'
     */
    closeLabel?: string;
    // Restated so the Props table shows the union, not an indexed type; the spec pins them equal.
    /**
     * Element focused when the modal opens: a ref to a focusable element inside the modal.
     * `true` focuses the first tabbable element, or the dialog itself when it has none;
     * an empty ref falls back to it. `false` leaves focus outside the modal, on a page hidden
     * from screen readers, so move it in yourself. Passed to Base UI's `Dialog.Popup`.
     * A function always receives `''`: Modal opens through `open`, not a Base UI trigger.
     * Returning `undefined` from it leaves focus where it is, like `false`.
     * @default true
     */
    initialFocus?:
      | boolean
      | React.RefObject<HTMLElement | null>
      | ((openType: 'mouse' | 'touch' | 'pen' | 'keyboard' | '') => boolean | HTMLElement | null | void);
  };

/**
 * A modal dialog component that appears on top of the main content,
 */
export const Modal = forwardRef<HTMLDivElement, ModalProps>(
  (
    {
      icon,
      title,
      subtitle,
      children,
      footer,
      size = 'm',
      footerVariant = 'integrated',
      open,
      onClose,
      closeLabel = 'Close',
      className,
      ...rest
    },
    ref,
  ) => {
    const portalContainer = usePortalContainer();

    return (
      <Dialog.Root
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            onClose?.();
          }
        }}
      >
        <Dialog.Portal container={portalContainer}>
          <Dialog.Backdrop className={styles['backdrop']} />
          {/* The popup is the dialog window itself, not a full-screen wrapper:
              Base UI closes on a press outside the popup, and a wrapper
              covering the viewport would swallow every backdrop click. */}
          <Dialog.Popup className={clsx(styles['modal'], styles[size], className)} ref={ref} {...rest}>
            <div className={styles['header']}>
              <div className={styles['title-wrapper']}>
                {icon && <div className={styles['icon']}>{icon}</div>}
                <div className={styles['title-container']}>
                  <Dialog.Title className={clsx(styles['title'], 'wb-text-title-l-emphasized')} render={<span />}>
                    {title}
                  </Dialog.Title>
                  {subtitle && (
                    <Dialog.Description className={clsx(styles['description'], 'wb-text-label-s')} render={<span />}>
                      {subtitle}
                    </Dialog.Description>
                  )}
                </div>
              </div>
              {onClose && <NavButton aria-label={closeLabel} onClick={onClose} prefixIcon={<Icon icon={xIcon} />} />}
            </div>

            {children && <div className={styles['content']}>{children}</div>}

            {footer && <div className={clsx(styles['footer'], styles[footerVariant])}>{footer}</div>}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    );
  },
);
