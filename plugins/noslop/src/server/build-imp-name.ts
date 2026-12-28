import { createHash } from 'node:crypto';

// `rv-` and the first 24 hex digits of the attempt ID's SHA-256, so a name says nothing of the run
export function buildImpName(attemptId: string): string {
  return `rv-${createHash('sha256').update(attemptId).digest('hex').slice(0, 24)}`;
}
