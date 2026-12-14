import type { JsonSchema } from '@jsonforms/core';
import type { TFunction } from 'i18next';

import { getIsStringNumber } from '../../../../../utils/validation/get-is-string-number';

type Options = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: TFunction<any, undefined>;
  schema: JsonSchema;
  value?: unknown;
};

/**
 * Each `substring` is copied from the error texts of `@cfworker/json-schema`, the validator
 * JSONForms runs (`workflow-builder-validator.ts`). The spec validates for real, so a reworded text fails there.
 */
const TRANSFORMERS: { substring: string; transform: string | ((errorMessage: string, options: Options) => string) }[] =
  [
    {
      substring: 'Instance does not have required',
      transform: (_, { t, schema }) =>
        schema.type === 'number' ? t('validation.fields.requiredNumber') : t('validation.fields.required'),
    },
    {
      substring: 'String is too long',
      transform: (_, { t, schema, value }) => {
        if (typeof value === 'string' && schema.maxLength) {
          return t('validation.fields.tooLongWithLength', { length: value.length, maxLength: schema.maxLength });
        }

        return t('validation.fields.tooLong');
      },
    },
    {
      substring: 'is less than',
      transform: (errorMessage, { t, schema }) => {
        let minimum: number | undefined = schema.minimum;

        if (typeof minimum !== 'number') {
          const rawMinimum = errorMessage.replaceAll('.', '').split(' ').at(-1);
          if (getIsStringNumber(rawMinimum)) {
            minimum = Number(rawMinimum);
          }
        }

        return minimum ? t('validation.fields.shouldBeGreaterThan', { minimum }) : errorMessage;
      },
    },
    {
      substring: 'Instance type "number" is invalid. Expected "integer".',
      transform: 'validation.fields.numberShouldBeInteger',
    },
    {
      substring: 'String does not match format "email".',
      transform: 'validation.fields.requiredEmail',
    },
    {
      substring: 'Items did not match schema',
      transform: (errorMessage, { t, schema }) => {
        const isEmailError =
          'items' in schema && schema.items && (schema.items as { format?: string })?.format === 'email';

        if (isEmailError) {
          return t('validation.fields.requiredEmail');
        }

        return errorMessage;
      },
    },
    {
      substring: 'Instance type "null" is invalid. Expected "string"',
      transform: (errorMessage, { t, value }) => {
        if (!value) {
          return t('validation.fields.required');
        }

        return errorMessage;
      },
    },
    {
      substring: 'Array has too few items',
      transform: (errorMessage, { t, value }) => {
        if (!value || (Array.isArray(value) && value.length === 0)) {
          return t('validation.fields.required');
        }

        return errorMessage;
      },
    },
  ];

export function humanizeErrorMessageIfPossible(errorMessage: string, options: Options): string {
  if (!errorMessage) {
    return errorMessage;
  }

  const humanizeTransform = TRANSFORMERS.find(({ substring }) => errorMessage.includes(substring));

  if (humanizeTransform) {
    if (typeof humanizeTransform.transform === 'string') {
      const translated = options.t(humanizeTransform.transform);
      const wasTranslated = translated && translated !== humanizeTransform.transform;
      if (wasTranslated) {
        return translated;
      }

      return humanizeTransform.transform;
    }

    if (typeof humanizeTransform.transform === 'function') {
      return humanizeTransform.transform(errorMessage, options);
    }
  }

  return errorMessage;
}
