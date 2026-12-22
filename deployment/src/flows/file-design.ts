import type { FlowTools } from '@boxxy/kit';
import type { z } from 'zod';
import { managedRepos } from '../policy/constants.ts';
import type { design } from '../steps/design.ts';
import { ignoreRejection } from './ignore-rejection.ts';

type Designed = z.output<typeof design.outcomes.designed>;

type ItemTools = FlowTools<Record<string, never>, Record<string, never>>['items'];

// the item type that builds a part a design files, from the design in the part's body
const partType = 'designed-feature';

// The item a design is for, as the filings of its parts need it.
export interface DesignedFor {
  readonly key: string;
  readonly type: string;
  readonly title: string;
  readonly text: string;
  readonly repo: string;
  readonly tell: boolean;

  // the item's own fields, which a part that waits on the item files it with
  readonly fields: Record<string, unknown>;
}

// Files a design's parts ready to build, in the repo each names, and its follow-ups as ideas, then
// waits for each part that blocks the item. Both an agent's design and an attended one go through
// here, so a builder can't tell who made the design.
export async function fileDesign(
  item: DesignedFor,
  designed: Pick<Designed, 'parts' | 'followUps'>,
  items: ItemTools,
): Promise<void> {
  const waitedParts = [];

  for (const part of collectPartFilings(item, designed.parts)) {
    const filed = items.file(partType, part.key, part.filing);

    if (part.blocksItem) {
      waitedParts.push(filed);
    }
  }

  for (const [index, found] of designed.followUps.entries()) {
    ignoreRejection(
      items.file('idea', `${item.key}/design/follow-up-${index + 1}`, {
        title: found.title,
        body: found.body,
        fields: { repo: nameRepo(found.repo) ?? item.repo },
      }),
      'filing never rejects, and the flow does not wait for the filed item to end',
    );
  }

  await Promise.all(waitedParts);
}

type Part = Designed['parts'][number];

// the name a design's part links give the item the design is for
const designedItem = 'item';

interface PartFiling {
  readonly key: string;
  readonly filing: {
    readonly title: string;
    readonly body: string;
    readonly fields: Record<string, unknown>;
  };
  readonly blocksItem: boolean;
}

// Each part as a filing keyed from the item's key, waiting on each part or item its links say it
// waits on. The design step's schema refuses links that make a loop.
function collectPartFilings(item: DesignedFor, parts: readonly Part[]): PartFiling[] {
  const byKey = new Map(parts.map((part) => [part.key, part]));

  const itemFiling = { title: item.title, body: item.text, fields: item.fields };

  const keyOf = (name: string): string =>
    name === designedItem ? item.key : `${item.key}/part/${name}`;

  const buildFiling = (part: Part): PartFiling['filing'] => {
    const waitedNames = new Set([
      ...part.blockedBy,
      ...parts.filter((other) => other.blocks.includes(part.key)).map((other) => other.key),
    ]);

    const waitsFor = [...waitedNames].map((name) => {
      const waitedPart = byKey.get(name);

      return waitedPart === undefined
        ? { type: item.type, key: item.key, filing: itemFiling }
        : { type: partType, key: keyOf(name), filing: buildFiling(waitedPart) };
    });

    return {
      title: part.title,
      body: part.body,
      fields: {
        repo: nameRepo(part.repo) ?? item.repo,
        tell: item.tell,
        designMode: 'agent',
        acceptance: part.acceptance,
        waitsFor,
        rollout: null,
      },
    };
  };

  return parts.map((part) => ({
    key: keyOf(part.key),
    filing: buildFiling(part),
    blocksItem: part.blocks.includes(designedItem),
  }));
}

// A design may spell a repo in any case, but the merge job and the build flows compare it as the
// managed list spells it, so a part is filed with that spelling.
function nameRepo(repo: string | null | undefined): string | null {
  if (repo === null || repo === undefined) {
    return null;
  }

  return managedRepos.find((managed) => managed.toLowerCase() === repo.toLowerCase()) ?? repo;
}
