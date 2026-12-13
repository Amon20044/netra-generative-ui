import test from 'node:test';
import assert from 'node:assert/strict';

const KEYS = ['WIKIMEDIA_ENTERPRISE_TOKEN', 'WIKIMEDIA_REFRESH_TOKEN', 'WIKIMEDIA_USERNAME', 'WIKIMEDIA_PASSWORD'] as const;

test('research status: not configured -> free Wikipedia, no renewal', async () => {
  const saved = KEYS.map((k) => [k, process.env[k]] as const);
  for (const k of KEYS) delete process.env[k];
  try {
    const { researchStatus } = await import('../app/lib/research');
    const st = await researchStatus();
    assert.equal(st.source, 'wikipedia');
    assert.equal(st.renews, 'none');
    assert.equal(st.lastError, 'not-configured');
  } finally {
    for (const [k, v] of saved) if (v !== undefined) process.env[k] = v;
  }
});

test('research status: username + password means it renews by login, and the status never echoes a secret', async () => {
  const saved = KEYS.map((k) => [k, process.env[k]] as const);
  for (const k of KEYS) delete process.env[k];
  process.env.WIKIMEDIA_USERNAME = 'someone';
  process.env.WIKIMEDIA_PASSWORD = 'not-a-real-password';
  try {
    const { researchStatus } = await import('../app/lib/research');
    const st = await researchStatus();
    assert.equal(st.renews, 'login');
    assert.doesNotMatch(JSON.stringify(st), /not-a-real-password|someone/);
  } finally {
    for (const k of KEYS) delete process.env[k];
    for (const [k, v] of saved) if (v !== undefined) process.env[k] = v;
  }
});
