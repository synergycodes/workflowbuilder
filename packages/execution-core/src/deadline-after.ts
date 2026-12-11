import { MIN_DURATION_MS, parseDuration } from './duration';
import { isTemplateReference } from './templates/resolve-template';

const TEMPLATE_WITH_UNIT = /^(\{\{.*\}\})(ms|s|m|h|d)$/;

/** A deadline's `after`: a duration above zero, or one template reference followed by its unit, resolved at park. */
export function isDeadlineAfter(text: string): boolean {
  if ((parseDuration(text) ?? 0) >= MIN_DURATION_MS) return true;
  const template = TEMPLATE_WITH_UNIT.exec(text)?.[1];
  return template !== undefined && isTemplateReference(template);
}
