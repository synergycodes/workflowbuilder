import type { DeprecatedNodeOutputSchema } from '../../../../node/deprecated/deprecated-node-output-schema';

/**
 * `outputSchema` in the shape SDK 3.0 read: flat `properties`, or `variants` keyed by name instead of an array.
 * Both shapes share one field, so the structure is the only thing that tells them apart.
 */
export function getIsDeprecatedOutputSchema(outputSchema: unknown): outputSchema is DeprecatedNodeOutputSchema {
  if (typeof outputSchema !== 'object' || outputSchema === null) {
    return false;
  }

  if ('properties' in outputSchema) {
    return true;
  }

  return 'variants' in outputSchema && !Array.isArray(outputSchema.variants);
}
