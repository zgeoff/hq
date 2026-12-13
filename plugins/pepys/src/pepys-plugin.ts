import { definePlugin } from '@pepys/kit';
import { boxxyAttemptConsumer } from './boxxy-attempt-consumer.ts';
import { boxxySource } from './boxxy-source.ts';
import { attemptPresentation } from './queries/attempt-presentation.ts';
import { boxxyCostQuery } from './queries/boxxy-cost-query.ts';
import { boxxyTools } from './queries/boxxy-tools.ts';

export const pepysPlugin = definePlugin({
  name: 'boxxy',
  sources: [boxxySource],
  consumers: [boxxyAttemptConsumer],
  presentations: [attemptPresentation],
  tools: boxxyTools,
  queries: [boxxyCostQuery],
});
