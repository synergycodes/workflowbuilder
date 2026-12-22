import type { z } from 'zod';

type ZodIssue = z.core.$ZodIssue;
type ZodTypeAny = z.ZodType;

function describeIssue(issue: ZodIssue) {
  if (issue.code === 'unrecognized_keys') {
    return `Unknown parameter${issue.keys.length > 1 ? 's' : ''}: ${issue.keys.join(', ')}`;
  }
  const field = issue.path.join('.');
  const message = issue.message.replace(/^Invalid input: e/, 'E');
  return field && message.startsWith('Expected ') ? `Parameter "${field}": ${message}` : message;
}

export function parseInput<Schema extends ZodTypeAny>(schema: Schema, input: unknown): z.output<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) throw new Error(result.error.issues.map((issue) => describeIssue(issue)).join('; '));
  return result.data;
}
