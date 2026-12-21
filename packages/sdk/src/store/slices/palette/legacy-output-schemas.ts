import { getIsLegacyOutputSchema } from '../../../features/variables/utils/guards/get-is-legacy-output-schema';
import type { PaletteItem } from '../../../node/common';

const MIGRATION_URL = 'https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema';

export function formatLegacyOutputSchemaWarning(nodeTypes: readonly string[]): string {
  const names = nodeTypes.map((nodeType) => `'${nodeType}'`).join(', ');

  return (
    `[@workflowbuilder/sdk] ${nodeTypes.length} node type(s) have an outputSchema that is not in the 4.0 format, ` +
    `so their variables are missing from the variable picker: ${names}. ` +
    `Rewrite each as a JSON Schema per source handle, see ${MIGRATION_URL} (migration: node-output-schema)`
  );
}

export function warnIfLegacyOutputSchemas(definitions: Iterable<PaletteItem>): void {
  const nodeTypes: string[] = [];

  for (const definition of definitions) {
    if (getIsLegacyOutputSchema(definition.outputSchema)) {
      nodeTypes.push(definition.type);
    }
  }

  if (nodeTypes.length > 0) {
    console.warn(formatLegacyOutputSchemaWarning(nodeTypes));
  }
}
