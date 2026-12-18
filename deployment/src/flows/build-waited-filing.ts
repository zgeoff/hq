import type { z } from 'zod';
import type { waited } from '../steps/waited.ts';

type Filing = z.output<typeof waited>['filing'];

interface WaitedFiling {
  readonly title: string;
  readonly body: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

// The filing for an item another one waits for, with its text as its body. boxxy refuses a `body` key
// in fields, and a filing written before that refusal holds its text there.
export function buildWaitedFiling(filing: Filing): WaitedFiling {
  const { body: legacyBody, ...fields } = filing.fields;
  const fieldText = typeof legacyBody === 'string' ? legacyBody : '';

  return { title: filing.title, body: filing.body ?? fieldText, fields };
}
