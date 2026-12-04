import { describe, expect, it, vi } from 'vitest';

import type { PaletteItem } from '../../../node/common';
import { formatLegacyOutputSchemaWarning, warnIfLegacyOutputSchemas } from './legacy-output-schemas';

function definition(type: string, outputSchema?: unknown): PaletteItem {
  return {
    type,
    label: type,
    description: '',
    icon: 'PlayCircle',
    defaultPropertiesData: {},
    schema: { type: 'object', properties: {} },
    outputSchema,
  } as unknown as PaletteItem;
}

const legacy = { type: 'default', properties: { status: { type: 'string', label: 'Status' } } };
const current = { type: 'default', bySourceHandleType: { settled: { type: 'object', properties: {} } } };

describe('warnIfLegacyOutputSchemas', () => {
  it('stays silent when every output schema is in the 4.0 format or absent', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    warnIfLegacyOutputSchemas([definition('fetch', current), definition('note')]);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('warns once, naming every node type in the 3.0 format', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    warnIfLegacyOutputSchemas([definition('fetch', legacy), definition('note', current), definition('mail', legacy)]);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(formatLegacyOutputSchemaWarning(['fetch', 'mail']));
    warnSpy.mockRestore();
  });
});

describe('formatLegacyOutputSchemaWarning', () => {
  it('names the node types and ends with the upgrade guide link and slug', () => {
    const message = formatLegacyOutputSchemaWarning(['fetch', 'mail']);

    expect(message).toContain('2 node type(s) have an outputSchema that is not in the 4.0 format');
    expect(message).toContain("'fetch', 'mail'");
    expect(message.endsWith('upgrade-to-4/#node-output-schema (migration: node-output-schema)')).toBe(true);
  });
});
