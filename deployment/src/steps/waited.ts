import { z } from 'zod';

const filing = z.object({
  title: z.string(),

  // optional because an outcome recorded under an earlier version holds the text in its fields
  body: z.string().optional(),
  fields: z.record(z.string(), z.unknown()),
});

export const waited = z.object({ type: z.string(), key: z.string(), filing });
