import type { JsonSchema } from '@jsonforms/core';
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';

import { workflowBuilderValidator } from '../../../../../utils/validation/workflow-builder-validator/workflow-builder-validator';
import '../../../../i18n/index';
import { humanizeErrorMessageIfPossible } from './humanize-error-message-if-possible';

const t = i18n.getFixedT('en');

type FieldCase = {
  name: string;
  schema: JsonSchema;
  value?: unknown;
  keyword: string;
  isRequired?: boolean;
  expected: string;
};

/** The message comes from the form's real validator, so a text reworded in `@cfworker/json-schema` fails here. */
function getValidatorMessage({ schema, value, keyword, isRequired }: FieldCase): string {
  const validate = workflowBuilderValidator.compile({
    type: 'object',
    properties: { field: schema },
    required: isRequired ? ['field'] : [],
  });

  validate(value === undefined ? {} : { field: value });

  const message = validate.errors?.find((error) => error.keyword === keyword)?.message;

  if (!message) {
    throw new Error(`The validator reported no "${keyword}" error.`);
  }

  return message;
}

const humanizedCases: FieldCase[] = [
  {
    name: 'a missing required text',
    schema: { type: 'string' },
    keyword: 'required',
    isRequired: true,
    expected: 'Required.',
  },
  {
    name: 'a missing required number',
    schema: { type: 'number' },
    keyword: 'required',
    isRequired: true,
    expected: 'Should be a number.',
  },
  {
    name: 'null in a text field',
    schema: { type: 'string' },
    value: null,
    keyword: 'type',
    expected: 'Required.',
  },
  {
    name: 'a text over maxLength',
    schema: { type: 'string', maxLength: 5 },
    value: 'abcdefgh',
    keyword: 'maxLength',
    expected: 'Too long (8/5).',
  },
  {
    name: 'a number under minimum',
    schema: { type: 'number', minimum: 5 },
    value: 3,
    keyword: 'minimum',
    expected: 'Should be at least 5.',
  },
  {
    name: 'a fraction in an integer field',
    schema: { type: 'integer' },
    value: 1.5,
    keyword: 'type',
    expected: 'Should be a whole number.',
  },
  {
    name: 'an invalid address in a list of emails',
    schema: { type: 'array', items: { type: 'string', format: 'email' } },
    value: ['not-an-email'],
    keyword: 'items',
    expected: 'Should be an email.',
  },
  {
    name: 'an empty list under minItems',
    schema: { type: 'array', minItems: 1 },
    value: [],
    keyword: 'minItems',
    expected: 'Required.',
  },
];

const untouchedCases: FieldCase[] = [
  {
    name: 'a rule without a short text',
    schema: { type: 'string', minLength: 5 },
    value: 'ab',
    keyword: 'minLength',
    expected: 'String is too short (2 < 5).',
  },
  {
    name: 'a wrong item in a list that is not of emails',
    schema: { type: 'array', items: { type: 'number' } },
    value: ['a'],
    keyword: 'items',
    expected: 'Items did not match schema.',
  },
  {
    name: 'a list under minItems that already has items',
    schema: { type: 'array', minItems: 2 },
    value: ['a'],
    keyword: 'minItems',
    expected: 'Array has too few items (1 < 2).',
  },
];

describe('humanizeErrorMessageIfPossible', () => {
  it.each(humanizedCases)('should humanize $name', (fieldCase) => {
    const message = getValidatorMessage(fieldCase);

    expect(humanizeErrorMessageIfPossible(message, { t, schema: fieldCase.schema, value: fieldCase.value })).toBe(
      fieldCase.expected,
    );
  });

  it.each(untouchedCases)('should keep the validator message for $name', (fieldCase) => {
    const message = getValidatorMessage(fieldCase);

    expect(message).toBe(fieldCase.expected);
    expect(humanizeErrorMessageIfPossible(message, { t, schema: fieldCase.schema, value: fieldCase.value })).toBe(
      fieldCase.expected,
    );
  });

  // A bound set in an `if` / `then` branch is missing from the field's own schema.
  it('should drop the length counter when the field schema has no maxLength', () => {
    const message = humanizeErrorMessageIfPossible('String is too long (8 > 5).', {
      t,
      schema: { type: 'string' },
      value: 'abcdefgh',
    });

    expect(message).toBe('Too long.');
  });

  it('should read the minimum from the message when the field schema has none', () => {
    const message = humanizeErrorMessageIfPossible('3 is less than 5.', { t, schema: { type: 'number' }, value: 3 });

    expect(message).toBe('Should be at least 5.');
  });

  it('should return an empty message as it is', () => {
    expect(humanizeErrorMessageIfPossible('', { t, schema: { type: 'string' } })).toBe('');
  });
});
