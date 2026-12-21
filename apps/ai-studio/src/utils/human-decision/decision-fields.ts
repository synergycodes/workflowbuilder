import type { JsonSchema } from '@workflowbuilder/sdk';

import { shownFields } from '../editor-form/editor-layout';
import { requiredFields, schemaFields } from '../editor-form/form-schema';
import { hasText } from '../has-text';
import type { ProposalSourceResolution } from './proposal-source';

/** What the author picks per field, in dropdown order. */
export const FIELD_MODES = ['hidden', 'readOnly', 'editable', 'required'] as const;
export type FieldMode = (typeof FIELD_MODES)[number];

/** A field the decider's form can show; `declaration` is the source's, absent for a field only the request stores. */
export type FieldRow = { key: string; title: string; declaration: Record<string, unknown> | undefined };

export function isFieldMode(value: unknown): value is FieldMode {
  return (FIELD_MODES as readonly unknown[]).includes(value);
}

function titleOf(key: string, field: Record<string, unknown>): string {
  const title = field['title'];
  return hasText(title) ? title : key;
}

/** The source's fields in its order, then the fields the request stores and the source no longer declares. */
export function fieldRows(outputSchema: unknown, schema: unknown): FieldRow[] {
  const declared = shownFields(outputSchema);
  const declaredKeys = new Set(declared.map(([key]) => key));
  const storedOnly = shownFields(schema).filter(([key]) => !declaredKeys.has(key));
  return [
    ...declared.map(([key, field]) => ({ key, title: titleOf(key, field), declaration: field })),
    ...storedOnly.map(([key, field]) => ({ key, title: titleOf(key, field), declaration: undefined })),
  ];
}

/** Why no source supplies the list: nothing connected, nothing in front of the Delay before it, several blocks in front with none declared, several in front of the Delay before it, or no field the form can show. */
export type SourceHint = 'unconnected' | 'unconnectedDelay' | 'ambiguous' | 'ambiguousDelay' | 'noFields';

export function sourceHintOf(
  resolution: ProposalSourceResolution,
  predecessorCount: number,
  rows: readonly FieldRow[],
): SourceHint | undefined {
  if (resolution.sourceNodeId === undefined) {
    if (predecessorCount === 0) {
      return 'unconnected';
    }
    if (predecessorCount > 1) {
      return 'ambiguous';
    }
    if (resolution.error === 'ambiguous_predecessor') {
      return 'ambiguousDelay';
    }
    return resolution.error === 'no_predecessor' ? 'unconnectedDelay' : undefined;
  }
  return rows.some((row) => row.declaration !== undefined) ? undefined : 'noFields';
}

/** The source declares fields, yet the decider's form shows none: a stored-only row is never Hidden. */
export function isEveryFieldHidden(rows: readonly FieldRow[], schema: unknown): boolean {
  return rows.some((row) => row.declaration !== undefined) && shownFields(schema).length === 0;
}

// The contract's own encoding, so the stored schema is the decider's form: a field it leaves out is Hidden.
export function fieldModeOf(schema: unknown, key: string): FieldMode {
  const declaration = schemaFields(schema).find(([name]) => name === key)?.[1];
  if (declaration === undefined) {
    return 'hidden';
  }
  if (declaration['readOnly'] === true) {
    return 'readOnly';
  }
  return requiredFields(schema).has(key) ? 'required' : 'editable';
}

function withoutNull(type: unknown[]): unknown {
  const types = type.filter((entry) => entry !== 'null');
  return types.length === 1 ? types[0] : types;
}

/** The schema after one pick: rebuilt from `rows`, so a stored field the editor's form cannot show is dropped. */
export function withFieldMode(schema: JsonSchema, rows: readonly FieldRow[], key: string, mode: FieldMode): JsonSchema {
  const stored = new Map(schemaFields(schema));
  const modeOf = (row: FieldRow) => (row.key === key ? mode : fieldModeOf(schema, row.key));
  const shown = rows.filter((row) => modeOf(row) !== 'hidden');
  const properties = Object.fromEntries(
    shown.map((row) => {
      const entry: Record<string, unknown> = { ...stored.get(row.key), ...row.declaration };
      delete entry['readOnly'];
      // The form lets a present `null` through `required`; without it, a null the model left holds Approve back.
      if (modeOf(row) === 'required' && Array.isArray(entry['type'])) {
        entry['type'] = withoutNull(entry['type']);
      }
      return [row.key, modeOf(row) === 'readOnly' ? { ...entry, readOnly: true } : entry];
    }),
  );
  const required = shown.filter((row) => modeOf(row) === 'required').map((row) => row.key);
  const next: Record<string, unknown> = { ...schema, type: 'object', properties, required };
  if (required.length === 0) {
    delete next['required'];
  }
  return next as JsonSchema;
}
