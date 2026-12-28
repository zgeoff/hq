import type { merge } from '@boxxy/github';
import type { FlowItem, FlowTools, StepHandle } from '@boxxy/kit';
import type { review } from '@zgeoff/boxxy-noslop';
import type { changedPathsStep } from '@zgeoff/boxxy-paths';
import type { z } from 'zod';
import type { build } from '../steps/build.ts';
import type { design } from '../steps/design.ts';
import type { pullRequest } from '../steps/pull-request.ts';
import type { buildInput } from './build-input.ts';
import type { buildReceives, buildReports } from './constants.ts';

export type ItemTools = FlowTools<Record<string, never>, Record<string, never>>['items'];

export type BuildItem = FlowItem<z.output<typeof buildInput>>;

export type BuildTools = FlowTools<typeof buildReports, typeof buildReceives>;

export interface BuildSteps {
  readonly design: StepHandle<typeof design>;
  readonly build: StepHandle<typeof build>;
  readonly review: StepHandle<typeof review>;
  readonly changedPaths: StepHandle<typeof changedPathsStep>;
  readonly merge: StepHandle<typeof merge>;
}

export type PullRequest = z.output<typeof pullRequest>;

// how far a build got, which an item that ends without asking the owner carries in its value
export interface BuildProgress {
  pullRequest: PullRequest | null;

  // what the next build has to fix; empty once a review passes
  findings: readonly string[];
}

export interface BuildRun {
  readonly type: string;
  readonly item: BuildItem;
  readonly steps: BuildSteps;
  readonly tools: BuildTools;
  readonly progress: BuildProgress;
}
