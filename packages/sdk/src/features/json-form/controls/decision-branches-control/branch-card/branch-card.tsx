import slidersHorizontalBoldIcon from '@iconify-icons/ph/sliders-horizontal-bold';
import trashBoldIcon from '@iconify-icons/ph/trash-bold';
import { Input, NavButton } from '@workflowbuilder/ui';
import clsx from 'clsx';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './branch-card.module.css';

import { FormControlWithLabel } from '../../../../../components/form/form-control-with-label/form-control-with-label';
import { Icon } from '../../../../../icon/icon';
import { closeModal, openModal } from '../../../../modals/stores/use-modal-store';
import type { DecisionBranch } from '../../../types/controls';
import { ConditionModalFooter } from '../../dynamic-conditions-control/dynamic-condition-modal-footer/condition-modal-footer';
import {
  ConditionsForm,
  type ConditionsFormHandle,
} from '../../dynamic-conditions-control/dynamic-conditions-form/conditions-form';

type Props = {
  branch: DecisionBranch;
  index: number;
  onUpdate: (id: string, branch: Partial<DecisionBranch>) => void;
  onRemove: (id: string) => void;
  enabled?: boolean;
};

export function BranchCard({ branch, index, onUpdate, onRemove, enabled = true }: Props) {
  const formRef = useRef<ConditionsFormHandle>(null);
  const { t } = useTranslation();
  const { label, conditions, id } = branch;
  const conditionCount = conditions.length;

  const handleConfirm = useCallback(() => {
    formRef.current?.handleConfirm();
  }, []);

  const onClickEdit = useCallback(() => {
    openModal({
      content: (
        <ConditionsForm
          ref={formRef}
          onChange={(updatedConditions) => onUpdate(id, { conditions: updatedConditions })}
          value={conditions}
        />
      ),
      title: t('conditions.title'),
      footer: <ConditionModalFooter closeModal={closeModal} handleConfirm={handleConfirm} />,
    });
  }, [conditions, t, handleConfirm, onUpdate, id]);

  const onLabelChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onUpdate(id, { label: event.target.value });
    },
    [onUpdate, id],
  );

  const onClickRemove = useCallback(() => onRemove(branch.id), [onRemove, branch]);

  return (
    <div className={styles['branch-card']}>
      <div className={styles['header']}>
        <h1 className="wb-text-body-s-emphasized">{t('decisionBranches.branch', { index: index + 1 })}</h1>
        <div className={styles['actions']}>
          <NavButton
            aria-label={t('common.edit')}
            onClick={onClickEdit}
            prefixIcon={<Icon icon={slidersHorizontalBoldIcon} size="inherit" />}
          />
          <NavButton
            aria-label={t('common.remove')}
            onClick={onClickRemove}
            prefixIcon={<Icon icon={trashBoldIcon} size="inherit" />}
            disabled={!enabled}
          />
        </div>
      </div>
      <div className={styles['label-field']}>
        <FormControlWithLabel label={t('decisionBranches.label')}>
          <Input
            value={label}
            placeholder={t('decisionBranches.branch', { index: index + 1 })}
            onChange={onLabelChange}
            disabled={!enabled}
          />
        </FormControlWithLabel>
      </div>
      <button
        className={clsx(styles['conditions-chip'], 'wb-text-label-s', {
          [styles['no-conditions']]: conditionCount === 0,
        })}
        onClick={onClickEdit}
      >
        {t('conditions.totalNumber', { count: conditionCount })}
      </button>
    </div>
  );
}
