import type { merge } from '@boxxy/github';
import { end, hold } from '@boxxy/kit';
import type { StepHandle, StepResult, Verdict } from '@boxxy/kit';
import type { review } from '@zgeoff/boxxy-noslop';
import type { z } from 'zod';
import designAttendedPrompt from '../../prompts/design-attended-v2.md' with { type: 'text' };
import { noslopCheck } from '../policy/constants.ts';
import { isOwnerHeld } from '../policy/is-owner-held.ts';
import { buildTimeoutMinutes } from '../recipes/constants.ts';
import type { build } from '../steps/build.ts';
import type { design } from '../steps/design.ts';
import { buildBranchName } from './build-branch-name.ts';
import { buildWaitedFiling } from './build-waited-filing.ts';
import type { buildReports, goAheadMessage } from './constants.ts';
import { describeDesignedFor } from './describe-designed-for.ts';
import { fileDesign } from './file-design.ts';
import { fileOpenItems } from './file-open-items.ts';
import { fillAttendedPrompt } from './fill-attended-prompt.ts';
import { getItemText } from './get-item-text.ts';
import { readSteeringMessage } from './read-steering-message.ts';
import { readUnblockOrCleared } from './read-unblock-or-cleared.ts';
import type { UnblockOrCleared } from './read-unblock-or-cleared.ts';
import { readUnblock } from './read-unblock.ts';
import { sendBuildBlocked } from './send-build-blocked.ts';
import type { BuildItem, BuildProgress, BuildRun, BuildTools, PullRequest } from './types.ts';
import type { AlertClearedValue } from './watch-alert-cleared.ts';
import { watchAlertCleared } from './watch-alert-cleared.ts';

// the design the build reads, as its text or its location, and the acceptance lines that replace
// the item's
interface Designed {
  readonly design: string;
  readonly acceptance: readonly string[];
}

type SendBackCause = z.output<typeof buildReports.rulingNeeded>['cause'];

type GoAhead = z.output<typeof goAheadMessage>;

// the owner's go-ahead for each head, and the key of the report that asks for it once a ruling has
// set an earlier answer aside
interface GoAheads {
  readonly answers: Map<string, GoAhead>;
  readonly reportKeys: Map<string, string>;
}

// what comes of a reviewed head: the flow's verdict, or findings for a build or for the owner
type Landing =
  | { readonly kind: 'over'; readonly verdict: Verdict }
  | {
      readonly kind: 'send-back' | 'ask';
      readonly cause: SendBackCause;
      readonly findings: readonly string[];
    };

// how many times each cause sends a build back before the flow asks the owner for a ruling
const sendBackBudget = 3;

// Runs the design an item needs, then its rounds of build, review and changed-paths until a merge
// lands it.
export async function runBuild(target: BuildRun): Promise<Verdict> {
  const type = target.type;
  const item = target.item;
  const steps = target.steps;
  const tools = target.tools;
  const progress = target.progress;
  const alertCleared = watchAlertCleared(tools);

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

  const goAheads: GoAheads = { answers: new Map(), reportKeys: new Map() };

  // a note for each open item an earlier round filed. The next build gets them, because it can
  // report the same work under another title, which would be filed again
  const filedNotes = new Map<string, string>();

  let reviewedNumber: number | null = null;
  let earlierHead: string | null = null;
  let rulingsAsked = 0;

  const canSendBack = (cause: SendBackCause): boolean => {
    const spent = (sendBacks.get(cause) ?? 0) + 1;

    sendBacks.set(cause, spent);

    return spent <= sendBackBudget;
  };

  // each pass starts a build under a new key, so the loop stops at the first one with no result
  for (let round = 1; ; round += 1) {
    const built = await steps.build.start(
      `build/${round}`,
      {
        repo: item.fields.repo,
        title: item.title,
        body: getItemText(item),
        acceptance: [...(designed?.acceptance ?? item.fields.acceptance)],
        design: designed?.design ?? null,
        findings: [...progress.findings],
        notes: [...notes, ...filedNotes.values()],
        branch: buildBranchName(item.key),
        timeLimitMinutes: buildTimeoutMinutes,
      },
      { continues: round > 1 ? `build/${round - 1}` : null },
    );

    if (built.outcome === 'blocked') {
      const unresolved = progress.findings;

      if (built.value.pullRequest) {
        updateProgress(progress, built.value.pullRequest);
      }

      const waited = await readBlockedAnswer(item, `build/${round}`, built.value, {
        tools,
        alertCleared,
      });

      if (waited.kind === 'cleared') {
        return end('cleared', { ...waited.cleared, pullRequest: progress.pullRequest });
      }

      const answer = waited.answer;

      if (answer.decision === 'stop') {
        return end('stopped');
      }

      // the reason goes along because the next build runs in a fresh session when the blocked one
      // is gone. What the owner adds is new work, so it gets a review
      progress.findings = [
        ...unresolved,
        `The last build ended blocked: ${built.value.reason}`,
        ...answer.findings,
      ];

      reviewedNumber = null;
      continue;
    }

    if (built.outcome !== 'built') {
      return hold(`build ${built.outcome}`, { retry: `build/${round}` });
    }

    const builtPullRequest = built.value.pullRequest;
    const head = built.value.head;

    updateProgress(progress, builtPullRequest);

    // the merge can write to every repo on its list, so a build may name only its own item's
    if (builtPullRequest.repo !== item.fields.repo) {
      return hold('build named a pull request in another repo', { retry: `build/${round}` });
    }

    // after the hold above, because a retried build keeps the items its first try filed, so the
    // notes could name work that nobody filed
    fileOpenItems({ item, round, openItems: built.value.openItems, filedNotes }, tools.items);

    if (item.fields.rollout !== null && built.value.unusual !== null) {
      return end('flagged', { pullRequest: builtPullRequest, note: built.value.unusual });
    }

    const reviewKey = `review/${round}`;
    const changedKey = `changed-paths/${builtPullRequest.repo}/${builtPullRequest.number}/${head}`;

    // one full review of the pull request, then only re-checks of the findings still open. noslop
    // passes a re-check of a pull request no review covered, so another one gets its own review
    const reviewRun = steps.review.start(reviewKey, {
      pullRequest: builtPullRequest,
      head,
      earlierHead,
      fixes: reviewedNumber === builtPullRequest.number,
    });

    // read before changed-paths starts, which may end the item with the findings still open
    progress.findings = pickOpenFindings(reviewRun.get(), head, progress.findings);

    const [reviewed, changed] = await Promise.all([
      reviewRun,
      steps.changedPaths.start(changedKey, { pullRequest: builtPullRequest, head }),
    ]);

    earlierHead = head;

    if (reviewed.outcome !== 'failed') {
      reviewedNumber = builtPullRequest.number;
    }

    // review's contract: a result for another head ends failed, which the process can't check
    const requested =
      reviewed.outcome === 'changes-requested' && reviewed.value.head === head
        ? reviewed.value.findings
        : null;

    if (changed.outcome !== 'listed' || (requested === null && reviewed.outcome !== 'passed')) {
      // changed-paths has no answer but `listed`, so only the review can be the one that failed
      return hold('review or changed-paths failed', { retry: reviewKey });
    }

    const land = (reviewedHead: string, mergeKey: string): Promise<Landing> =>
      landHead(
        {
          item,
          pullRequest: builtPullRequest,
          head,
          heads: [head, reviewedHead, changed.value.head],
          ownerHeld: changed.value.paths.filter(isOwnerHeld),
          isTruncated: changed.value.truncated,
          mergeKey,
          goAheads,
          changedFromRequest: built.value.changedFromRequest ?? null,
        },
        steps.merge,
        tools,
      );

    let landing: Landing =
      requested === null && reviewed.outcome === 'passed'
        ? await land(reviewed.value.head, `merge/${head}/${round}`)
        : { kind: 'send-back', cause: 'review', findings: requested ?? [] };

    // a send-back past its cause's budget asks the owner, as does a re-check he asked for that
    // found something
    while (
      landing.kind === 'ask' ||
      (landing.kind === 'send-back' && !canSendBack(landing.cause))
    ) {
      rulingsAsked += 1;

      const answer = await readRuling(
        {
          pullRequest: builtPullRequest,
          head,
          cause: landing.cause,
          findings: landing.findings,
          asked: rulingsAsked,
        },
        tools,
      );

      if (answer.decision === 'stop') {
        return end('stopped');
      }

      forgetSendBack(goAheads, nameHead(builtPullRequest, head), rulingsAsked);

      if (answer.decision === 'changes') {
        sendBacks.clear();

        landing = { kind: 'send-back', cause: 'owner', findings: answer.findings };
        break;
      }

      // the owner answered a finding in its thread before he sent this, so judge it again
      const rechecked = await steps.review.start(`${reviewKey}/ruling-${rulingsAsked}`, {
        pullRequest: builtPullRequest,
        head,
        earlierHead: head,
        fixes: true,
      });

      if (rechecked.outcome === 'passed') {
        landing = await land(rechecked.value.head, `merge/${head}/${round}/ruling-${rulingsAsked}`);
      } else if (rechecked.outcome === 'changes-requested') {
        // findings of another head would go out under this one's name
        const open =
          rechecked.value.head === head
            ? rechecked.value.findings
            : [
                ...new Set([
                  ...landing.findings,
                  `The pull request's head moved to ${rechecked.value.head}, and the re-check read that commit. Send changes to have the builder check it.`,
                ]),
              ];

        landing = { kind: 'ask', cause: landing.cause, findings: open };
      }
    }

    if (landing.kind === 'over') {
      return landing.verdict;
    }

    progress.findings = landing.findings;

    // changes the owner asked for are new work, so they get a review of what changed
    if (landing.cause === 'owner') {
      reviewedNumber = null;
    }
  }
}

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

  await fileDesign(describeDesignedFor(item), received, 'attended', tools.items);

  return {
    kind: 'designed',
    designed: { design: received.location ?? received.text, acceptance: received.acceptance },
  };
}

// Runs the design step, files its parts ready to build, and waits for each part the item itself
// waits on.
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

  await fileDesign(describeDesignedFor(item), ran.value, 'agent', tools.items);

  return {
    kind: 'designed',
    designed: { design: ran.value.location ?? ran.value.text, acceptance: ran.value.acceptance },
  };
}

// Moves the progress to the pull request a build names. Findings belong to the pull request they were
// raised on, so another one starts with none.
function updateProgress(progress: BuildProgress, named: PullRequest): void {
  const earlier = progress.pullRequest;

  if (earlier !== null && (earlier.repo !== named.repo || earlier.number !== named.number)) {
    progress.findings = [];
  }

  progress.pullRequest = named;
}

interface BlockedWaits {
  readonly tools: BuildTools;
  readonly alertCleared: () => Promise<AlertClearedValue>;
}

// The owner's answer to a blocked build. An item that the alert-firing source filed also ends on the
// alert feed's word that its alert cleared.
async function readBlockedAnswer(
  item: BuildItem,
  key: string,
  blocked: z.output<typeof build.outcomes.blocked>,
  waits: BlockedWaits,
): Promise<UnblockOrCleared> {
  if (item.fields.alert !== null && blocked.cause === 'waiting-for-alert-clear') {
    return { kind: 'cleared', cleared: await waits.alertCleared() };
  }

  sendBuildBlocked(key, blocked, waits.tools);

  if (item.fields.alert !== null) {
    return readUnblockOrCleared(key, waits.alertCleared(), waits.tools);
  }

  return { kind: 'answered', answer: await readUnblock(key, waits.tools) };
}

// The findings open once a head's review ends: none after a pass, the ones it asks for, or the
// earlier ones when it said nothing about this head.
function pickOpenFindings(
  reviewed: StepResult<typeof review> | undefined,
  head: string,
  earlier: readonly string[],
): readonly string[] {
  if (reviewed?.outcome === 'passed') {
    return [];
  }

  return reviewed?.outcome === 'changes-requested' && reviewed.value.head === head
    ? reviewed.value.findings
    : earlier;
}

interface HeadToLand {
  readonly item: BuildItem;
  readonly pullRequest: PullRequest;
  readonly head: string;

  // the heads the build pushed, the review read and changed-paths listed
  readonly heads: string[];
  readonly ownerHeld: string[];

  // GitHub cut the list of changed paths short
  readonly isTruncated: boolean;
  readonly mergeKey: string;
  readonly goAheads: GoAheads;

  // what the request got wrong and what was built instead
  readonly changedFromRequest: string | null;
}

// Gets the owner's go-ahead for a head that needs one, then merges it.
async function landHead(
  target: HeadToLand,
  mergeStep: StepHandle<typeof merge>,
  tools: BuildTools,
): Promise<Landing> {
  if (target.isTruncated || target.ownerHeld.length > 0) {
    const answer = await readGoAhead(target, tools);

    if (answer.decision === 'stop') {
      return { kind: 'over', verdict: end('stopped') };
    }

    if (answer.decision === 'changes') {
      return { kind: 'send-back', cause: 'owner', findings: answer.findings };
    }
  }

  const merged = await mergeStep.start(target.mergeKey, {
    pullRequest: target.pullRequest,
    heads: target.heads,
    checks: [noslopCheck],
  });

  if (merged.outcome === 'merged') {
    if (target.item.fields.tell) {
      tools.reports.landed.send('landed', {
        pullRequest: target.pullRequest,
        commit: merged.value.commit,
      });
    }

    const verdict =
      target.changedFromRequest === null
        ? end('merged')
        : end('merged', { changedFromRequest: target.changedFromRequest });

    return { kind: 'over', verdict };
  }

  if (merged.outcome === 'repair') {
    return {
      kind: 'send-back',
      cause: 'repair',
      findings: buildRepairFindings(merged.value.cause, merged.value.failed),
    };
  }

  if (merged.outcome === 'stale') {
    return {
      kind: 'send-back',
      cause: 'stale',
      findings: [
        `The pull request's head moved to ${merged.value.head} before the merge. Check the head, then push.`,
      ],
    };
  }

  const reason =
    merged.outcome === 'blocked' || merged.outcome === 'refused'
      ? `merge ${merged.outcome}: ${merged.value.reason}`
      : `merge ${merged.outcome}`;

  // a merge a setting refused, such as a repo off the merge list, runs again on a retry
  return { kind: 'over', verdict: hold(reason, { retry: target.mergeKey }) };
}

// The go-ahead for a head, asked for once and kept, so a later round on the same head reuses it.
async function readGoAhead(target: HeadToLand, tools: BuildTools): Promise<GoAhead> {
  const at = nameHead(target.pullRequest, target.head);

  tools.reports.goAheadNeeded.send(target.goAheads.reportKeys.get(at) ?? `go-ahead/${at}`, {
    pullRequest: target.pullRequest,
    head: target.head,
    paths: target.ownerHeld,
    reply: 'goAhead',
  });

  const kept = target.goAheads.answers.get(at);

  if (kept !== undefined) {
    return kept;
  }

  const answer = await readSteeringMessage(
    () => tools.messages.next('goAhead'),
    (value) => isSameHead(value, target.pullRequest, target.head),
  );

  target.goAheads.answers.set(at, answer);

  return answer;
}

function nameHead(target: PullRequest, head: string): string {
  return `${target.repo}/${target.number}/${head}`;
}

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

interface RulingAsk {
  readonly pullRequest: PullRequest;
  readonly head: string;
  readonly cause: SendBackCause;
  readonly findings: readonly string[];

  // how many rulings the item has asked for, this one included
  readonly asked: number;
}

// Asks the owner to rule on a head, and waits for his answer to this ask.
function readRuling(ask: RulingAsk, tools: BuildTools): Promise<GoAhead> {
  tools.reports.rulingNeeded.send(`ruling/${nameHead(ask.pullRequest, ask.head)}/${ask.asked}`, {
    pullRequest: ask.pullRequest,
    head: ask.head,
    cause: ask.cause,
    findings: [...ask.findings],
    reply: 'ruling',
  });

  return readSteeringMessage(
    () => tools.messages.next('ruling'),
    (value) => isSameHead(value, ask.pullRequest, ask.head),
  );
}

// A ruling sets aside a go-ahead that sent the build back, so the owner is asked again about that
// head, under a new key.
function forgetSendBack(goAheads: GoAheads, at: string, rulingsAsked: number): void {
  if (goAheads.answers.get(at)?.decision === 'changes') {
    goAheads.answers.delete(at);
    goAheads.reportKeys.set(at, `go-ahead/${at}/ruling-${rulingsAsked}`);
  }
}
