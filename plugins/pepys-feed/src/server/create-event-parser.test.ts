import { expect, test } from 'bun:test';
import { createEventParser } from './create-event-parser.ts';

test('it frames events, and keeps text that a chunk cuts in two', () => {
  const parser = createEventParser();
  const first = parser.push('event: data\ndata:[{"a":1}]\n\nevent: con');
  const second = parser.push('trol\ndata:{"upToDate":true}\n\n');

  expect({ first, second }).toStrictEqual({
    first: [{ event: 'data', data: '[{"a":1}]' }],
    second: [{ event: 'control', data: '{"upToDate":true}' }],
  });
});

test('it joins the data lines of one event, and drops a space after the colon', () => {
  const parser = createEventParser();

  expect(parser.push('event: data\r\ndata: [1,\r\ndata:  2]\r\n\r\n')).toStrictEqual([
    { event: 'data', data: '[1,\n 2]' },
  ]);
});

test('it skips a comment and an event with no data', () => {
  const parser = createEventParser();

  expect(parser.push(': keep-alive\n\nevent: control\n\n')).toStrictEqual([]);
});

test('it names an event with no event line message', () => {
  const parser = createEventParser();

  expect(parser.push('data:x\n\n')).toStrictEqual([{ event: 'message', data: 'x' }]);
});
