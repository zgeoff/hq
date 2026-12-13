import { createHash } from 'node:crypto';
import { factSchema } from '@boxxy/model';
import type { Fact } from '@boxxy/model';
import { buildEntityID, buildEventFactID, toStreamName } from '@pepys/kit';
import type { Delivery, PendingFact, Received, Result, SourceContext } from '@pepys/kit';
import { z } from 'zod';
import { boxxyFamilies } from './boxxy-families.ts';

// After a store restore, a different fact can reuse an earlier sequence.
export function readBoxxyFacts(delivery: Delivery, source: Pick<SourceContext, 'name'>): Received {
  const json = parseJSON(new TextDecoder().decode(delivery.body));

  if (!json.ok) {
    return { kind: 'refused', status: 400, reason: 'the body is not JSON' };
  }

  const sent = z.array(z.unknown()).safeParse(json.value);

  if (!sent.success) {
    return { kind: 'refused', status: 422, reason: 'the body is not a list of facts' };
  }

  const facts: PendingFact[] = [];

  for (const [index, payload] of sent.data.entries()) {
    const built = buildPendingFact(payload, source.name);

    if (!built.ok) {
      return { kind: 'refused', status: 422, reason: `fact ${index}: ${built.failure}` };
    }

    facts.push(built.value);
  }

  return { kind: 'batch', batch: { facts } };
}

function parseJSON(text: string): Result<unknown, null> {
  try {
    const value: unknown = JSON.parse(text);

    return { ok: true, value };
  } catch {
    return { ok: false, failure: null };
  }
}

function buildPendingFact(payload: unknown, sourceName: string): Result<PendingFact, string> {
  const parsed = factSchema.safeParse(payload);

  if (!parsed.success) {
    return { ok: false, failure: z.prettifyError(parsed.error) };
  }

  const fact = parsed.data;
  const type = `boxxy.${fact.type}`;

  const family = Object.values(boxxyFamilies).find((candidate) =>
    Object.hasOwn(candidate.types, type),
  );

  const entity = buildFactEntity(fact);

  if (family === undefined) {
    return { ok: false, failure: `the source has no fact type ${type}` };
  }

  if (!entity.ok) {
    return { ok: false, failure: `the fact gives no entity ID: ${entity.failure.reason}` };
  }

  return {
    ok: true,
    value: {
      stream: toStreamName(family.stream),
      fact: {
        id: buildEventFactID({
          source: sourceName,
          event: `${fact.sequence}:${createHash('sha256').update(JSON.stringify(fact)).digest('hex')}`,
        }),
        type,
        v: 1,
        api: family.api,
        entity: entity.value,
        at: fact.at,
        payload,
      },
      blobs: [],
    },
  };
}

// An attempt's fact is about the attempt, any other item's fact about the item, and a fact about
// no item about the deployment version it was decided under. Boxxy gives an empty version to a
// call it refused before any version was live, and pepys takes no empty ID, so that one is `none`.
function buildFactEntity(fact: Fact): ReturnType<typeof buildEntityID> {
  if ('attempt' in fact) {
    return buildEntityID({ source: 'boxxy', kind: 'attempt', id: fact.attempt.attemptId });
  }

  if (fact.item !== null) {
    return buildEntityID({ source: 'boxxy', kind: 'item', id: fact.item });
  }

  return buildEntityID({ source: 'boxxy', kind: 'version', id: fact.version || 'none' });
}
