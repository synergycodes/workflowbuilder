import { type UISchemaElement, createAjv, isVisible } from '@jsonforms/core';
import { describe, expect, it } from 'vitest';

import { uischema } from './uischema';

type Element = UISchemaElement & { scope?: string; elements?: Element[] };

const ajv = createAjv();
const config = {};

function visibleScopes(data: unknown): Set<string> {
  const scopes = new Set<string>();
  const walk = (element: Element, parentVisible: boolean) => {
    const visible = parentVisible && isVisible(element, data, '', ajv, config);
    if (visible && element.scope) scopes.add(element.scope);
    for (const child of element.elements ?? []) walk(child, visible);
  };
  walk(uischema as Element, true);
  return scopes;
}

const schedule = '#/properties/timeSchedule/properties';
const startTime = `${schedule}/starts/properties/time`;
const endTime = `${schedule}/ends/properties/time`;
const frequency = `${schedule}/frequency`;
const allDayFrequency = `${schedule}/allDayFrequency`;

describe('trigger schedule visibility', () => {
  it.each([
    ['unset', {}],
    ['false', { allDay: false }],
  ])('shows the time controls and the frequency select when all day is %s', (_, timeSchedule) => {
    const scopes = visibleScopes({ type: 'timeBasedTrigger', timeSchedule });

    expect(scopes.has(startTime)).toBe(true);
    expect(scopes.has(endTime)).toBe(true);
    expect(scopes.has(frequency)).toBe(true);
    expect(scopes.has(allDayFrequency)).toBe(false);
  });

  it('shows only the all-day frequency select when all day is on', () => {
    const scopes = visibleScopes({ type: 'timeBasedTrigger', timeSchedule: { allDay: true } });

    expect(scopes.has(startTime)).toBe(false);
    expect(scopes.has(endTime)).toBe(false);
    expect(scopes.has(frequency)).toBe(false);
    expect(scopes.has(allDayFrequency)).toBe(true);
  });
});
