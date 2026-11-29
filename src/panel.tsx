import {
  atom,
  Badge,
  Button,
  Card,
  EmptyState,
  Heading,
  IconButton,
  Input,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  update,
  type PanelContext
} from 'orca'
import type { MagpiePluginSettings, QuotaAccountItem, QuotaSnapshot, QuotaStatePayload } from './protocol'
import { DEFAULT_SETTINGS, formatLimitSummary, toneForRemaining } from './quotas'

const snapshotAtom = atom<QuotaSnapshot | null>(null)
const settingsAtom = atom<MagpiePluginSettings>(DEFAULT_SETTINGS)
const hasApiKeyAtom = atom<boolean>(false)
const loadingAtom = atom<boolean>(false)
const configOpenAtom = atom<boolean>(false)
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
    set(
      authFeedbackAtom,
      res.snapshot.ok ? '地址已更新并连接成功' : `地址已更新：${res.snapshot.error ?? '连接失败'}`
    )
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
    set(
      authFeedbackAtom,
      res.snapshot.ok ? 'API Key 已加密保存并连接成功' : `API Key 已保存：${res.snapshot.error ?? '连接失败'}`
    )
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
  const subtitle = [account.providerLabel, account.from, account.plan].filter(Boolean).join(' · ')

  return (
    <Card title={account.accountLabel} description={subtitle}>
      <Stack gap="xs">
        <Row justify="between" align="center">
          <Row gap="xs" align="center" wrap>
            <Badge tone="accent">{account.shortLabel}</Badge>
            {account.from ? <Badge tone="neutral">{account.from}</Badge> : null}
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
  const configOpen = read(configOpenAtom)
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
  const visibleGroups = snapshot?.groups ?? []
  const activeFilter =
    filter === 'all' || allAccounts.some((a) => a.providerKey === filter) ? filter : 'all'

  const filteredAccounts = allAccounts.filter((acc) => {
    if (activeFilter !== 'all' && acc.providerKey !== activeFilter) return false
    if (!showErrors && settings.hideErrorAccounts && acc.error && acc.windows.length === 0) {
      return false
    }
    return true
  })

  return (
    <Stack gap="sm">
      {/* Compact single-row header toolbar */}
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={3}>Magpie</Heading>
          {snapshot ? (
            <Text muted size="xs">
              <RelativeTime at={snapshot.fetchedAtMs} />
            </Text>
          ) : null}
          {loading ? <Spinner label="刷新中" labelHidden /> : null}
        </Row>
        <Row gap="none" align="center">
          <Button
            size="xs"
            variant="ghost"
            tooltip="切换显示剩余 % / 已用 %"
            onPress={() => set(showRemainingOverrideAtom, !showRemaining)}
          >
            {showRemaining ? '剩余%' : '已用%'}
          </Button>
          <IconButton
            icon="refresh"
            label="刷新缓存配额"
            tooltip="从缓存快速刷新"
            variant="ghost"
            size="xs"
            disabled={loading}
            onPress={() => void requestRefresh(false)}
          />
          <IconButton
            icon="zap"
            label="实时刷新"
            tooltip="强制实时刷新（绕过缓存）"
            variant="ghost"
            size="xs"
            disabled={loading}
            onPress={() => void requestRefresh(true)}
          />
          <IconButton
            icon="settings"
            label="连接与鉴权"
            tooltip={hasApiKey ? `连接设置 (${settings.magpieUrl} · 已设 Key)` : `连接设置 (${settings.magpieUrl})`}
            variant={configOpen ? 'outline' : 'ghost'}
            size="xs"
            onPress={() => update(configOpenAtom, (v) => !v)}
          />
        </Row>
      </Row>

      {/* Connection & auth drawer — hidden until settings icon is clicked */}
      {configOpen ? (
        <Card title="连接与鉴权" description={hasApiKey ? '已加密保存 API Key' : '未设置 API Key'}>
          <Stack gap="xs">
            <Input
              label="Magpie 地址"
              value={urlDraft}
              placeholder="http://127.0.0.1:3425"
              disabled={authBusy}
              onChange={(val) => set(urlDraftAtom, val)}
              onSubmit={() => void saveUrl()}
            />
            <Input
              label="API Key (Bearer)"
              type="password"
              value={apiKeyDraft}
              placeholder="留空则保持不变；远程连接填 Gateway Key"
              disabled={authBusy}
              onChange={(val) => set(apiKeyDraftAtom, val)}
              onSubmit={() => void saveApiKey()}
            />
            <Row gap="xs" wrap>
              <Button size="xs" variant="outline" disabled={authBusy} onPress={() => void saveUrl()}>
                保存地址
              </Button>
              <Button
                size="xs"
                disabled={authBusy || !apiKeyDraft.trim()}
                onPress={() => void saveApiKey()}
              >
                保存 Key
              </Button>
              {hasApiKey ? (
                <Button
                  size="xs"
                  variant="ghost"
                  tone="danger"
                  disabled={authBusy}
                  onPress={() => void clearApiKey()}
                >
                  清除 Key
                </Button>
              ) : null}
            </Row>
            {errorCount > 0 ? (
              <Switch
                label={`显示异常账号 (${errorCount})`}
                checked={showErrors}
                onChange={(checked) => set(showErrorsAtom, checked)}
              />
            ) : null}
            {authFeedback ? (
              <Text muted size="xs">
                {authFeedback}
              </Text>
            ) : null}
          </Stack>
        </Card>
      ) : null}

      {snapshot && !snapshot.ok ? (
        <Card title="连接失败" description={snapshot.sourceUrl}>
          <Stack gap="xs">
            <Text tone="warning" size="xs">
              {snapshot.error ?? '请确认 Magpie 正在运行'}
            </Text>
            {!configOpen ? (
              <Button size="xs" variant="outline" onPress={() => set(configOpenAtom, true)}>
                打开连接与鉴权设置
              </Button>
            ) : null}
          </Stack>
        </Card>
      ) : null}

      {/* Compact combined summary + filter chips */}
      {visibleGroups.length > 1 ? (
        <Row gap="xs" wrap>
          <Button
            size="xs"
            variant={activeFilter === 'all' ? 'solid' : 'ghost'}
            onPress={() => set(providerFilterAtom, 'all')}
          >
            全部 ({allAccounts.filter((a) => showErrors || !settings.hideErrorAccounts || !a.error || a.windows.length > 0).length})
          </Button>
          {visibleGroups.map((g) => {
            const pct = Math.round(showRemaining ? g.avgRemainingPercent : g.avgUsedPercent)
            const selected = activeFilter === g.providerKey
            return (
              <Button
                size="xs"
                variant={selected ? 'solid' : 'outline'}
                tone={selected ? 'accent' : g.tone}
                onPress={() => set(providerFilterAtom, selected ? 'all' : g.providerKey)}
              >
                {g.shortLabel}
                {g.accountCount > 1 ? `×${g.accountCount}` : ''} {pct}%
              </Button>
            )
          })}
        </Row>
      ) : null}

      <Separator />

      {!snapshot && loading ? (
        <EmptyState title="正在连接 Magpie" description="读取 /v1/magpie/quotas" icon="gauge" />
      ) : filteredAccounts.length === 0 ? (
        <EmptyState
          title="没有匹配的配额项"
          description="点击右上角齿轮检查地址与 API Key，或刷新重试。"
          icon="gauge"
        />
      ) : (
        <Stack gap="xs">
          {filteredAccounts.map((acc) => (
            <AccountCard account={acc} showRemaining={showRemaining} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}
