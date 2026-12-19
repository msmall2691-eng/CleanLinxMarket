import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicStatsFromCounts, PUBLIC_STATS_MINIMUMS } from '../server/publicStatsService.ts';

test('public stats hide each number until it reaches its minimum', () => {
  assert.deepEqual(publicStatsFromCounts({ turnoversDone: 3, cleaners: 2 }), {
    turnoversDone: null,
    cleaners: null,
  });
  assert.deepEqual(
    publicStatsFromCounts({
      turnoversDone: PUBLIC_STATS_MINIMUMS.turnoversDone,
      cleaners: PUBLIC_STATS_MINIMUMS.cleaners - 1,
    }),
    { turnoversDone: PUBLIC_STATS_MINIMUMS.turnoversDone, cleaners: null }
  );
  assert.deepEqual(publicStatsFromCounts({ turnoversDone: 1234, cleaners: 42 }), {
    turnoversDone: 1234,
    cleaners: 42,
  });
  assert.deepEqual(publicStatsFromCounts({ turnoversDone: Number.NaN, cleaners: 40 }), {
    turnoversDone: null,
    cleaners: 40,
  });
});
