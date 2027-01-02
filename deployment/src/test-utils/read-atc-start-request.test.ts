import { expect, test } from 'bun:test';
import { triageV4 } from '../recipes/triage-v4.ts';
import { readAtcStartRequest } from './read-atc-start-request.ts';

test("it reads the recipe's prompt and wraps the step's outcomes in one required result", async () => {
  const request = await readAtcStartRequest({
    attemptId: 'att-1',
    recipe: triageV4,
    intents: [
      { kind: 'report', key: 'question/1' },
      { kind: 'start', key: 'triage/1', input: { repo: 'example/notes' } },
    ],
    key: 'triage/1',
    item: { key: 'idea/empty-titles', title: 'Refuse empty note titles', repo: 'example/notes' },
  });

  expect(request).toStrictEqual({
    attemptId: 'att-1',
    step: 'triage',
    function: null,
    settings: triageV4.settings,
    pluginSettings: { skills: { source: 'zgeoff/skills', ref: expect.any(String) } },
    files: { 'prompts/triage-v4.md': expect.stringContaining('{{ input }}') },
    input: { repo: 'example/notes' },
    outcomes: expect.objectContaining({ type: 'object', required: ['result'] }),
    context: {
      item: 'idea/empty-titles',
      title: 'Refuse empty note titles',
      fields: { repo: 'example/notes' },
    },
    continues: null,
    try: null,
    rerun: null,
  });
});
