import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { buildStatusBarPatches, DEFAULT_SETTINGS, parseMagpieQuotasResponse } from './quotas'
import * as main from './worker'

const SAMPLE_PAYLOAD = {
  object: 'list',
  data: [
    {
      provider: 'antigravity-bridge',
      name: 'antigravity-bridge',
      kind: 'subscription',
      user: 'alice',
      windows: [
        { name: 'Gemini · 7 days', used: 27.36, resetsAt: '2026-12-03T14:45:19Z' },
        { name: 'Gemini · 5 hours', used: 0 }
      ]
    },
    {
      provider: 'antigravity-bridge',
      name: 'antigravity-bridge',
      kind: 'subscription',
      user: 'bob',
      windows: [{ name: 'Gemini · 7 days', used: 20.8 }]
    },
    {
      provider: 'remote/codex',
      name: 'Codex · Remote',
      kind: 'subscription',
      plan: 'team',
      user: 'alice@example.com · Team',
      from: 'Remote',
      windows: [
        { name: '5 hours', used: 55 },
        { name: '7 days', used: 92 }
      ]
    },
    {
      provider: 'zcode',
      name: 'ZCode',
      kind: 'subscription',
      user: 'demo@example.com',
      error: 'no plan',
      windows: []
    }
  ]
}

test('parses Magpie payload, summarizes groups and builds status bar patches', () => {
  const snapshot = parseMagpieQuotasResponse(
    SAMPLE_PAYLOAD,
    'http://127.0.0.1:3425/v1/magpie/quotas?kept=1',
    1_700_000_000_000
  )
  assert.equal(snapshot.ok, true)
  assert.equal(snapshot.accounts.length, 4)
  assert.equal(snapshot.groups.length, 2)

  const agy = snapshot.groups[0]!
  assert.equal(agy.providerKey, 'antigravity')
  assert.equal(agy.accountCount, 2)
  assert.equal(Math.round(agy.avgRemainingPercent), 76)

  const codex = snapshot.groups[1]!
  assert.equal(codex.providerKey, 'codex')
  assert.equal(codex.tone, 'danger')

  const patches = buildStatusBarPatches(snapshot, DEFAULT_SETTINGS)
  assert.equal(patches[0]?.visible, true)
  assert.equal(patches[0]?.text, 'AGY×2 76%')
  assert.equal(patches[1]?.visible, true)
  assert.equal(patches[1]?.text, 'Codex 8%')
  assert.equal(patches[1]?.tone, 'danger')
  assert.equal(patches[2]?.visible, false)
})

test('worker returns cached snapshot, tracks encrypted API key state and updates status bar', async () => {
  const cached = parseMagpieQuotasResponse(
    SAMPLE_PAYLOAD,
    'http://127.0.0.1:3425/v1/magpie/quotas?kept=1',
    1_700_000_000_000
  )
  const host = mockHost({
    storage: { lastSnapshot: cached },
    settings: { showRemaining: true, maxStatusBarProviders: 4 },
    secrets: { magpieApiKey: 'test-secret-token' },
    results: { 'statusBar.update': { ok: true } }
  })
  const worker = await mountWorker(main, { host })
  const res = await worker.request('quotas.get')
  assert.equal(res.snapshot.accounts.length, 4)
  assert.equal(res.snapshot.groups.length, 2)
  assert.equal(res.settings.maxStatusBarProviders, 4)
  assert.equal(res.hasApiKey, true)
  assert.equal(worker.refusals.length, 0)
  await worker.deactivate()
})
