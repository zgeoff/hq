import { expect, test } from 'bun:test';
import { buildMockNoslopFinding } from './build-mock-noslop-finding.ts';

test('it builds a finding whose overrides replace its own fields', () => {
  expect(buildMockNoslopFinding({ title: 'The lid opens early' })).toStrictEqual({
    id: 'aaaaaaaaaaaaaaaa',
    lens: 'correctness',
    callID: 'call-1',
    title: 'The lid opens early',
    body: 'The boil time is the same at every altitude.',
    anchor: { path: 'src/boil.ts', startLine: 14, endLine: 16 },
    severity: 'P1',
    criterion: 'wrong-result-main-path',
    verdict: 'CONFIRMED',
    writtenByChange: true,
  });
});
