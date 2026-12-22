import xIcon from '@iconify-icons/ph/x';
import { Icon } from '@ui/components/icon';
import clsx from 'clsx';
import { HTMLAttributes, ReactNode, forwardRef } from 'react';

import styles from './chip.module.css';

export type ChipProps = {
  label: string;
  /**
   * @default 'solid'
   */
  variant?: ChipVariant;
  /**
   * @default 'm'
   */
  size?: ChipSize;
  prefixIcon?: ReactNode;
  /**
   * When set, a close affordance is rendered and invokes this callback.
   */
  onClose?: () => void;
  /**
   * Accessible name of the close affordance.
   * @default `Remove ${label}`
   */
  closeLabel?: string;
} & HTMLAttributes<HTMLSpanElement>;

/**
 * Visual style of a `Chip`: filled (`solid`) or bordered (`outline`).
 *
 * @category Chip
 */
export type ChipVariant = 'solid' | 'outline';
/**
 * @category Chip
 */
export type ChipSize = 's' | 'm' | 'l' | 'xl';

/**
 * A small label. Colour it through `--wb-public-chip-*` variables, on `.workflow-builder-root`, an element inside it or one instance.
 *
 * @category Chip
 */
export const Chip = forwardRef<HTMLSpanElement, ChipProps>(
  ({ label, variant = 'solid', size = 'm', prefixIcon, onClose, closeLabel, className, ...rest }, ref) => {
    return (
      <span ref={ref} {...rest} className={clsx(styles['chip'], styles[variant], styles[size], className)}>
        {prefixIcon && <span className={styles['icon']}>{prefixIcon}</span>}
        <span className="wb-text-label-s">{label}</span>
        {onClose && (
          <button
            type="button"
            className={styles['close']}
            aria-label={closeLabel ?? `Remove ${label}`}
            onClick={onClose}
          >
            <Icon icon={xIcon} />
          </button>
        )}
      </span>
    );
  },
);
