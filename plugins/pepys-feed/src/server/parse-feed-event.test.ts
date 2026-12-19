import { expect, test } from 'bun:test';
import { parseFeedEvent } from './parse-feed-event.ts';
import type { FeedEvent } from './parse-feed-event.ts';
import { parseMessageList } from './parse-message-list.ts';

test.each<[string, { event: string; data: string }, FeedEvent]>([
  [
    'a data event of a list',
    { event: 'data', data: '[{"answer":1}]' },
    { kind: 'messages', messages: [{ answer: 1 }] },
  ],
  ['a data event that is not a list', { event: 'data', data: '{"answer":1}' }, { kind: 'ignored' }],
  ['a data event that is not JSON', { event: 'data', data: 'x' }, { kind: 'ignored' }],
  [
    'a closing control event',
    { event: 'control', data: '{"streamClosed":true}' },
    { kind: 'closed' },
  ],
  [
    'a control event with an offset',
    { event: 'control', data: '{"streamNextOffset":"0000000000000004","upToDate":true}' },
    { kind: 'offset', offset: '0000000000000004' },
  ],
  [
    'a control event with no offset',
    { event: 'control', data: '{"upToDate":true}' },
    { kind: 'ignored' },
  ],
  ['a control event that is not JSON', { event: 'control', data: 'x' }, { kind: 'ignored' }],
  ['another event', { event: 'other', data: '[]' }, { kind: 'ignored' }],
])('it reads %s', (_name, event, expected) => {
  expect(parseFeedEvent(event)).toStrictEqual(expected);
});

test.each([
  ['a list', '[1,"a"]', [1, 'a']],
  ['an object', '{}', null],
  ['text', 'nope', null],
])('it parses a page body that is %s', (_name, text, expected) => {
  expect(parseMessageList(text)).toStrictEqual(expected);
});
