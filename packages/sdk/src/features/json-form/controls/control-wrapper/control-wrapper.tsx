import { useTranslation } from 'react-i18next';

import styles from './control-wrapper.module.css';

import { FormControlWithLabel } from '../../../../components/form/form-control-with-label/form-control-with-label';
import { IndicatorDot } from '../../components/indicator-dot/indicator-dot';
import type { BaseControlProps } from '../../types/controls';
import { humanizeErrorMessageIfPossible } from './utils/humanize-error-message-if-possible';

type Props = BaseControlProps & {
  children: React.ReactNode;
  shouldShowError?: boolean;
};

export function ControlWrapper({ data, children, uischema, schema, errors, shouldShowError = true, ...props }: Props) {
  const { required, visible } = props;
  const { label, errorIndicatorEnabled = true } = uischema;
  const { t } = useTranslation();

  if (!visible) {
    return;
  }

  const hasLabel = typeof label === 'string';
  const showIndicatorDot = errors.length > 0 && errorIndicatorEnabled;
  const control = showIndicatorDot ? <IndicatorDot>{children}</IndicatorDot> : children;
  const childrenControl =
    showIndicatorDot && shouldShowError ? (
      <div className={styles['with-error-message']}>
        {control}
        <p className={styles['error-message']}>{humanizeErrorMessageIfPossible(errors, { t, schema, value: data })}</p>
      </div>
    ) : (
      control
    );

  return (
    <>
      {hasLabel ? (
        <FormControlWithLabel label={label} required={required}>
          {childrenControl}
        </FormControlWithLabel>
      ) : (
        <>{childrenControl}</>
      )}
    </>
  );
}
