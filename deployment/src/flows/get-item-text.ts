import type { FlowItem } from '@boxxy/kit';

interface TextFields {
  readonly body?: string | undefined;
}

// An item's text is its body. An item filed before boxxy refused a body in fields holds it there.
export function getItemText(item: FlowItem<TextFields>): string {
  return item.body === '' ? (item.fields.body ?? '') : item.body;
}
