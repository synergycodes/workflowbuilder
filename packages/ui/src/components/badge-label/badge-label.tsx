import clsx from 'clsx';
import { HTMLAttributes, ReactNode, forwardRef } from 'react';

import styles from './badge-label.module.css';

export type BadgeLabelProps = {
  label: ReactNode;
  /**
   * @default 'm'
   */
  size?: BadgeLabelSize;
  /**
   * @default 'default'
   */
  variant?: BadgeLabelVariant;
  /**
   * Optional glyph before the label, rendered decorative (`aria-hidden`).
   */
  icon?: ReactNode;
} & HTMLAttributes<HTMLSpanElement>;

/**
 * @category BadgeLabel
 */
export type BadgeLabelSize = 'm' | 's';
/**
 * @category BadgeLabel
 */
export type BadgeLabelVariant = 'default' | 'inverse';

/**
 * Read-only uppercase label. Recolour it by overriding `--wb-public-badge-label-background-color` and
 * `-color`, which also colours the glyph (the `-inverse` ones for the Inverse variant), on `.workflow-builder-root` or one instance.
 *
 * @category BadgeLabel
 */
export const BadgeLabel = forwardRef<HTMLSpanElement, BadgeLabelProps>(
  ({ label, size = 'm', variant = 'default', icon, className, ...rest }, ref) => {
    return (
      <span
        ref={ref}
        {...rest}
        className={clsx(styles['badge-label'], styles[variant], styles[size], 'wb-text-label-s-emphasized', className)}
      >
        {icon && (
          <span className={styles['icon']} aria-hidden="true">
            {icon}
          </span>
        )}
        {label}
      </span>
    );
  },
);
