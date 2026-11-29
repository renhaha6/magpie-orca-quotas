import type {
  MagpiePluginSettings,
  ProviderGroupSummary,
  QuotaAccountItem,
  QuotaSnapshot,
  QuotaTone,
  QuotaWindowItem
} from './protocol'

export const STATUS_BAR_SLOT_IDS = [
  'slot-0',
  'slot-1',
  'slot-2',
  'slot-3',
  'slot-4',
  'slot-5'
] as const

export const DEFAULT_SETTINGS: MagpiePluginSettings = {
  magpieUrl: 'http://127.0.0.1:3425',
  keptOnly: true,
  refreshIntervalSec: 30,
  showRemaining: true,
  maxStatusBarProviders: 5,
  hideErrorAccounts: true
}

type ProviderMeta = {
  key: string
  label: string
  short: string
  order: number
}

const PROVIDER_META: Record<string, ProviderMeta> = {
  'antigravity-bridge': { key: 'antigravity', label: 'Antigravity', short: 'AGY', order: 10 },
  antigravity: { key: 'antigravity', label: 'Antigravity', short: 'AGY', order: 10 },
  'agy-cli': { key: 'antigravity', label: 'Antigravity', short: 'AGY', order: 10 },
  agy: { key: 'antigravity', label: 'Antigravity', short: 'AGY', order: 10 },
  claude: { key: 'claude', label: 'Claude', short: 'Claude', order: 20 },
  codex: { key: 'codex', label: 'Codex', short: 'Codex', order: 30 },
  chatgpt: { key: 'codex', label: 'Codex', short: 'Codex', order: 30 },
  workbuddy: { key: 'workbuddy', label: 'WorkBuddy', short: 'WB', order: 40 },
  'qoder-cn': { key: 'qoder-cn', label: 'Qoder CN', short: 'Qoder', order: 50 },
  qoder: { key: 'qoder', label: 'Qoder', short: 'Qoder', order: 51 },
  mclaw: { key: 'mclaw', label: 'MClaw', short: 'MClaw', order: 60 },
  devin: { key: 'devin', label: 'Devin', short: 'Devin', order: 70 },
  kiro: { key: 'kiro', label: 'Kiro', short: 'Kiro', order: 80 },
  grok: { key: 'grok', label: 'Grok', short: 'Grok', order: 85 },
  xai: { key: 'grok', label: 'Grok', short: 'Grok', order: 85 },
  zcode: { key: 'zcode', label: 'ZCode', short: 'ZCode', order: 90 },
  cursor: { key: 'cursor', label: 'Cursor', short: 'Cursor', order: 92 },
  kimi: { key: 'kimi', label: 'Kimi', short: 'Kimi', order: 94 },
  minimax: { key: 'minimax', label: 'MiniMax', short: 'MiniMax', order: 96 }
}

export function clampPercent(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return Math.max(0, Math.min(100, n))
}

export function parseTimestampMs(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw || DEFAULT_SETTINGS.magpieUrl).trim().replace(/\/+$/, '')
  return trimmed || DEFAULT_SETTINGS.magpieUrl
}

export function buildQuotasUrl(settings: MagpiePluginSettings, forceLive = false): string {
  const base = normalizeBaseUrl(settings.magpieUrl)
  const useKept = forceLive ? false : settings.keptOnly
  return `${base}/v1/magpie/quotas${useKept ? '?kept=1' : ''}`
}

export function resolveProviderMeta(rawProvider: string, rawName?: string): ProviderMeta {
  const trimmed = (rawProvider || '').trim()
  const slash = trimmed.lastIndexOf('/')
  const base = (slash > 0 ? trimmed.slice(slash + 1) : trimmed).toLowerCase()
  const known = PROVIDER_META[base]
  if (known) return known

  const cleanName = (rawName || base || 'unknown').split('·')[0]?.trim() || base || 'Unknown'
  const short = cleanName.length <= 7 ? cleanName : cleanName.slice(0, 6)
  return {
    key: base || 'unknown',
    label: cleanName,
    short,
    order: 200
  }
}

export function toneForRemaining(remainingPercent: number): QuotaTone {
  if (remainingPercent <= 10) return 'danger'
  if (remainingPercent <= 25) return 'warning'
  return 'neutral'
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`
}

function roundPct(value: number): number {
  return Math.round(value)
}

function pickPrimaryWindow(windows: QuotaWindowItem[]): QuotaWindowItem | null {
  if (windows.length === 0) return null
  // Prefer non-aggregate windows when available unless only aggregate exists; pick the most used one.
  const nonZeroOrAll = windows
  return nonZeroOrAll.reduce((worst, cur) =>
    cur.remainingPercent < worst.remainingPercent ? cur : worst
  )
}

export function parseMagpieQuotasResponse(
  payload: unknown,
  sourceUrl: string,
  fetchedAtMs = Date.now()
): QuotaSnapshot {
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: unknown[] }).data)
      : []

  const accounts: QuotaAccountItem[] = []
  const seenIds = new Map<string, number>()

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const rawProvider = typeof rec.provider === 'string' ? rec.provider.trim() : ''
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : ''
    const meta = resolveProviderMeta(rawProvider, rawName)
    const slash = rawProvider.lastIndexOf('/')
    const inferredFrom = slash > 0 ? rawProvider.slice(0, slash).trim().toUpperCase() : null
    const from = typeof rec.from === 'string' && rec.from.trim() ? rec.from.trim() : inferredFrom
    const user = typeof rec.user === 'string' ? rec.user.trim() : ''
    const alias = typeof rec.alias === 'string' ? rec.alias.trim() : ''
    const seat = typeof rec.seat === 'string' ? rec.seat.trim() : ''
    const accountLabel = alias || user || seat || rawName || rawProvider || 'account'
    const plan = typeof rec.plan === 'string' && rec.plan.trim() ? rec.plan.trim() : null
    const kind = typeof rec.kind === 'string' && rec.kind.trim() ? rec.kind.trim() : 'subscription'
    const error = typeof rec.error === 'string' && rec.error.trim() ? rec.error.trim() : null
    const readAtMs = parseTimestampMs(rec.readAt)
    const balance = typeof rec.balance === 'number' && Number.isFinite(rec.balance) ? rec.balance : null
    const currency = typeof rec.currency === 'string' && rec.currency.trim() ? rec.currency.trim() : null

    const rawWindows = Array.isArray(rec.windows) ? rec.windows : []
    const windows: QuotaWindowItem[] = []
    for (const w of rawWindows) {
      if (!w || typeof w !== 'object') continue
      const wRec = w as Record<string, unknown>
      const name = typeof wRec.name === 'string' && wRec.name.trim() ? wRec.name.trim() : 'Quota'
      const usedPercent = clampPercent(
        typeof wRec.used === 'number'
          ? wRec.used
          : typeof wRec.left === 'number'
            ? 100 - wRec.left
            : 0
      )
      const remainingPercent = clampPercent(100 - usedPercent)
      const limit = typeof wRec.limit === 'number' && Number.isFinite(wRec.limit) ? wRec.limit : null
      const unit = typeof wRec.unit === 'string' && wRec.unit.trim() ? wRec.unit.trim() : null
      const resetsAtMs = parseTimestampMs(wRec.resetsAt ?? wRec.resetAt)
      windows.push({
        name,
        usedPercent,
        remainingPercent,
        limit,
        unit,
        resetsAtMs
      })
    }

    const primary = pickPrimaryWindow(windows)
    const baseId = `${rawProvider || meta.key}::${accountLabel}`
    const count = (seenIds.get(baseId) ?? 0) + 1
    seenIds.set(baseId, count)
    const id = count === 1 ? baseId : `${baseId}#${count}`

    accounts.push({
      id,
      rawProvider: rawProvider || meta.key,
      providerKey: meta.key,
      providerLabel: meta.label,
      shortLabel: meta.short,
      accountLabel,
      plan,
      from,
      kind,
      error,
      readAtMs,
      balance,
      currency,
      windows,
      minRemainingPercent: primary ? primary.remainingPercent : null,
      maxUsedPercent: primary ? primary.usedPercent : null
    })
  }

  // Sort accounts by provider order, then local before remote, then label
  accounts.sort((a, b) => {
    const oa = resolveProviderMeta(a.providerKey, a.providerLabel).order
    const ob = resolveProviderMeta(b.providerKey, b.providerLabel).order
    if (oa !== ob) return oa - ob
    if (Boolean(a.from) !== Boolean(b.from)) return a.from ? 1 : -1
    return a.accountLabel.localeCompare(b.accountLabel)
  })

  const groups = summarizeGroups(accounts)
  return {
    fetchedAtMs,
    sourceUrl,
    ok: true,
    error: null,
    accounts,
    groups
  }
}

export function summarizeGroups(accounts: QuotaAccountItem[]): ProviderGroupSummary[] {
  const byProvider = new Map<string, QuotaAccountItem[]>()
  for (const acc of accounts) {
    if (acc.error || acc.windows.length === 0 || acc.minRemainingPercent === null) continue
    const list = byProvider.get(acc.providerKey) ?? []
    list.push(acc)
    byProvider.set(acc.providerKey, list)
  }

  const summaries: ProviderGroupSummary[] = []
  for (const [providerKey, list] of byProvider) {
    const first = list[0]!
    const remainings = list.map((a) => a.minRemainingPercent ?? 100)
    const avgRemaining = remainings.reduce((s, v) => s + v, 0) / remainings.length
    const minRemaining = Math.min(...remainings)
    const avgUsed = clampPercent(100 - avgRemaining)

    const lines = list.map((acc) => {
      const rem = roundPct(acc.minRemainingPercent ?? 0)
      const tag = acc.from ? `[${acc.from}] ` : ''
      const primary = pickPrimaryWindow(acc.windows)
      const winText = primary ? ` (${primary.name})` : ''
      return `${tag}${acc.accountLabel}: 剩余 ${rem}%${winText}`
    })
    const tooltip = truncateText(`${first.providerLabel} · ${lines.join(' | ')}`, 250)

    summaries.push({
      providerKey,
      providerLabel: first.providerLabel,
      shortLabel: first.shortLabel,
      accountCount: list.length,
      avgRemainingPercent: avgRemaining,
      avgUsedPercent: avgUsed,
      minRemainingPercent: minRemaining,
      tone: toneForRemaining(minRemaining),
      tooltip
    })
  }

  summaries.sort((a, b) => {
    const oa = resolveProviderMeta(a.providerKey, a.providerLabel).order
    const ob = resolveProviderMeta(b.providerKey, b.providerLabel).order
    return oa - ob || a.providerLabel.localeCompare(b.providerLabel)
  })

  return summaries
}

export interface StatusBarPatch {
  id: (typeof STATUS_BAR_SLOT_IDS)[number]
  text?: string
  icon?: 'gauge' | 'warning'
  tone?: QuotaTone
  tooltip?: string
  visible: boolean
}

export function buildStatusBarPatches(
  snapshot: QuotaSnapshot,
  settings: MagpiePluginSettings
): StatusBarPatch[] {
  if (!snapshot.ok) {
    return STATUS_BAR_SLOT_IDS.map((id, idx) =>
      idx === 0
        ? {
            id,
            text: 'Magpie 离线',
            icon: 'warning',
            tone: 'warning',
            tooltip: truncateText(`无法连接 Magpie (${snapshot.sourceUrl}): ${snapshot.error ?? '未知错误'}`, 250),
            visible: true
          }
        : { id, visible: false }
    )
  }

  const maxSlots = Math.max(1, Math.min(STATUS_BAR_SLOT_IDS.length, settings.maxStatusBarProviders))
  const visibleGroups = snapshot.groups.slice(0, maxSlots)

  if (visibleGroups.length === 0) {
    return STATUS_BAR_SLOT_IDS.map((id, idx) =>
      idx === 0
        ? {
            id,
            text: 'Magpie 无配额',
            icon: 'gauge',
            tone: 'neutral',
            tooltip: 'Magpie 当前没有返回有效配额窗口，点击刷新。',
            visible: true
          }
        : { id, visible: false }
    )
  }

  return STATUS_BAR_SLOT_IDS.map((id, idx) => {
    const group = visibleGroups[idx]
    if (!group) return { id, visible: false }
    const pct = settings.showRemaining
      ? roundPct(group.avgRemainingPercent)
      : roundPct(group.avgUsedPercent)
    const countSuffix = group.accountCount > 1 ? `×${group.accountCount}` : ''
    const label = `${group.shortLabel}${countSuffix} ${pct}%`
    return {
      id,
      text: truncateText(label, 64),
      ...(idx === 0 ? { icon: 'gauge' as const } : {}),
      tone: group.tone,
      tooltip: truncateText(
        `${group.tooltip}（${settings.showRemaining ? '显示剩余' : '显示已用'}，点击刷新）`,
        255
      ),
      visible: true
    }
  })
}

export function formatLimitSummary(window: QuotaWindowItem, showRemaining: boolean): string | null {
  if (window.limit === null || window.limit <= 0) return null
  const ratio = showRemaining ? window.remainingPercent / 100 : window.usedPercent / 100
  const val = window.limit * ratio
  const fmt = (n: number): string => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
    if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '')
  }
  const unit = window.unit ? ` ${window.unit}` : ''
  return `${fmt(val)} / ${fmt(window.limit)}${unit}`
}
