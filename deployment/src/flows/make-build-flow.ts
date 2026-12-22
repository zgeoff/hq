import { merge } from '@boxxy/github';
import { defineFlow, end, hold } from '@boxxy/kit';
import type { AnyWorker, FlowItem, FlowTools, Recipe, StepHandle } from '@boxxy/kit';
import { review } from '@zgeoff/boxxy-noslop';
import { changedPathsStep } from '@zgeoff/boxxy-paths';
import { z } from 'zod';
import designAttendedPrompt from '../../prompts/design-attended-v2.md' with { type: 'text' };
import { noslopCheck } from '../policy/constants.ts';
import { isOwnerHeld } from '../policy/is-owner-held.ts';
import { changedPathsV1 } from '../recipes/changed-paths-v1.ts';
import { designV3 } from '../recipes/design-v3.ts';
import { mergeSquashV1 } from '../recipes/merge-squash-v1.ts';
import { reviewNoslopV1 } from '../recipes/review-noslop-v1.ts';
import { build } from '../steps/build.ts';
import { design } from '../steps/design.ts';
import type { openItem } from '../steps/open-item.ts';
import { pullRequest } from '../steps/pull-request.ts';
import { buildInput } from './build-input.ts';
import { buildWaitedFiling } from './build-waited-filing.ts';
import {
  attendedDesignMessage,
  designWantedReport,
  designedMessage,
  toJsonl,
} from './constants.ts';
import { fileDesign } from './file-design.ts';
import type { DesignedFor } from './file-design.ts';
import { fillAttendedPrompt } from './fill-attended-prompt.ts';
import { getItemText } from './get-item-text.ts';
import { ignoreRejection } from './ignore-rejection.ts';
import { readSteeringMessage } from './read-steering-message.ts';

const lines = z.array(z.string());

const reports = {
  designWanted: designWantedReport,
  goAheadNeeded: z.object({
    pullRequest,
    head: z.string(),
    paths: lines,
    reply: z.literal('goAhead'),
  }),
  landed: z.object({ pullRequest, commit: z.string() }),
};

const goAhead = z.object({
  pullRequest,
  head: z.string(),
  decision: z.enum(['merge', 'changes', 'stop']),

  // what the owner wants changed; empty unless the decision is `changes`
  findings: lines,
});

type GoAhead = z.output<typeof goAhead>;

const receives = {
  attendedDesign: attendedDesignMessage,
  designed: designedMessage,
  goAhead,
};

const sendBackBudget = 3;
const sendBackCauses = ['review', 'repair', 'stale', 'owner'] as const;
const roundsMax = 1 + sendBackCauses.length * sendBackBudget;

type SendBackCause = (typeof sendBackCauses)[number];

// the design the build reads, as its text or its location, and the acceptance lines that replace
// the item's
interface Designed {
  readonly design: string;
  readonly acceptance: readonly string[];
}

// One build flow per item type, named `build-<type>`, which differ only in the build recipe. A
// `feature` runs the design step first, unless its design is attended.
export function makeBuildFlow(type: string, buildRecipe: Recipe<typeof build, AnyWorker>) {
  return defineFlow({
    name: `build-${type}`,
    input: buildInput,
    steps: { design, build, review, changedPaths: changedPathsStep, merge },
    recipes: {
      design: designV3,
      build: buildRecipe,
      review: reviewNoslopV1,
      changedPaths: changedPathsV1,
      merge: mergeSquashV1,
    },
    reports,
    receives,
    reporters: { designWanted: toJsonl, goAheadNeeded: toJsonl, landed: toJsonl },
    facts: { 'item.held': [toJsonl] },
    async run(item, steps, tools) {
      for (const waited of item.fields.waitsFor) {
        await tools.items.file(waited.type, waited.key, buildWaitedFiling(waited.filing));
      }

      let designed: Designed | null = null;

      if (item.fields.designMode === 'attended' || type === 'feature') {
        const ran =
          item.fields.designMode === 'attended'
            ? await readAttendedDesign(item, tools)
            : await runDesign(item, steps.design, tools);

        if (ran.kind === 'dropped') {
          return end('dropped', { reason: ran.reason });
        }

        if (ran.kind === 'held') {
          return hold(ran.reason, { retry: 'design' });
        }

        designed = ran.designed;
      }

      const notes =
        item.fields.rollout === null
          ? []
          : [`This item is one repo of the rollout ${item.fields.rollout}.`];

      const sendBacks = new Map<SendBackCause, number>();
      const goAheads = new Map<string, GoAhead>();

      // the open items that earlier rounds filed, each as its repo and title
      const filedItems = new Set<string>();

      let findings: string[] = [];
      let findingsFromReview = false;
      let earlierHead: string | null = null;

      const canSendBack = (cause: SendBackCause): boolean => {
        const spent = (sendBacks.get(cause) ?? 0) + 1;

        sendBacks.set(cause, spent);

        return spent <= sendBackBudget;
      };

      for (let round = 1; round <= roundsMax; round += 1) {
        const built = await steps.build.start(
          `build/${round}`,
          {
            repo: item.fields.repo,
            title: item.title,
            body: getItemText(item),
            acceptance: [...(designed?.acceptance ?? item.fields.acceptance)],
            design: designed?.design ?? null,
            findings,
            notes,
          },
          { continues: round > 1 ? `build/${round - 1}` : null },
        );

        if (built.outcome !== 'built') {
          return hold(`build ${built.outcome}`, { retry: `build/${round}` });
        }

        const builtPullRequest = built.value.pullRequest;
        const head = built.value.head;

        fileOpenItems({ item, round, openItems: built.value.openItems, filedItems }, tools);

        // the merge can write to every repo on its list, so a build may name only its own item's
        if (builtPullRequest.repo !== item.fields.repo) {
          return hold('build named a pull request in another repo', { retry: `build/${round}` });
        }

        if (item.fields.rollout !== null && built.value.unusual !== null) {
          return end('flagged', { pullRequest: builtPullRequest, note: built.value.unusual });
        }

        const reviewKey = `review/${round}`;
        const changedKey = `changed-paths/${builtPullRequest.repo}/${builtPullRequest.number}/${head}`;

        const [reviewed, changed] = await Promise.all([
          steps.review.start(reviewKey, {
            pullRequest: builtPullRequest,
            head,
            earlierHead,
            fixes: findingsFromReview,
          }),
          steps.changedPaths.start(changedKey, { pullRequest: builtPullRequest, head }),
        ]);

        earlierHead = head;

        // review's contract: a result for another head ends failed, which the process can't check
        if (reviewed.outcome === 'changes-requested' && reviewed.value.head === head) {
          if (!canSendBack('review')) {
            return hold('rounds used up');
          }

          findings = reviewed.value.findings;
          findingsFromReview = true;
          continue;
        }

        if (reviewed.outcome !== 'passed' || changed.outcome !== 'listed') {
          // changed-paths has no answer but `listed`, so only the review can be the one that failed
          return hold('review or changed-paths failed', { retry: reviewKey });
        }

        findingsFromReview = false;

        if (changed.value.truncated || changed.value.paths.some(isOwnerHeld)) {
          const at = `${builtPullRequest.repo}/${builtPullRequest.number}/${head}`;

          tools.reports.goAheadNeeded.send(`go-ahead/${at}`, {
            pullRequest: builtPullRequest,
            head,
            paths: changed.value.paths.filter(isOwnerHeld),
            reply: 'goAhead',
          });

          let answer = goAheads.get(at);

          if (answer === undefined) {
            answer = await readSteeringMessage(
              () => tools.messages.next('goAhead'),
              (value) => isSameHead(value, builtPullRequest, head),
            );

            goAheads.set(at, answer);
          }

          if (answer.decision === 'stop') {
            return end('stopped');
          }

          if (answer.decision === 'changes') {
            if (!canSendBack('owner')) {
              return hold('rounds used up');
            }

            findings = answer.findings;
            continue;
          }
        }

        const mergeKey = `merge/${head}/${round}`;

        const merged = await steps.merge.start(mergeKey, {
          pullRequest: builtPullRequest,
          heads: [head, reviewed.value.head, changed.value.head],
          checks: [noslopCheck],
        });

        if (merged.outcome === 'merged') {
          if (item.fields.tell) {
            tools.reports.landed.send('landed', {
              pullRequest: builtPullRequest,
              commit: merged.value.commit,
            });
          }

          return end('merged');
        }

        if (merged.outcome === 'repair') {
          if (!canSendBack('repair')) {
            return hold('rounds used up');
          }

          findings = buildRepairFindings(merged.value.cause, merged.value.failed);
          continue;
        }

        if (merged.outcome === 'stale') {
          if (!canSendBack('stale')) {
            return hold('rounds used up');
          }

          findings = [
            `The pull request's head moved to ${merged.value.head} before the merge. Check the head, then push.`,
          ];

          continue;
        }

        // a merge a setting refused, such as a repo off the merge list, runs again on a retry
        return hold(`merge ${merged.outcome}`, { retry: mergeKey });
      }

      return hold('rounds used up');
    },
  });
}

type BuildItem = FlowItem<z.output<typeof buildInput>>;

type BuildTools = FlowTools<typeof reports, typeof receives>;

type DesignRan =
  | { readonly kind: 'designed'; readonly designed: Designed }
  | { readonly kind: 'dropped'; readonly reason: string }
  | { readonly kind: 'held'; readonly reason: string };

// Asks for an attended design session, waits for the owner's answer, and files the design it
// carries as an agent's design is filed.
async function readAttendedDesign(item: BuildItem, tools: BuildTools): Promise<DesignRan> {
  tools.reports.designWanted.send('design-session', {
    item: item.key,
    title: item.title,
    repo: item.fields.repo,
    prompt: fillAttendedPrompt(designAttendedPrompt, {
      item: item.key,
      repo: item.fields.repo,
      title: item.title,
      body: getItemText(item),
      acceptance: item.fields.acceptance,
    }),
    reply: 'attendedDesign',
  });

  const received = await readSteeringMessage(() => tools.messages.next('attendedDesign'));

  if (received.outcome === 'dropped') {
    return { kind: 'dropped', reason: received.reason };
  }

  await fileDesign(describeDesignedFor(item), received, tools.items);

  return {
    kind: 'designed',
    designed: { design: received.location ?? received.text, acceptance: received.acceptance },
  };
}

function describeDesignedFor(item: BuildItem): DesignedFor {
  const { body: _, ...itemFields } = item.fields;

  return {
    key: item.key,
    type: item.type,
    title: item.title,
    text: getItemText(item),
    repo: item.fields.repo,
    tell: item.fields.tell,
    fields: itemFields,
  };
}

// Runs the design step, files its parts ready to build and its follow-ups as ideas, and waits for
// each part the item itself waits on.
async function runDesign(
  item: BuildItem,
  designStep: StepHandle<typeof design>,
  tools: BuildTools,
): Promise<DesignRan> {
  const ran = await designStep.start('design', {
    repo: item.fields.repo,
    title: item.title,
    body: getItemText(item),
    acceptance: item.fields.acceptance,
  });

  if (ran.outcome !== 'designed') {
    return { kind: 'held', reason: `design ${ran.outcome}` };
  }

  await fileDesign(describeDesignedFor(item), ran.value, tools.items);

  return {
    kind: 'designed',
    designed: { design: ran.value.location ?? ran.value.text, acceptance: ran.value.acceptance },
  };
}

interface OpenItemsReport {
  readonly item: BuildItem;
  readonly round: number;
  readonly openItems: readonly z.output<typeof openItem>[];

  // the items filed so far, which each filing adds to
  readonly filedItems: Set<string>;
}

// Files each open item as an idea, in the repo its fix belongs in, without waiting on it. A builder
// reports the same item again in a later round, so a title already filed for that repo is skipped.
function fileOpenItems(report: OpenItemsReport, tools: BuildTools): void {
  for (const [index, found] of report.openItems.entries()) {
    const repo = found.repo ?? report.item.fields.repo;
    const filed = JSON.stringify([repo, found.title]);

    if (!report.filedItems.has(filed)) {
      report.filedItems.add(filed);

      ignoreRejection(
        tools.items.file(
          'idea',
          `${report.item.key}/build/${report.round}/open-item-${index + 1}`,
          {
            title: found.title,
            body: found.body,
            fields: { repo },
          },
        ),
        'filing never rejects, and the flow does not wait for the filed item to end',
      );
    }
  }
}

type PullRequest = z.output<typeof pullRequest>;

function isSameHead(answer: GoAhead, target: PullRequest, head: string): boolean {
  return (
    answer.pullRequest.repo === target.repo &&
    answer.pullRequest.number === target.number &&
    answer.head === head
  );
}

function buildRepairFindings(cause: 'conflict' | 'checks-red', failed: readonly string[]) {
  return cause === 'conflict'
    ? ['The pull request conflicts with its base branch. Rebase, fix the conflict, then push.']
    : [`These required checks failed at the head: ${failed.join(', ')}. Fix each one, then push.`];
}
