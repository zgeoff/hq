import { z } from 'zod';
import { designMode } from '../steps/design-mode.ts';
import { waited } from '../steps/waited.ts';

export const buildInput = z.object({
  repo: z.string(),
  tell: z.boolean().default(false),
  designMode: designMode.default('agent'),

  // an item filed before boxxy refused a body in fields holds its text here, not in its own body
  body: z.string().optional(),

  acceptance: z.array(z.string()),
  waitsFor: z.array(waited).default([]),

  // the key of the rollout that filed the item
  rollout: z.string().nullable().default(null),

  // the item merges or ends, and never waits for the owner; only the red-main source sets it
  endsUnresolved: z.boolean().default(false),

  // the alert name of an item that the alert-firing source filed, which ends a wait on the owner
  // once its alert clears
  alert: z.string().nullable().default(null),
});
