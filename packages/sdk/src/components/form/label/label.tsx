import asteriskIcon from '@iconify-icons/ph/asterisk';
import clsx from 'clsx';

import styles from './label.module.css';

import { useTranslateIfPossible } from '../../../hooks/use-translate-if-possible';
import { Icon } from '../../../icon/icon';

export type LabelVariant = 'default' | 'title';

type LabelProps = {
  label: string;
  required?: boolean;
  variant?: LabelVariant;
};

export function Label({ label, required, variant = 'default' }: LabelProps) {
  const translateIfPossible = useTranslateIfPossible();

  return (
    <span className={styles['container']}>
      {required && <Icon icon={asteriskIcon} size="inherit" />}
      <span className={clsx(styles['label'], styles[variant])}>{translateIfPossible(label) ?? label}</span>
    </span>
  );
}
