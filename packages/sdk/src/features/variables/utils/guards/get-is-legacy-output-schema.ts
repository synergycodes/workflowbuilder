/**
 * `outputSchema` in the shape SDK 3.0 read: flat `properties`, `variants` keyed by name instead of an array,
 * or an array of variants that still holds a 3.0 variant. Typed `unknown` because a JavaScript app can still pass it.
 */
export function getIsLegacyOutputSchema(outputSchema: unknown): boolean {
  if (!isObject(outputSchema)) {
    return false;
  }

  if ('properties' in outputSchema) {
    return true;
  }

  if (!('variants' in outputSchema)) {
    return false;
  }

  return !Array.isArray(outputSchema.variants) || outputSchema.variants.some(getIsLegacyVariant);
}

function getIsLegacyVariant(variant: unknown): boolean {
  if (!isObject(variant)) {
    return false;
  }

  if ('properties' in variant) {
    return true;
  }

  return 'variantRule' in variant && isObject(variant.variantRule) && 'dataPropertyName' in variant.variantRule;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}
