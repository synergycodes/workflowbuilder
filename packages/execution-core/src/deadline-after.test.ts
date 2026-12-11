import { describe, expect, it } from 'vitest';

import { isDeadlineAfter } from './deadline-after';

describe('isDeadlineAfter', () => {
  it.each([
    '30s',
    '1.5h',
    '{{trigger.settings.waitDays}}d',
    "{{trigger.days | default:'3'}}d",
    '{{nodes.wait-1.days?}}h',
    '{{variables.wait}}ms',
  ])('accepts %j', (text) => {
    expect(isDeadlineAfter(text)).toBe(true);
  });

  it.each([
    '0s',
    '5',
    '',
    '{{nodes.}}d',
    '{{foo.bar}}d',
    'in {{trigger.days}} days',
    '{{trigger.days}}',
    '{{trigger.days!}}d',
    '{{trigger.days}}d{{trigger.hours}}h',
    ' {{trigger.days}}d',
    '{{ trigger.days }}d',
  ])('refuses %j', (text) => {
    expect(isDeadlineAfter(text)).toBe(false);
  });
});
