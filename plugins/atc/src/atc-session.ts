import { defineWorker, deploymentFile } from '@boxxy/kit';
import { z } from 'zod';

const names = z.array(z.string());

export const atcSession = defineWorker({
  name: 'atc-session',
  settings: z.object({
    // an atc agent entry: the harness, its credential and its defaults
    agent: z.string(),

    // the atc daemon the session starts on, by its name at the gateway; left out, the gateway's
    // default daemon
    daemon: z.string().optional(),

    // the daemon's target the session runs on, such as an imp target
    target: z.string(),
    model: z.string(),
    effort: z.enum(['low', 'medium', 'high', 'max']),

    // a Liquid template that reads the run's input
    prompt: deploymentFile(),

    // skill names from the deployment's pinned skills source
    skills: names,

    // the agent's whole built-in tool inventory
    tools: names,
  }),
  can: { continue: true },
  effects: 'write',
});
