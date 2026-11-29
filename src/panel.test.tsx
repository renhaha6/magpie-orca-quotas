import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { DEFAULT_SETTINGS, parseMagpieQuotasResponse } from './quotas'

const SNAPSHOT = parseMagpieQuotasResponse(
  {
    object: 'list',
    data: [
      {
        provider: 'antigravity-bridge',
        name: 'antigravity-bridge',
        user: 'alice',
        windows: [{ name: 'Gemini · 7 days', used: 25 }]
      },
      {
        provider: 'remote/codex',
        name: 'Codex · Remote',
        plan: 'team',
        user: 'alice@example.com',
        from: 'Remote',
        windows: [{ name: '5 hours', used: 60 }]
      },
      {
        provider: 'zcode',
        name: 'ZCode',
        user: 'demo@example.com',
        error: 'no plan',
        windows: []
      }
    ]
  },
  'http://127.0.0.1:3425/v1/magpie/quotas?kept=1',
  1_700_000_000_000
)

test('renders compact Magpie quotas, toggles used/remaining, filters, and refreshes', async () => {
  let refreshedLive: boolean | null = null
  const host = mockHost({
    requests: {
      'quotas.get': () => ({ snapshot: SNAPSHOT, settings: DEFAULT_SETTINGS, hasApiKey: false }),
      'quotas.refresh': (input?: { live?: boolean }) => {
        refreshedLive = Boolean(input?.live)
        return { snapshot: SNAPSHOT, settings: DEFAULT_SETTINGS, hasApiKey: false }
      }
    }
  })

  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '剩余 75%' }))
  assert.ok(view.find({ text: '剩余 40%' }))
  assert.ok(view.find({ text: 'Gemini · 7 days' }))
  // Connection drawer is hidden by default for a compact header
  assert.equal(view.find({ text: '保存地址' }), null)
  // ZCode with error is hidden by default
  assert.equal(view.find({ text: 'no plan' }), null)

  // Toggle remaining -> used
  await view.press({ text: '剩余%' })
  assert.ok(view.find({ text: '已用 25%' }))
  assert.ok(view.find({ text: '已用 60%' }))

  // Trigger live refresh via icon button
  await view.press({ label: '实时刷新' })
  assert.equal(refreshedLive, true)

  // Open connection drawer via settings icon button
  await view.press({ label: '连接与鉴权' })
  assert.ok(view.find({ text: '保存地址' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
