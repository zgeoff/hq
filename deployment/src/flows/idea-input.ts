import { z } from 'zod';
import { designMode } from '../steps/design-mode.ts';

export const ideaInput = z.object({
  repo: z.string(),
  tell: z.boolean().default(false),
  designMode: designMode.default('agent'),

  // the flow hands this to what it files, and the pools read it on the idea itself
  urgent: z.boolean().default(false),

  // the idea ends only once every item it files has ended, ends `unresolved` in place of holding when
  // triage gives up, and hands this to each item it files
  endsUnresolved: z.boolean().default(false),
});
