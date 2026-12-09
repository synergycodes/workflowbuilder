import type { LabelElement as BaseLabelElement } from '@jsonforms/core';

import type { LabelVariant } from '../components/form/label/label';
import type { Override } from './utils';

type LabelOwnProps = { required?: boolean; variant?: LabelVariant };

export type LabelElement = Override<BaseLabelElement, LabelOwnProps>;

export type RichTextElement = Override<BaseLabelElement, { type: 'RichText' }>;
