/**
 * `outputSchema` in the shape SDK 3.0 read: flat `properties`, or `variants` keyed by name instead of an array.
 * Typed `unknown` because a JavaScript app can still pass it.
 */
export function getIsLegacyOutputSchema(outputSchema: unknown): boolean {
  if (typeof outputSchema !== 'object' || outputSchema === null) {
    return false;
  }

  if ('properties' in outputSchema) {
    return true;
  }

  return 'variants' in outputSchema && !Array.isArray(outputSchema.variants);
}
