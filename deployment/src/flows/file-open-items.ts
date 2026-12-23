import type { FlowTools } from '@boxxy/kit';
import type { z } from 'zod';
import type { openItem } from '../steps/open-item.ts';

type ItemTools = FlowTools<Record<string, never>, Record<string, never>>['items'];

interface OpenItemsReport {
  // the item whose build reported them
  readonly item: {
    readonly key: string;
    readonly fields: { readonly repo: string };
  };
  readonly round: number;
  readonly openItems: readonly z.output<typeof openItem>[];

  // the items filed so far, which each filing adds to
  readonly filedItems: Set<string>;
}

// Files each open item as an idea, in the repo its fix belongs in, without waiting on it. A builder
// reports the same item again in a later round, so a title already filed for that repo is skipped.
export function fileOpenItems(report: OpenItemsReport, items: ItemTools): void {
  for (const [index, found] of report.openItems.entries()) {
    const repo = found.repo ?? report.item.fields.repo;
    const filed = JSON.stringify([repo, found.title]);

    if (!report.filedItems.has(filed)) {
      report.filedItems.add(filed);

      items.file('idea', `${report.item.key}/build/${report.round}/open-item-${index + 1}`, {
        title: found.title,
        body: found.body,
        fields: { repo },
      });
    }
  }
}
