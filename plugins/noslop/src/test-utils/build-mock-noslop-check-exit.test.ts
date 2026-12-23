import { expect, test } from 'bun:test';
import { buildMockNoslopCheckExit } from './build-mock-noslop-check-exit.ts';

test('it exits 0 with a success when no finding is open', () => {
  const exit = buildMockNoslopCheckExit();
  const check: unknown = JSON.parse(exit.stdout);

  expect({ code: exit.code, check }).toStrictEqual({
    code: 0,
    check: { conclusion: 'success', title: 'No open finding (0)', summary: '', open: [] },
  });
});

test('it exits 1 with each open finding', () => {
  const open = [
    {
      id: 'aaaaaaaaaaaaaaaa',
      title: 'The lid opens early',
      reason: 'no disposition',
      answer: null,
    },
  ];

  const exit = buildMockNoslopCheckExit(open);
  const check: unknown = JSON.parse(exit.stdout);

  expect({ code: exit.code, check }).toStrictEqual({
    code: 1,
    check: { conclusion: 'failure', title: '1 findings are open.', summary: '', open },
  });
});
