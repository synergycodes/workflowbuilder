export function fill(template: string, value: string | undefined): string {
  // A function replacer, so a value containing `$&` or `$1` lands verbatim.
  return template.replace('{value}', () => value ?? '');
}
