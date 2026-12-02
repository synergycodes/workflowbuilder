import { getIsDeprecatedOutputSchema } from '../../../features/variables/utils/guards/get-is-deprecated-output-schema';
import type { PaletteItem } from '../../../node/common';

const MIGRATION_URL = 'https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/#node-output-schema';

/** One line naming every node type, ending with the slug the upgrade guide section is keyed on. */
export function formatDeprecatedOutputSchemaWarning(nodeTypes: readonly string[]): string {
  const names = nodeTypes.map((nodeType) => `'${nodeType}'`).join(', ');

  return (
    `[@workflowbuilder/sdk] outputSchema of ${nodeTypes.length} node type(s) is in the 3.0 format, ` +
    `which is deprecated and will be removed in the next major release: ${names}. ` +
    `Rewrite each as a JSON Schema per source handle, see ${MIGRATION_URL} (migration: node-output-schema)`
  );
}

export function warnIfDeprecatedOutputSchemas(definitions: Iterable<PaletteItem>): void {
  const nodeTypes: string[] = [];

  for (const definition of definitions) {
    if (getIsDeprecatedOutputSchema(definition.outputSchema)) {
      nodeTypes.push(definition.type);
    }
  }

  if (nodeTypes.length > 0) {
    console.warn(formatDeprecatedOutputSchemaWarning(nodeTypes));
  }
}
