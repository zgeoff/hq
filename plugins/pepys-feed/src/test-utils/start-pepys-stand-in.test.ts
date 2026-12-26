import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildWorkflowStatusMessage } from './build-workflow-status-message.ts';
import { startPepysStandIn } from './start-pepys-stand-in.ts';
import type { StandInOptions } from './start-pepys-stand-in.ts';

function setupTest(options: StandInOptions = {}) {
  const standIn = startPepysStandIn(options);

  onTestFinished(() => standIn.stop());

  return { standIn };
}

test('it redirects the consumer path to the current version without following it', async () => {
  const ctx = setupTest();

  const answer = await fetch(`${ctx.standIn.url}/rpc/feeds/github_workflow_status?offset=-1`, {
    redirect: 'manual',
  });

  expect({ status: answer.status, location: answer.headers.get('location') }).toStrictEqual({
    status: 307,
    location: '/rpc/feeds/github_workflow_status/v1?offset=-1',
  });
});

test('it pages the entries and says up-to-date on the last page', async () => {
  const first = buildWorkflowStatusMessage({ runID: 1 });
  const second = buildWorkflowStatusMessage({ runID: 2 });
  const ctx = setupTest({ entries: [[first], [second]], pageSize: 1 });
  const stream = `${ctx.standIn.url}/rpc/feeds/github_workflow_status/v1`;

  const firstPage = await fetch(`${stream}?offset=-1`);
  const secondPage = await fetch(`${stream}?offset=${firstPage.headers.get('stream-next-offset')}`);

  expect({
    first: { body: await firstPage.json(), upToDate: firstPage.headers.get('stream-up-to-date') },
    second: {
      body: await secondPage.json(),
      upToDate: secondPage.headers.get('stream-up-to-date'),
    },
  }).toStrictEqual({
    first: { body: [first], upToDate: null },
    second: { body: [second], upToDate: 'true' },
  });
});

test('it sends an appended entry to a live read as it arrives, and sees the client leave', async () => {
  const ctx = setupTest();

  const controller = new AbortController();

  const answer = await fetch(
    `${ctx.standIn.url}/rpc/feeds/github_workflow_status/v1?offset=0000000000000000&live=sse`,
    { signal: controller.signal },
  );

  const reader = answer.body?.getReader();

  await waitFor(() => {
    expect(ctx.standIn.countLive()).toBe(1);
  });

  ctx.standIn.appendEntry([buildWorkflowStatusMessage({ runID: 7 })]);

  const received: string[] = [];

  await waitFor(async () => {
    const chunk: { value?: Uint8Array } | undefined = await reader?.read();

    received.push(new TextDecoder().decode(chunk?.value));

    expect(received.join('')).toContain('"run_id":7');
  });

  controller.abort();

  await waitFor(() => {
    expect(ctx.standIn.countLive()).toBe(0);
  });
});

test('it counts each byte it sends on a live read', async () => {
  const ctx = setupTest();

  const controller = new AbortController();

  onTestFinished(() => {
    controller.abort();
  });

  const answer = await fetch(
    `${ctx.standIn.url}/rpc/feeds/github_workflow_status/v1?offset=0000000000000000&live=sse`,
    { signal: controller.signal },
  );

  const reader = answer.body?.getReader();
  let received = 0;

  await waitFor(async () => {
    const chunk: { value?: Uint8Array } | undefined = await reader?.read();

    received += chunk?.value?.length ?? 0;

    expect({ received, isEmpty: received === 0 }).toStrictEqual({
      received: ctx.standIn.countLiveBytes(),
      isEmpty: false,
    });
  });
});

test('it answers a closed version with no messages and the closed header', async () => {
  const ctx = setupTest();

  ctx.standIn.swapVersion([]);

  const answer = await fetch(`${ctx.standIn.url}/rpc/feeds/github_workflow_status/v1?offset=-1`);

  expect({
    body: await answer.json(),
    closed: answer.headers.get('stream-closed'),
    upToDate: answer.headers.get('stream-up-to-date'),
  }).toStrictEqual({ body: [], closed: 'true', upToDate: 'true' });
});
