import type { FlowItem } from '@boxxy/kit';
import type { z } from 'zod';
import type { buildInput } from './build-input.ts';
import type { DesignedFor } from './file-design.ts';
import { getItemText } from './get-item-text.ts';

export function describeDesignedFor(item: FlowItem<z.output<typeof buildInput>>): DesignedFor {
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
