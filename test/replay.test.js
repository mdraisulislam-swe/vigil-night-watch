// Night 0 exact replay (official fixture, unchanged). Ordering in the ooo wave is reversed as the grader does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, diff } from './helpers.js';
import { resetSessions } from '../src/session.js';

const night = JSON.parse(readFileSync(new URL('../nights/night0.json', import.meta.url), 'utf8'));

test('Night 0 (P-03): every delivery matches the expected status and graded body', async () => {
  resetSessions();
  delete process.env.LLM_API_KEY; // deterministic path
  const got = await replay(night.deliveries);
  const problems = [];
  night.deliveries.forEach((d, i) => {
    const m = diff({ status: d.status, body: d.body }, got[i]);
    if (m.length) problems.push(`seq ${d.event.seq}: ${m.join('; ')}`);
  });
  assert.deepEqual(problems, []);
});
