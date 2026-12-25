import type { z } from 'zod';
import type { openItem } from '../steps/open-item.ts';
import type { ItemTools } from './types.ts';

interface OpenItemsReport {
  // the item whose build reported them
  readonly item: {
    readonly key: string;
    readonly fields: { readonly repo: string };
  };
  readonly round: number;
  readonly openItems: readonly z.output<typeof openItem>[];

  // a note for each item filed so far, by its repo and title, which each filing adds to
  readonly filedNotes: Map<string, string>;
}

// Files each open item as an idea in the other repo it names, without waiting on it. An open item for
// the item's own repo is never filed, because the builder does that work in its pull request. A
// title already filed for a repo is skipped, because a later round reports it again.
export function fileOpenItems(report: OpenItemsReport, items: ItemTools): void {
  for (const [index, found] of report.openItems.entries()) {
    const repo = found.repo ?? '';

    // GitHub reads a repo's name in any case
    const repoName = repo.toLowerCase();
    const filed = JSON.stringify([repoName, found.title]);
    const isElsewhere = repo !== '' && repoName !== report.item.fields.repo.toLowerCase();

    if (isElsewhere && !report.filedNotes.has(filed)) {
      report.filedNotes.set(
        filed,
        `boxxy already filed "${found.title}" for ${repo}. Leave that work out of \`openItems\`, in any words.`,
      );

      items.file('idea', `${report.item.key}/build/${report.round}/open-item-${index + 1}`, {
        title: found.title,
        body: found.body,
        fields: { repo },
      });
    }
  }
}
