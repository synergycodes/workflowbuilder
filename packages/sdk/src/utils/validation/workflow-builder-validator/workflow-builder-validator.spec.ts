import { describe, expect, it } from 'vitest';

import { workflowBuilderValidator } from './workflow-builder-validator';

const noteSchema = (note: object, required = true) => ({
  type: 'object',
  properties: { note },
  required: required ? ['note'] : [],
});

const check = (schema: object, data: unknown) => {
  const validate = workflowBuilderValidator.compile(schema);
  const valid = validate(data);
  return { valid, keywords: (validate.errors ?? []).map((error) => error.keyword) };
};

describe('workflowBuilderValidator blank text', () => {
  it.each(['', '   '])('should report a required string emptied to %j as missing', (blank) => {
    expect(check(noteSchema({ type: 'string' }), { note: blank })).toEqual({ valid: false, keywords: ['required'] });
  });

  it('should name the missing property the way jsonforms reads it', () => {
    const validate = workflowBuilderValidator.compile(noteSchema({ type: 'string' }));
    validate({ note: '' });

    expect(validate.errors?.[0]?.params).toEqual({ missingProperty: 'note' });
  });

  it('should accept blank text in an optional string', () => {
    expect(check(noteSchema({ type: 'string' }, false), { note: '' }).valid).toBe(true);
  });

  it.each(['', '   '])('should accept %j in a required string whose type lists null', (blank) => {
    expect(check(noteSchema({ type: ['string', 'null'] }), { note: blank }).valid).toBe(true);
  });

  it('should accept blank text where the type is null alone', () => {
    expect(check(noteSchema({ type: 'null' }), { note: '' }).valid).toBe(true);
  });

  it('should read blank text as null, so a format on the string type does not apply', () => {
    expect(check(noteSchema({ type: ['string', 'null'], format: 'email' }), { note: '' }).valid).toBe(true);
  });

  it('should still report a required nullable string when the key is absent', () => {
    expect(check(noteSchema({ type: ['string', 'null'] }), {})).toEqual({ valid: false, keywords: ['required'] });
  });

  it('should keep checking text with content in a nullable string', () => {
    expect(check(noteSchema({ type: ['string', 'null'], format: 'email' }), { note: 'bad' }).valid).toBe(false);
  });

  it('should read blank text inside a nested object as missing, so its format does not apply', () => {
    const schema = {
      type: 'object',
      properties: {
        schedule: { type: 'object', properties: { time: { type: 'string', format: 'time' } } },
      },
    };

    expect(check(schema, { schedule: { time: '' } }).valid).toBe(true);
    expect(check(schema, { schedule: { time: 'bad' } }).valid).toBe(false);
  });

  it('should accept a variable reference in a nested property with a format', () => {
    const schema = {
      type: 'object',
      properties: {
        schedule: { type: 'object', properties: { date: { type: 'string', format: 'date' } } },
      },
    };

    expect(check(schema, { schedule: { date: '{{global.deadline}}' } }).valid).toBe(true);
  });
});

const whenSchema = (type: string, required = true) => noteSchema({ type }, required);

describe('workflowBuilderValidator date, datetime and time types', () => {
  it('should accept a date string, a clock for time, and a variable reference', () => {
    expect(check(whenSchema('date'), { note: '2024-01-15' }).valid).toBe(true);
    expect(check(whenSchema('datetime'), { note: '2024-01-15T09:07' }).valid).toBe(true);
    expect(check(whenSchema('time'), { note: '09:07' }).valid).toBe(true);
    expect(check(whenSchema('time'), { note: '{{global.deadline}}' }).valid).toBe(true);
  });

  it('should check a date, datetime or time property inside a nested object', () => {
    const schema = {
      type: 'object',
      properties: {
        schedule: {
          type: 'object',
          properties: {
            starts: { type: 'object', properties: { date: { type: 'date' }, time: { type: 'time' } } },
            label: { type: 'string' },
          },
          required: ['label'],
        },
      },
    };

    expect(check(schema, { schedule: { starts: { date: '2024-01-15', time: '09:07' }, label: 'x' } }).valid).toBe(true);
    expect(check(schema, { schedule: { starts: { date: '{{global.deadline}}', time: '' }, label: 'x' } }).valid).toBe(
      true,
    );
    expect(check(schema, { schedule: { starts: {}, label: 'x' } }).valid).toBe(true);
    expect(check(schema, { schedule: { starts: { date: '2024-01-15' }, label: '' } })).toEqual({
      valid: false,
      keywords: ['properties', 'required'],
    });

    const validate = workflowBuilderValidator.compile(schema);

    expect(validate({ schedule: { starts: { date: '2024-01-15', time: '25:99' }, label: 'x' } })).toBe(false);
    expect(validate.errors).toEqual([
      expect.objectContaining({ instancePath: '/schedule/starts/time', keyword: 'type' }),
    ]);
  });

  it('should report a required nested date that is missing through the standard required keyword', () => {
    const schema = {
      type: 'object',
      properties: {
        schedule: { type: 'object', properties: { date: { type: 'date' } }, required: ['date'] },
      },
    };

    expect(check(schema, { schedule: {} }).keywords).toEqual(['properties', 'required']);
    expect(check(schema, { schedule: { date: '2024-01-15' } }).valid).toBe(true);
  });

  it('should report a value that is not a date and name the property', () => {
    const validate = workflowBuilderValidator.compile(whenSchema('date'));

    expect(validate({ note: 'not a date' })).toBe(false);
    expect(validate.errors?.[0]).toMatchObject({ instancePath: '/note', keyword: 'type' });
    expect(check(whenSchema('date'), { note: 5 }).valid).toBe(false);
    expect(check(whenSchema('date'), { note: '5' }).valid).toBe(false);
    expect(check(whenSchema('date'), { note: '2024-02-30' }).valid).toBe(false);
    expect(check(whenSchema('time'), { note: '25:99' }).valid).toBe(false);
  });

  it('should report a missing required date through the standard required keyword', () => {
    expect(check(whenSchema('date'), {})).toEqual({ valid: false, keywords: ['required'] });
    expect(check(whenSchema('date', false), {}).valid).toBe(true);
  });
});

describe('workflowBuilderValidator variableReferences: false', () => {
  it.each([
    ['a string with a pattern', { type: 'string', pattern: '^[a-z]+$' }, '{{global.slug}}', 'pattern'],
    ['a string array', { type: 'array', items: { type: 'string', format: 'email' } }, ['{{global.email}}'], 'format'],
    [
      'an object',
      { type: 'object', properties: { url: { type: 'string', format: 'uri' } } },
      { url: '{{global.url}}' },
      'format',
    ],
    ['a date', { type: 'date' }, '{{global.day}}', 'type'],
  ])('keeps the reference error of %s that opts out', (_, schema, value, keyword) => {
    expect(check(noteSchema({ ...schema, variableReferences: false }), { note: value })).toEqual({
      valid: false,
      keywords: expect.arrayContaining([keyword]),
    });
    expect(check(noteSchema(schema), { note: value }).valid).toBe(true);
  });

  it.each([
    [
      'a string named after the keyword',
      { format: { type: 'string' }, email: { type: 'string', format: 'email', variableReferences: false } },
      { format: '{{global.f}}', email: '{{global.e}}' },
      'format',
    ],
    [
      'a `type` property',
      { type: { type: 'string' }, count: { type: 'number', variableReferences: false } },
      { type: '{{global.kind}}', count: '{{nodes.a.n}}' },
      'type',
    ],
    [
      'a string named after a nested required property',
      {
        url: { type: 'string' },
        config: {
          type: 'object',
          properties: { url: { type: 'string' } },
          required: ['url'],
          variableReferences: false,
        },
      },
      { url: '{{global.u}}', config: {} },
      'required',
    ],
    [
      'an array named after a nested property',
      {
        url: { type: 'array', items: { type: 'string', format: 'uri' } },
        config: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, variableReferences: false },
      },
      { url: ['{{global.u}}'], config: { url: '{{global.c}}' } },
      'format',
    ],
  ])('keeps the errors of an opted-out property when a reference sits in %s', (_, properties, data, keyword) => {
    expect(check({ type: 'object', properties }, data)).toEqual({
      valid: false,
      keywords: expect.arrayContaining([keyword]),
    });
  });

  it.each(['reply draft', 'a/b', 'a~b', '100%', 'zażółć'])(
    'an opted-out property named %j keeps its errors when a sibling holds a reference',
    (name) => {
      const properties = {
        format: { type: 'string' },
        [name]: { type: 'string', format: 'email', variableReferences: false },
      };

      expect(check({ type: 'object', properties }, { format: '{{global.f}}', [name]: '{{global.e}}' })).toEqual({
        valid: false,
        keywords: expect.arrayContaining(['format']),
      });
    },
  );

  it('a date nested under an opted-out property is validated as written', () => {
    const note = { type: 'object', properties: { day: { type: 'date' } } };

    expect(check(noteSchema({ ...note, variableReferences: false }), { note: { day: '{{global.day}}' } }).valid).toBe(
      false,
    );
    expect(check(noteSchema(note), { note: { day: '{{global.day}}' } }).valid).toBe(true);
  });

  it('adds no error to an opted-out property with a valid plain value or no value', () => {
    const schema = noteSchema({ type: 'string', pattern: '^[a-z]+$', variableReferences: false }, false);

    expect(check(schema, { note: 'abc' }).valid).toBe(true);
    expect(check(schema, {}).valid).toBe(true);
  });
});
