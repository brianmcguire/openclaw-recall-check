import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseSuite, suiteFingerprint } from '../dist/suite.js';
import { parseHits, runChecks } from '../dist/check.js';
import { saveReport, latestReport } from '../dist/store.js';

const suite = parseSuite({ name: 'Deployment', cases: [{ id: 'deploy', query: 'release service', expectedSources: ['memory/deploy.md'] }] });
const good = { results: [{ path: 'memory/other.md' }, { path: 'memory/deploy.md', score: 0.8 }] };

test('exact expected source matching records rank and does not accept a suffix collision', async () => {
  const found = await runChecks(suite, async () => good);
  assert.equal(found.passed, 1);
  assert.equal(found.cases[0].firstRelevantRank, 2);
  assert.equal(found.meanReciprocalRank, 0.5);
  const missing = await runChecks(suite, async () => ({ results: [{ path: 'archive/memory/deploy.md' }] }));
  assert.equal(missing.missed, 1);
});

test('degraded search and malformed results are errors rather than misses', async () => {
  const result = await runChecks(suite, async () => ({ results: [], warning: 'index stale' }));
  assert.equal(result.errors, 1);
  assert.equal(result.hitRate, null);
  assert.throws(() => parseHits({ results: [{}] }));
});

test('suite validation rejects duplicate case IDs and traversal agent IDs', async () => {
  assert.throws(() => parseSuite({ ...suite, cases: [suite.cases[0], suite.cases[0]] }), /Duplicate/);
  const { safeId } = await import('../dist/suite.js');
  assert.throws(() => safeId('../another-agent', 'Agent ID'));
});

test('comparisons use a matching suite and concurrent reports remain complete', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'recall-check-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = {
    ...await runChecks(suite, async () => good), schemaVersion: 1, agentId: 'main',
    suiteName: suite.name, suiteFingerprint: suiteFingerprint(suite, 5, 'main'), maxResults: 5, openclawVersion: 'test',
  };
  const first = await saveReport(directory, input);
  const unrelated = await saveReport(directory, { ...input, suiteFingerprint: 'different' });
  assert.equal(unrelated.previousRunId, undefined);
  const regressed = await saveReport(directory, { ...input, ...await runChecks(suite, async () => ({ results: [] })) });
  assert.equal(regressed.previousRunId, first.runId);
  assert.deepEqual(regressed.regressions, ['deploy']);
  const outputs = await Promise.all([saveReport(directory, input), saveReport(directory, input)]);
  assert.notEqual(outputs[0].runId, outputs[1].runId);
  assert.equal((await latestReport(directory)).schemaVersion, 1);
});
