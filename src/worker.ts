import type { OrcaWorkerApi } from 'orca/worker'
import type { MagpiePluginSettings, QuotaSnapshot, QuotaStatePayload } from './protocol'
import {
  buildQuotasUrl,
  buildStatusBarPatches,
  DEFAULT_SETTINGS,
  normalizeBaseUrl,
  parseMagpieQuotasResponse
} from './quotas'

const SNAPSHOT_KEY = 'lastSnapshot'
const API_KEY_SECRET = 'magpieApiKey'
const FETCH_TIMEOUT_MS = 6_000

let pollTimer: ReturnType<typeof setInterval> | null = null
let activeDisposables: Array<{ dispose(): void }> = []
let currentSnapshot: QuotaSnapshot | null = null
let inflight: Promise<QuotaSnapshot> | null = null

async function readSettings(orca: OrcaWorkerApi): Promise<MagpiePluginSettings> {
  try {
    const raw = await orca.settings.get()
    return {
      magpieUrl:
        typeof raw.magpieUrl === 'string' && raw.magpieUrl.trim()
          ? normalizeBaseUrl(raw.magpieUrl)
          : DEFAULT_SETTINGS.magpieUrl,
      keptOnly: typeof raw.keptOnly === 'boolean' ? raw.keptOnly : DEFAULT_SETTINGS.keptOnly,
      refreshIntervalSec:
        typeof raw.refreshIntervalSec === 'number' && Number.isFinite(raw.refreshIntervalSec)
          ? Math.max(10, Math.min(600, Math.round(raw.refreshIntervalSec)))
          : DEFAULT_SETTINGS.refreshIntervalSec,
      showRemaining:
        typeof raw.showRemaining === 'boolean' ? raw.showRemaining : DEFAULT_SETTINGS.showRemaining,
      maxStatusBarProviders:
        typeof raw.maxStatusBarProviders === 'number' && Number.isFinite(raw.maxStatusBarProviders)
          ? Math.max(1, Math.min(6, Math.round(raw.maxStatusBarProviders)))
          : DEFAULT_SETTINGS.maxStatusBarProviders,
      hideErrorAccounts:
        typeof raw.hideErrorAccounts === 'boolean'
          ? raw.hideErrorAccounts
          : DEFAULT_SETTINGS.hideErrorAccounts
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

async function readApiKey(orca: OrcaWorkerApi): Promise<string> {
  try {
    const raw = await orca.secrets.get(API_KEY_SECRET)
    return typeof raw === 'string' ? raw.trim() : ''
  } catch {
    return ''
  }
}

async function readStoredSnapshot(orca: OrcaWorkerApi): Promise<QuotaSnapshot | null> {
  try {
    const val = await orca.storage.get(SNAPSHOT_KEY)
    if (val && typeof val === 'object' && 'accounts' in val && 'groups' in val) {
      return val as unknown as QuotaSnapshot
    }
  } catch {
    // Ignore unreadable cache.
  }
  return null
}

async function applyStatusBar(
  orca: OrcaWorkerApi,
  snapshot: QuotaSnapshot,
  settings: MagpiePluginSettings
): Promise<void> {
  if (!orca.host.has('statusBar.update')) return
  const patches = buildStatusBarPatches(snapshot, settings)
  for (const patch of patches) {
    try {
      await orca.host.call('statusBar.update', patch)
    } catch {
      // Status bar is desktop-only; ignore when unavailable (e.g. headless runtime or tests).
    }
  }
}

async function fetchSnapshot(
  orca: OrcaWorkerApi,
  settings: MagpiePluginSettings,
  apiKey: string,
  forceLive = false
): Promise<QuotaSnapshot> {
  const url = buildQuotasUrl(settings, forceLive)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`
    }
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal
    })
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 ? '（请检查 API Key / lanKey）' : ''
      throw new Error(`HTTP ${res.status} ${res.statusText}${hint}`)
    }
    const json: unknown = await res.json()
    return parseMagpieQuotasResponse(json, url, Date.now())
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    orca.log(`fetch failed (${url}): ${msg}`)
    const fallbackAccounts = currentSnapshot?.accounts ?? []
    const fallbackGroups = currentSnapshot?.groups ?? []
    return {
      fetchedAtMs: Date.now(),
      sourceUrl: url,
      ok: false,
      error: msg,
      accounts: fallbackAccounts,
      groups: fallbackGroups
    }
  } finally {
    clearTimeout(timer)
  }
}

async function refreshNow(orca: OrcaWorkerApi, forceLive = false): Promise<QuotaStatePayload> {
  const [settings, apiKey] = await Promise.all([readSettings(orca), readApiKey(orca)])
  if (!inflight || forceLive) {
    inflight = fetchSnapshot(orca, settings, apiKey, forceLive).finally(() => {
      inflight = null
    })
  }
  const snapshot = await inflight
  currentSnapshot = snapshot
  try {
    await orca.storage.set(SNAPSHOT_KEY, snapshot as unknown as Parameters<typeof orca.storage.set>[1])
  } catch {
    // Ignore transient storage errors.
  }
  await applyStatusBar(orca, snapshot, settings)
  const payload: QuotaStatePayload = {
    snapshot,
    settings,
    hasApiKey: apiKey.length > 0
  }
  orca.panels.post('quotas.updated', payload)
  return payload
}

function stopPolling(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function restartPolling(orca: OrcaWorkerApi): Promise<void> {
  stopPolling()
  const settings = await readSettings(orca)
  const intervalMs = settings.refreshIntervalSec * 1000
  pollTimer = setInterval(() => {
    void refreshNow(orca, false)
  }, intervalMs)
  if (typeof pollTimer === 'object' && 'unref' in pollTimer && typeof pollTimer.unref === 'function') {
    pollTimer.unref()
  }
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  activeDisposables = []

  const settings = await readSettings(orca)
  const cached = await readStoredSnapshot(orca)
  if (cached) {
    currentSnapshot = cached
    await applyStatusBar(orca, cached, settings)
  }

  activeDisposables.push(
    orca.panels.handle('quotas.get', async () => {
      const [latestSettings, apiKey] = await Promise.all([readSettings(orca), readApiKey(orca)])
      const hasApiKey = apiKey.length > 0
      if (currentSnapshot) {
        return { snapshot: currentSnapshot, settings: latestSettings, hasApiKey }
      }
      const stored = await readStoredSnapshot(orca)
      if (stored) {
        currentSnapshot = stored
        return { snapshot: stored, settings: latestSettings, hasApiKey }
      }
      return refreshNow(orca, false)
    })
  )

  activeDisposables.push(
    orca.panels.handle('quotas.refresh', async (input) => {
      return refreshNow(orca, Boolean(input?.live))
    })
  )

  activeDisposables.push(
    orca.panels.handle('auth.setApiKey', async ({ apiKey }) => {
      const trimmed = typeof apiKey === 'string' ? apiKey.trim() : ''
      if (trimmed) {
        await orca.secrets.set(API_KEY_SECRET, trimmed)
      } else {
        await orca.secrets.delete(API_KEY_SECRET)
      }
      return refreshNow(orca, false)
    })
  )

  activeDisposables.push(
    orca.panels.handle('auth.clearApiKey', async () => {
      await orca.secrets.delete(API_KEY_SECRET)
      return refreshNow(orca, false)
    })
  )

  activeDisposables.push(
    orca.panels.handle('config.setUrl', async ({ magpieUrl }) => {
      const normalized = normalizeBaseUrl(magpieUrl)
      await orca.settings.set('magpieUrl', normalized)
      return refreshNow(orca, false)
    })
  )

  activeDisposables.push(
    orca.commands.register('magpie.refresh', async () => {
      const { snapshot } = await refreshNow(orca, false)
      return snapshot.ok
        ? `已刷新 Magpie 配额（${snapshot.groups.length} 个厂商，${snapshot.accounts.length} 个账号）`
        : `刷新失败：${snapshot.error ?? '未知错误'}`
    })
  )

  activeDisposables.push(
    orca.settings.onDidChange(() => {
      void (async () => {
        const [nextSettings, apiKey] = await Promise.all([readSettings(orca), readApiKey(orca)])
        if (currentSnapshot) {
          await applyStatusBar(orca, currentSnapshot, nextSettings)
          orca.panels.post('quotas.updated', {
            snapshot: currentSnapshot,
            settings: nextSettings,
            hasApiKey: apiKey.length > 0
          })
        }
        await restartPolling(orca)
      })()
    })
  )

  await restartPolling(orca)
  if (!cached) {
    void refreshNow(orca, false)
  }
}

export function deactivate(): void {
  stopPolling()
  for (const d of activeDisposables) {
    try {
      d.dispose()
    } catch {
      // Ignore cleanup errors.
    }
  }
  activeDisposables = []
  currentSnapshot = null
  inflight = null
}
