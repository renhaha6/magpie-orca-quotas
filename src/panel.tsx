import {
  atom,
  Badge,
  Button,
  Card,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Input,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  type PanelContext
} from 'orca'
import type { MagpiePluginSettings, QuotaAccountItem, QuotaSnapshot, QuotaStatePayload } from './protocol'
import { DEFAULT_SETTINGS, formatLimitSummary, toneForRemaining } from './quotas'

const snapshotAtom = atom<QuotaSnapshot | null>(null)
const settingsAtom = atom<MagpiePluginSettings>(DEFAULT_SETTINGS)
const hasApiKeyAtom = atom<boolean>(false)
const loadingAtom = atom<boolean>(false)
const authBusyAtom = atom<boolean>(false)
const authFeedbackAtom = atom<string | null>(null)
const urlDraftAtom = atom<string>('')
const apiKeyDraftAtom = atom<string>('')
const providerFilterAtom = atom('providerFilter', 'all', { persist: 'plugin' })
const showRemainingOverrideAtom = atom<boolean | null>('showRemainingOverride', null, {
  persist: 'plugin'
})
const showErrorsAtom = atom('showErrors', false, { persist: 'plugin' })

function applyState(state: QuotaStatePayload): void {
  set(snapshotAtom, state.snapshot)
  set(settingsAtom, state.settings)
  set(hasApiKeyAtom, state.hasApiKey)
  if (!read(urlDraftAtom)) {
    set(urlDraftAtom, state.settings.magpieUrl)
  }
}

async function requestRefresh(live = false): Promise<void> {
  if (read(loadingAtom)) return
  set(loadingAtom, true)
  try {
    const res = await plugin.request('quotas.refresh', { live })
    applyState(res)
  } finally {
    set(loadingAtom, false)
  }
}

async function saveUrl(): Promise<void> {
  if (read(authBusyAtom)) return
  const nextUrl = read(urlDraftAtom).trim()
  if (!nextUrl) return
  set(authBusyAtom, true)
  set(authFeedbackAtom, null)
  try {
    const res = await plugin.request('config.setUrl', { magpieUrl: nextUrl })
    applyState(res)
    set(urlDraftAtom, res.settings.magpieUrl)
    set(authFeedbackAtom, res.snapshot.ok ? '地址已更新并连接成功' : `地址已更新：${res.snapshot.error ?? '连接失败'}`)
  } catch (err) {
    set(authFeedbackAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(authBusyAtom, false)
  }
}

async function saveApiKey(): Promise<void> {
  if (read(authBusyAtom)) return
  const draft = read(apiKeyDraftAtom).trim()
  if (!draft) return
  set(authBusyAtom, true)
  set(authFeedbackAtom, null)
  try {
    const res = await plugin.request('auth.setApiKey', { apiKey: draft })
    applyState(res)
    set(apiKeyDraftAtom, '')
    set(authFeedbackAtom, res.snapshot.ok ? 'API Key 已加密保存并连接成功' : `API Key 已保存：${res.snapshot.error ?? '连接失败'}`)
  } catch (err) {
    set(authFeedbackAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(authBusyAtom, false)
  }
}

async function clearApiKey(): Promise<void> {
  if (read(authBusyAtom)) return
  set(authBusyAtom, true)
  set(authFeedbackAtom, null)
  try {
    const res = await plugin.request('auth.clearApiKey')
    applyState(res)
    set(apiKeyDraftAtom, '')
    set(authFeedbackAtom, '已清除已保存的 API Key')
  } catch (err) {
    set(authFeedbackAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(authBusyAtom, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('quotas.updated', (state) => {
      applyState(state)
    })
  )

  set(loadingAtom, true)
  void plugin
    .request('quotas.get')
    .then((state) => {
      applyState(state)
    })
    .finally(() => {
      set(loadingAtom, false)
    })
}

function AccountCard(props: { account: QuotaAccountItem; showRemaining: boolean }) {
  const { account, showRemaining } = props
  const primaryRemaining = account.minRemainingPercent
  const badgeTone = primaryRemaining === null ? 'neutral' : toneForRemaining(primaryRemaining)
  const titleParts = [account.providerLabel, account.from ? `· ${account.from}` : '']
    .filter(Boolean)
    .join(' ')

  return (
    <Card title={account.accountLabel} description={account.plan ? `${titleParts} · ${account.plan}` : titleParts}>
      <Stack gap="sm">
        <Row justify="between" align="center">
          <Row gap="xs" align="center" wrap>
            <Badge tone="accent">{account.shortLabel}</Badge>
            {account.from ? <Badge tone="neutral">{account.from}</Badge> : null}
            {account.plan ? <Badge tone="neutral">{account.plan}</Badge> : null}
          </Row>
          {primaryRemaining !== null ? (
            <Badge tone={badgeTone}>
              {showRemaining
                ? `剩余 ${Math.round(primaryRemaining)}%`
                : `已用 ${Math.round(100 - primaryRemaining)}%`}
            </Badge>
          ) : null}
        </Row>

        {account.error ? (
          <Text tone="warning" size="xs">
            {account.error}
          </Text>
        ) : account.windows.length === 0 ? (
          <Text muted size="xs">
            暂无配额窗口数据
          </Text>
        ) : (
          <Stack gap="xs">
            {account.windows.map((win) => {
              const displayPct = Math.round(showRemaining ? win.remainingPercent : win.usedPercent)
              const limitText = formatLimitSummary(win, showRemaining)
              const winTone = toneForRemaining(win.remainingPercent)
              return (
                <Stack gap="none">
                  <Row justify="between" align="center">
                    <Text size="xs" weight="medium">
                      {win.name}
                    </Text>
                    <Text size="xs" tone={winTone}>
                      {displayPct}%{limitText ? ` · ${limitText}` : ''}
                    </Text>
                  </Row>
                  <Progress label={win.name} labelHidden value={displayPct} />
                  {win.resetsAtMs !== null ? (
                    <Text muted size="xs">
                      重置 <RelativeTime at={win.resetsAtMs} />
                    </Text>
                  ) : null}
                </Stack>
              )
            })}
          </Stack>
        )}
      </Stack>
    </Card>
  )
}

export default function Panel() {
  const snapshot = read(snapshotAtom)
  const settings = read(settingsAtom)
  const hasApiKey = read(hasApiKeyAtom)
  const loading = read(loadingAtom)
  const authBusy = read(authBusyAtom)
  const authFeedback = read(authFeedbackAtom)
  const urlDraft = read(urlDraftAtom) || settings.magpieUrl
  const apiKeyDraft = read(apiKeyDraftAtom)
  const filter = read(providerFilterAtom)
  const showRemainingOverride = read(showRemainingOverrideAtom)
  const showErrors = read(showErrorsAtom)

  const showRemaining =
    showRemainingOverride !== null ? showRemainingOverride : settings.showRemaining

  const allAccounts = snapshot?.accounts ?? []
  const errorCount = allAccounts.filter((a) => Boolean(a.error) && a.windows.length === 0).length
  const providerOptions = [
    { value: 'all', label: `全部厂商 (${allAccounts.length})` },
    ...Array.from(
      new Map(allAccounts.map((a) => [a.providerKey, a.providerLabel])).entries()
    ).map(([value, label]) => ({ value, label }))
  ]

  const filteredAccounts = allAccounts.filter((acc) => {
    if (filter !== 'all' && acc.providerKey !== filter) return false
    if (!showErrors && settings.hideErrorAccounts && acc.error && acc.windows.length === 0) {
      return false
    }
    return true
  })

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Stack gap="none">
          <Heading level={2}>Magpie Quotas</Heading>
          {snapshot ? (
            <Text muted size="xs">
              更新于 <RelativeTime at={snapshot.fetchedAtMs} />
            </Text>
          ) : (
            <Text muted size="xs">
              正在读取 Magpie…
            </Text>
          )}
        </Stack>
        <Row gap="xs" align="center">
          {loading ? <Spinner label="刷新中" labelHidden /> : null}
          <IconButton
            icon="refresh"
            label="刷新缓存配额"
            tooltip="从 Magpie 缓存快速刷新"
            variant="ghost"
            size="sm"
            disabled={loading}
            onPress={() => void requestRefresh(false)}
          />
          <Button
            size="xs"
            variant="outline"
            disabled={loading}
            onPress={() => void requestRefresh(true)}
          >
            实时刷新
          </Button>
        </Row>
      </Row>

      {snapshot && !snapshot.ok ? (
        <Card title="连接 Magpie 失败" description={snapshot.sourceUrl}>
          <Text tone="warning" size="xs">
            {snapshot.error ?? '请确认 Magpie 正在运行'}
          </Text>
        </Card>
      ) : null}

      {snapshot && snapshot.groups.length > 0 ? (
        <Row gap="xs" wrap>
          {snapshot.groups.map((g) => {
            const pct = Math.round(showRemaining ? g.avgRemainingPercent : g.avgUsedPercent)
            return (
              <Badge tone={g.tone}>
                {g.shortLabel}
                {g.accountCount > 1 ? `×${g.accountCount}` : ''} {pct}%
              </Badge>
            )
          })}
        </Row>
      ) : null}

      <Collapsible
        title="连接与鉴权"
        description={hasApiKey ? `${settings.magpieUrl} · 已配置 API Key` : `${settings.magpieUrl} · 无鉴权`}
      >
        <Stack gap="sm">
          <Input
            label="Magpie 地址"
            value={urlDraft}
            placeholder="http://127.0.0.1:3425"
            disabled={authBusy}
            onChange={(val) => set(urlDraftAtom, val)}
            onSubmit={() => void saveUrl()}
          />
          <Row gap="xs">
            <Button size="xs" variant="outline" disabled={authBusy} onPress={() => void saveUrl()}>
              保存地址
            </Button>
          </Row>
          <Separator />
          <Row justify="between" align="center">
            <Text size="xs" weight="medium">
              远程 API Key（Bearer）
            </Text>
            <Badge tone={hasApiKey ? 'success' : 'neutral'}>
              {hasApiKey ? '已加密保存' : '未设置'}
            </Badge>
          </Row>
          <Input
            label="API Key"
            labelHidden
            type="password"
            value={apiKeyDraft}
            placeholder="远程 / Tailscale 连接时填入 Magpie lanKey"
            disabled={authBusy}
            onChange={(val) => set(apiKeyDraftAtom, val)}
            onSubmit={() => void saveApiKey()}
          />
          <Row gap="xs">
            <Button
              size="xs"
              disabled={authBusy || !apiKeyDraft.trim()}
              onPress={() => void saveApiKey()}
            >
              保存 Key
            </Button>
            {hasApiKey ? (
              <Button size="xs" variant="ghost" tone="danger" disabled={authBusy} onPress={() => void clearApiKey()}>
                清除 Key
              </Button>
            ) : null}
          </Row>
          {authFeedback ? (
            <Text muted size="xs">
              {authFeedback}
            </Text>
          ) : null}
        </Stack>
      </Collapsible>

      <Stack gap="xs">
        <Select
          label="按厂商筛选"
          labelHidden
          value={providerOptions.some((o) => o.value === filter) ? filter : 'all'}
          options={providerOptions}
          onChange={(val) => set(providerFilterAtom, val)}
        />
        <Row justify="between" align="center" wrap>
          <Switch
            label={showRemaining ? '显示剩余 %' : '显示已用 %'}
            checked={showRemaining}
            onChange={(checked) => set(showRemainingOverrideAtom, checked)}
          />
          {errorCount > 0 ? (
            <Switch
              label={`显示异常 (${errorCount})`}
              checked={showErrors}
              onChange={(checked) => set(showErrorsAtom, checked)}
            />
          ) : null}
        </Row>
      </Stack>

      <Separator />

      {!snapshot && loading ? (
        <EmptyState title="正在连接 Magpie" description="读取 /v1/magpie/quotas" icon="gauge" />
      ) : filteredAccounts.length === 0 ? (
        <EmptyState
          title="没有匹配的配额项"
          description="请确认 Magpie 已运行，或展开上方「连接与鉴权」检查地址与 Key。"
          icon="gauge"
        />
      ) : (
        <Stack gap="sm">
          {filteredAccounts.map((acc) => (
            <AccountCard account={acc} showRemaining={showRemaining} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}
