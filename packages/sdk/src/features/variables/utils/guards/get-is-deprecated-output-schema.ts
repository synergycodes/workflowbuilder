import type { DeprecatedNodeOutputSchema } from '../../../../node/deprecated/deprecated-node-output-schema';
import { isPlainObject } from '../../../../utils/object';

/**
 * `outputSchema` in the shape SDK 3.0 read: flat `properties`, or `variants` keyed by name instead of an array.
 * Both shapes share one field, so the structure is the only thing that tells them apart.
 */
export function getIsDeprecatedOutputSchema(outputSchema: unknown): outputSchema is DeprecatedNodeOutputSchema {
  if (!isPlainObject(outputSchema)) {
    return false;
  }

  if (outputSchema.type === 'default') {
    return isPlainObject(outputSchema.properties);
  }

  return outputSchema.type === 'variant' && isPlainObject(outputSchema.variants);
}
