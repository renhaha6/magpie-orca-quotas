import { defineCheck } from 'orca/testing'
import { parseMagpieQuotasResponse } from './quotas'

const sampleSnapshot = parseMagpieQuotasResponse(
  {
    object: 'list',
    data: [
      {
        provider: 'antigravity-bridge',
        name: 'antigravity-bridge',
        kind: 'subscription',
        user: 'alice',
        windows: [
          { name: 'Gemini · 7 days', used: 27.4, resetsAt: '2026-12-03T14:45:19Z' },
          { name: 'Gemini · 5 hours', used: 0 }
        ]
      },
      {
        provider: 'remote/codex',
        name: 'Codex · Remote',
        kind: 'subscription',
        plan: 'team',
        user: 'alice@example.com · Team',
        from: 'Remote',
        windows: [
          { name: '5 hours', used: 55, resetsAt: '2026-11-29T16:25:37Z' },
          { name: '7 days', used: 72, resetsAt: '2026-11-30T01:10:27Z' }
        ]
      },
      {
        provider: 'workbuddy',
        name: 'WorkBuddy',
        kind: 'subscription',
        plan: 'Free plan',
        user: '138****0000',
        windows: [{ name: 'Credits', used: 5.5, limit: 500, unit: 'credits' }]
      },
      {
        provider: 'zcode',
        name: 'ZCode',
        kind: 'subscription',
        user: 'demo@example.com',
        error: 'this account has no active coding plan',
        windows: []
      }
    ]
  },
  'http://127.0.0.1:3425/v1/magpie/quotas?kept=1',
  Date.parse('2026-11-29T06:00:00Z')
)

const offlineSnapshot = {
  fetchedAtMs: Date.parse('2026-11-29T06:00:00Z'),
  sourceUrl: 'http://127.0.0.1:3425/v1/magpie/quotas?kept=1',
  ok: false,
  error: 'ECONNREFUSED 127.0.0.1:3425',
  accounts: [],
  groups: []
}

export default defineCheck({
  loaded: { storage: { lastSnapshot: sampleSnapshot } },
  offline: { storage: { lastSnapshot: offlineSnapshot } }
})
