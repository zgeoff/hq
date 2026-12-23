import { expect, test } from 'bun:test';
import { buildMockNoslopResult } from './build-mock-noslop-result.ts';

test('it builds a result whose overrides replace its own fields', () => {
  const text = buildMockNoslopResult({ head: '3333333333333333333333333333333333333333' });

  expect(JSON.parse(text)).toMatchObject({
    version: 8,
    head: '3333333333333333333333333333333333333333',
    findings: [],
  });
});
