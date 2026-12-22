import { z } from 'zod';

export const GetDocInputSchema = z
  .object({
    id: z
      .string({ error: (issue) => (issue.input === undefined ? 'Id parameter is required' : undefined) })
      .trim()
      .min(1, 'Id parameter cannot be empty')
      .max(500, 'Id parameter is too long (max 500 characters)')
      .refine((value) => !value.includes('\0'), 'Id parameter must not contain NUL'),
  })
  .strict();
