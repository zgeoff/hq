import type { StartOutcome } from '@boxxy/model';
import { parseGatewayError } from './parse-gateway-error.ts';

// The host or its machine can't take the session now, or atc started nothing under the key, so
// dispatch returns the attempt and it spends nothing.
const notNowCodes: ReadonlySet<string> = new Set([
  'target_unavailable',
  'host_unavailable',
  'broker_not_ready',
  'github_unavailable',
  'clone_failed',
  'idempotency_key_unknown',
]);

// The spawn may or may not have reached atc. Dispatch reads the attempt, which reads `gone`, and
// starts it again under the same key, which atc answers with the first send's turn.
const unknownCodes: ReadonlySet<string> = new Set([
  'daemon_unavailable',
  'connection_lost',
  'timeout',
  'outcome_unknown',
]);

type Refusal = Exclude<StartOutcome, { readonly kind: 'started' }>;

// Picks the start outcome for a fleet call that threw. Every other atc code is a fault in the
// agent entry, the target or the grant, which a retry repeats, so it refuses with `other`.
export function pickStartRefusal(error: unknown): Refusal {
  const gatewayError = parseGatewayError(error);

  if (gatewayError === null) {
    return { kind: 'unknown', reason: `atc's gateway sent no answer: ${String(error)}` };
  }

  const reason = `atc answered ${gatewayError.code}`;
  const isServerFault = !gatewayError.defined && (gatewayError.status ?? 0) >= 500;

  if (unknownCodes.has(gatewayError.code) || isServerFault) {
    return { kind: 'unknown', reason };
  }

  if (notNowCodes.has(gatewayError.code)) {
    return { kind: 'refused', cause: 'not-now', reason };
  }

  return { kind: 'refused', cause: 'other', reason };
}
