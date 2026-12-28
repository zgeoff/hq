import type { ProcessExit, ProcessOutcome } from '@boxxy/kit/server';
import { z } from 'zod';
import type { review } from '../review.ts';

type ReviewOutcome = ProcessOutcome<typeof review>;

// The fields of noslop's review result that the outcome reads. noslop's own schema is stricter;
// this one ignores the rest, so a field noslop adds changes nothing here.
const tokensSchema = z.object({
  input: z.number(),
  cachedInput: z.number(),
  cacheWrite: z.number(),
  output: z.number(),
});

const callSchema = z.object({
  adapter: z.string(),
  model: z.string().nullable(),
  tokens: tokensSchema,
});

const anchorSchema = z.object({ path: z.string(), startLine: z.number() });
const findingSchema = z.object({ id: z.string(), title: z.string(), anchor: anchorSchema });
const failedCallSchema = z.object({ id: z.string(), reason: z.string() });

// the answer noslop judged, which is a reason unless its kind is `fixed`
const judgedAnswerSchema = z.object({ kind: z.string() });

const fixCheckSchema = z.object({
  findingID: z.string(),
  fixed: z.boolean(),
  reason: z.string(),
  answer: judgedAnswerSchema.optional(),
});

const unjudgedFixSchema = z.object({
  findingID: z.string(),
  reason: z.string(),
  answer: judgedAnswerSchema.optional(),
});

const pullRequestSchema = z.object({ owner: z.string(), repo: z.string(), number: z.number() });

const noslopResultSchema = z.object({
  pullRequest: pullRequestSchema,
  head: z.string(),
  calls: z.array(callSchema),
  findings: z.array(findingSchema),
  failedCalls: z.array(failedCallSchema),
  fixChecks: z.array(fixCheckSchema).default([]),
  unjudgedFixes: z.array(unjudgedFixSchema).default([]),
});

const openFindingSchema = z.object({
  id: z.string(),
  title: z.string(),
  reason: z.string(),

  // parsed apart, so an answer it can't read only shortens the finding's line
  answer: z.unknown().optional(),
});

const noslopCheckSchema = z.object({
  conclusion: z.enum(['success', 'failure']),
  title: z.string(),
  open: z.array(openFindingSchema),
});

export interface ParsedNoslopReview {
  readonly kind: 'review';

  // `owner/name`
  readonly repo: string;
  readonly number: number;
  readonly head: string;
  readonly usage: ReviewUsage;
  readonly result: NoslopResult;
}

// output that holds no result the reader can use, with what the schema found wrong
interface UnreadNoslopReview {
  readonly kind: 'unread';
  readonly problem: string;
}

export function parseNoslopReview(stdout: string): ParsedNoslopReview | UnreadNoslopReview {
  const parsed = noslopResultSchema.safeParse(parseJSONText(stdout));

  if (!parsed.success) {
    return { kind: 'unread', problem: z.prettifyError(parsed.error) };
  }

  const result = parsed.data;

  return {
    kind: 'review',
    repo: `${result.pullRequest.owner}/${result.pullRequest.repo}`,
    number: result.pullRequest.number,
    head: result.head,
    usage: buildUsage(result.calls),
    result,
  };
}

// Each finding still open asks for changes, an earlier round's too, because it keeps the pull
// request's noslop check red. A failed model call leaves the review partial, so the review fails and
// runs again.
export function readNoslopResult(
  exit: ProcessExit,
  runCheck: (repo: string, number: number) => Promise<ProcessExit>,
): Promise<ReviewOutcome> {
  return readNoslopOutcome(parseNoslopReview(exit.stdout), exit, runCheck);
}

// the same, for a caller that has already parsed the output
export async function readNoslopOutcome(
  parsed: ParsedNoslopReview | UnreadNoslopReview,
  exit: ProcessExit,
  runCheck: (repo: string, number: number) => Promise<ProcessExit>,
): Promise<ReviewOutcome> {
  if (parsed.kind === 'unread') {
    return {
      result: { outcome: 'failed', value: { reason: buildUnreadReason(exit, parsed.problem) } },
    };
  }

  const result = parsed.result;
  const usage = parsed.usage;

  // noslop prints its result before its reporters run, and exits 1 when one fails, so a readable
  // result with a failed exit is a review that noslop didn't post.
  if (exit.code !== 0) {
    return {
      result: {
        outcome: 'failed',
        value: {
          reason: `noslop exited ${exit.code} after its review of ${result.head}. Its last error line: ${getLastErrorLine(exit)}`,
        },
      },
      usage,
    };
  }

  if (result.failedCalls.length > 0) {
    const reasons = result.failedCalls.map((call) => `${call.id}: ${call.reason}`).join('; ');

    return {
      result: {
        outcome: 'failed',
        value: { reason: `noslop's review of ${result.head} is partial: ${reasons}` },
      },
      usage,
    };
  }

  const checkExit = await runCheck(parsed.repo, parsed.number);

  const check = noslopCheckSchema.safeParse(parseJSONText(checkExit.stdout));

  if (!check.success) {
    return {
      result: {
        outcome: 'failed',
        value: {
          reason: `noslop's check after its review of ${result.head} exited ${checkExit.code} with no result it could read. Its last error line: ${getLastErrorLine(checkExit)}`,
        },
      },
      usage,
    };
  }

  // a reason or an answer can run over several lines, and each finding is one
  const findings = [
    ...collectFindings(result, check.data),
    ...collectOpenFindings(result, check.data),
  ].map((finding) => finding.replaceAll(/\s*[\n\r\p{Zl}\p{Zp}]\s*/gu, ' '));

  if (findings.length > 0) {
    return {
      result: { outcome: 'changes-requested', value: { head: result.head, findings } },
      usage,
    };
  }

  return { result: { outcome: 'passed', value: { head: result.head } }, usage };
}

function parseJSONText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function buildUnreadReason(exit: ProcessExit, problem: string): string {
  return `noslop exited ${exit.code} with no review result it could read (${problem}). Its last error line: ${getLastErrorLine(exit)}`;
}

function getLastErrorLine(exit: ProcessExit): string {
  return exit.stderr.trim().split('\n').at(-1) ?? '';
}

type NoslopResult = z.output<typeof noslopResultSchema>;

type ReviewUsage = NonNullable<ReviewOutcome['usage']>;

function buildUsage(calls: NoslopResult['calls']): ReviewUsage {
  return { kind: 'reported', models: collectModelUsage(calls), cost: null };
}

type ModelUsage = Extract<
  NonNullable<ReviewOutcome['usage']>,
  { kind: 'reported' }
>['models'][number];

// each noslop adapter's provider, as OpenTelemetry's `gen_ai.provider.name` names it
const providers: Readonly<Record<string, string>> = { codex: 'openai', claude: 'anthropic' };

// noslop counts an input token read from the cache apart from its input count, and boxxy counts it
// inside, so the input adds the two.
function collectModelUsage(calls: NoslopResult['calls']): ModelUsage[] {
  const byModel = new Map<string, ModelUsage>();

  for (const call of calls) {
    const provider = providers[call.adapter] ?? call.adapter;
    const model = call.model ?? 'unknown';
    const key = `${provider}/${model}`;
    const earlier = byModel.get(key);

    byModel.set(key, {
      provider,
      model,
      inputTokens: (earlier?.inputTokens ?? 0) + call.tokens.input + call.tokens.cachedInput,
      outputTokens: (earlier?.outputTokens ?? 0) + call.tokens.output,
      cacheReadInputTokens: (earlier?.cacheReadInputTokens ?? 0) + call.tokens.cachedInput,
      cacheWriteInputTokens: (earlier?.cacheWriteInputTokens ?? 0) + call.tokens.cacheWrite,
    });
  }

  return [...byModel.values()];
}

type NoslopCheck = z.output<typeof noslopCheckSchema>;

function collectFindings(result: NoslopResult, check: NoslopCheck): string[] {
  const answers = new Map(check.open.map((finding) => [finding.id, formatAnswer(finding.answer)]));

  return [
    ...result.findings.map(
      (finding) =>
        `${finding.anchor.path}:${finding.anchor.startLine} ${finding.title}${answers.get(finding.id) ?? ''}`,
    ),
    ...result.fixChecks
      .filter((fix) => !fix.fixed)
      .map(
        (fix) =>
          `${isReason(fix.answer) ? `noslop did not accept the reason on finding ${fix.findingID}` : `The fix of finding ${fix.findingID} does not hold`}: ${fix.reason}${answers.get(fix.findingID) ?? ''}`,
      ),
    ...result.unjudgedFixes.map(
      (fix) =>
        `noslop could not judge the ${isReason(fix.answer) ? 'reason on' : 'fix of'} finding ${fix.findingID}: ${fix.reason}${answers.get(fix.findingID) ?? ''}`,
    ),
  ];
}

// the latest answer in the finding's thread, which an older noslop leaves out
const answerSchema = z.object({ kind: z.string(), text: z.string() });

// What a finding's line ends with when the check gives its latest answer, so a reader sees both
// sides. Only a `fixed` answer may have empty text.
function formatAnswer(answer: unknown): string {
  const parsed = answerSchema.safeParse(answer);

  if (!parsed.success) {
    return '';
  }

  const text = parsed.data.text === '' ? '' : `: ${parsed.data.text}`;

  return ` (latest answer, ${parsed.data.kind}${text})`;
}

// a check that names no answer read a `fixed` one
function isReason(answer: z.output<typeof judgedAnswerSchema> | undefined): boolean {
  return answer !== undefined && answer.kind !== 'fixed';
}

// The findings the check holds open that the review's own lines don't name, each with the reason
// noslop gives. A check can also fail with no open finding, such as on a comment it can't read, and
// then its title says why.
function collectOpenFindings(result: NoslopResult, check: NoslopCheck): string[] {
  if (check.conclusion === 'failure' && check.open.length === 0) {
    return [`noslop's check fails: ${check.title}`];
  }

  const named = new Set([
    ...result.findings.map((finding) => finding.id),
    ...result.fixChecks.filter((fix) => !fix.fixed).map((fix) => fix.findingID),
    ...result.unjudgedFixes.map((fix) => fix.findingID),
  ]);

  return check.open
    .filter((finding) => !named.has(finding.id))
    .map(
      (finding) =>
        `noslop still holds the finding ${finding.id} open, "${finding.title}": ${finding.reason}. Reply in its thread on the pull request with an answer noslop takes.${formatAnswer(finding.answer)}`,
    );
}
