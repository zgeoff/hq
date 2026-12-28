import { expect, test } from 'bun:test';
import { formatNoAnswerMessage } from './format-no-answer-message.ts';

test('it names only the host of a server that never answers, without its credential, path or query', () => {
  const message = formatNoAnswerMessage(
    'https://deployer:secret-1@boxxy.tail1234.ts.net:8443/api/versions?token=secret-2',
    { tries: 30, lastFailure: 'ECONNREFUSED', waitedMs: 61_000 },
  );

  expect(message).toBe(
    'the boxxy server at boxxy.tail1234.ts.net:8443 did not answer after 30 tries over 61 seconds, and the last try failed with ECONNREFUSED\n',
  );
});

test.each(['secret-1', 'boxxy.tail1234.ts.net:8443'])(
  'it names BOXXY_URL without its value when %p is not a URL with a host',
  (serverURL) => {
    const message = formatNoAnswerMessage(serverURL, {
      tries: 30,
      lastFailure: 'TypeError',
      waitedMs: 0,
    });

    expect(message).toBe(
      'the boxxy server at BOXXY_URL, which is not a URL with a host, did not answer after 30 tries over 0 seconds, and the last try failed with TypeError\n',
    );
  },
);

test('it gives the tries and the error of the last try of a server that never answers', () => {
  const message = formatNoAnswerMessage('http://127.0.0.1:9', {
    tries: 2,
    lastFailure: 'TimeoutError',
    waitedMs: 208_400,
  });

  expect(message).toBe(
    'the boxxy server at 127.0.0.1:9 did not answer after 2 tries over 208 seconds, and the last try failed with TimeoutError\n',
  );
});

test('it gives the total seconds a server that never answers was waited for, rounded', () => {
  const message = formatNoAnswerMessage('http://127.0.0.1:9', {
    tries: 30,
    lastFailure: 'ECONNREFUSED',
    waitedMs: 58_600,
  });

  expect(message).toBe(
    'the boxxy server at 127.0.0.1:9 did not answer after 30 tries over 59 seconds, and the last try failed with ECONNREFUSED\n',
  );
});
