import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiKey, CliError } from '../src/config.js';

describe('cli helpers', () => {
  it('resolves api key from environment', async () => {
    process.env.CALLIRRA_API_KEY = 'sk-cal-test-key';
    assert.equal(await resolveApiKey(), 'sk-cal-test-key');
    assert.equal(await resolveApiKey('sk-cal-override'), 'sk-cal-override');
  });

  it('rejects malformed api key', async () => {
    await assert.rejects(resolveApiKey('bad-key'), CliError);
  });

  it('carries optional status on CliError', () => {
    const err = new CliError('nope', 401);
    assert.equal(err.status, 401);
  });
});
