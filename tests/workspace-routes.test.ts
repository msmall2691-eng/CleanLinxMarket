import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanerTabPath,
  hostTabPath,
  parseWorkspacePath,
  workspaceRootPath,
} from '../src/lib/workspaceRoutes.ts';

test('workspace paths round-trip through parseWorkspacePath', () => {
  for (const tab of ['jobs', 'properties', 'cleaners', 'ledger'] as const) {
    assert.equal(parseWorkspacePath(hostTabPath(tab))?.hostTab, tab);
  }
  for (const tab of ['board', 'my_jobs', 'profile', 'ledger'] as const) {
    assert.equal(parseWorkspacePath(cleanerTabPath(tab))?.cleanerTab, tab);
  }
  assert.equal(hostTabPath('jobs'), '/host');
  assert.equal(cleanerTabPath('my_jobs'), '/cleaner/jobs');
  assert.equal(workspaceRootPath('cleaner'), '/cleaner');
});

test('landing and legal paths are not workspace routes', () => {
  for (const p of ['/', '/hosts', '/cleaners', '/pricing', '/legal/terms.html', '/hosted']) {
    assert.equal(parseWorkspacePath(p), null, p);
  }
});

test('unknown tab segments fall back to the default tab', () => {
  assert.deepEqual(parseWorkspacePath('/host/whatever/'), {
    role: 'host',
    hostTab: 'jobs',
    cleanerTab: 'board',
  });
  assert.equal(parseWorkspacePath('/CLEANER/Profile')?.cleanerTab, 'profile');
});
