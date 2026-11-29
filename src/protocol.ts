// Shared panel <-> worker contract and JSON data shapes.
export type QuotaTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export interface QuotaWindowItem {
  name: string
  usedPercent: number
  remainingPercent: number
  limit: number | null
  unit: string | null
  resetsAtMs: number | null
}

export interface QuotaAccountItem {
  id: string
  rawProvider: string
  providerKey: string
  providerLabel: string
  shortLabel: string
  accountLabel: string
  plan: string | null
  from: string | null
  kind: string
  error: string | null
  readAtMs: number | null
  balance: number | null
  currency: string | null
  windows: QuotaWindowItem[]
  /** Remaining % of the tightest (most used) active window, or null when no windows. */
  minRemainingPercent: number | null
  /** Used % of the tightest window. */
  maxUsedPercent: number | null
}

export interface ProviderGroupSummary {
  providerKey: string
  providerLabel: string
  shortLabel: string
  accountCount: number
  /** Average remaining % across accounts' tightest window. */
  avgRemainingPercent: number
  /** Average used % across accounts' tightest window. */
  avgUsedPercent: number
  /** Lowest remaining % among accounts in this group. */
  minRemainingPercent: number
  tone: QuotaTone
  tooltip: string
}

export interface QuotaSnapshot {
  fetchedAtMs: number
  sourceUrl: string
  ok: boolean
  error: string | null
  accounts: QuotaAccountItem[]
  groups: ProviderGroupSummary[]
}

export interface MagpiePluginSettings {
  magpieUrl: string
  keptOnly: boolean
  refreshIntervalSec: number
  showRemaining: boolean
  maxStatusBarProviders: number
  hideErrorAccounts: boolean
}

export interface QuotaStatePayload {
  snapshot: QuotaSnapshot
  settings: MagpiePluginSettings
  hasApiKey: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** Returns the latest cached snapshot (fetching once if empty). */
    'quotas.get': { output: QuotaStatePayload }
    /** Fetches fresh quotas from Magpie immediately and updates status bar + panels. */
    'quotas.refresh': {
      input?: { live?: boolean }
      output: QuotaStatePayload
    }
    /** Stores the Magpie API key in Orca's encrypted secret store and refreshes immediately. */
    'auth.setApiKey': {
      input: { apiKey: string }
      output: QuotaStatePayload
    }
    /** Removes the stored Magpie API key and refreshes immediately. */
    'auth.clearApiKey': {
      output: QuotaStatePayload
    }
    /** Updates the Magpie base URL setting and refreshes immediately. */
    'config.setUrl': {
      input: { magpieUrl: string }
      output: QuotaStatePayload
    }
  }
  interface PluginPanelEvents {
    /** Broadcast to all open panels whenever the quota snapshot, settings, or auth state change. */
    'quotas.updated': QuotaStatePayload
  }
}
