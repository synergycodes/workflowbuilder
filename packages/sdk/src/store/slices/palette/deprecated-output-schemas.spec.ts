import { describe, expect, it, vi } from 'vitest';

import type { PaletteItem } from '../../../node/common';
import { formatDeprecatedOutputSchemaWarning, warnIfDeprecatedOutputSchemas } from './deprecated-output-schemas';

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

const deprecated = { type: 'default', properties: { status: { type: 'string', label: 'Status' } } };
const current = { type: 'default', bySourceHandleType: { settled: { type: 'object', properties: {} } } };

describe('warnIfDeprecatedOutputSchemas', () => {
  it('stays silent when every output schema is in the 4.0 format or absent', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    warnIfDeprecatedOutputSchemas([definition('fetch', current), definition('note')]);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('warns once, naming every node type in the 3.0 format', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    warnIfDeprecatedOutputSchemas([
      definition('fetch', deprecated),
      definition('note', current),
      definition('mail', deprecated),
    ]);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(formatDeprecatedOutputSchemaWarning(['fetch', 'mail']));
    warnSpy.mockRestore();
  });
});

describe('formatDeprecatedOutputSchemaWarning', () => {
  it('names the node types and ends with the upgrade guide link and slug', () => {
    const message = formatDeprecatedOutputSchemaWarning(['fetch', 'mail']);

    expect(message).toContain('2 node type(s) is in the 3.0 format, which is deprecated');
    expect(message).toContain("'fetch', 'mail'");
    expect(message.endsWith('upgrade-to-4/#node-output-schema (migration: node-output-schema)')).toBe(true);
  });
});
