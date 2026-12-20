import { expect, test } from 'bun:test';
import { attendedDesignMessage } from '../flows/constants.ts';
import { buildAttendedDesigned, buildAttendedItem } from './build-attended-item.ts';

test('it builds a design that the attended design message accepts', () => {
  expect(attendedDesignMessage.safeParse(buildAttendedDesigned()).success).toBe(true);
});

test('it builds an attended item of the type given', () => {
  expect(buildAttendedItem('bug')).toMatchObject({
    key: 'idea/empty-titles/bug',
    type: 'bug',
    fields: { designMode: 'attended' },
  });
});
