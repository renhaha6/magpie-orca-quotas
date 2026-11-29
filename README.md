# Magpie Quotas for Orca

在 **Orca** 底部状态栏与侧边栏中实时显示 **Magpie**（`/v1/magpie/quotas`）配置的 AI 订阅配额与重置时间。

- **零构建依赖**：纯 TypeScript + Orca 声明式 TSX 组件，无第三方运行时依赖。
- **底部状态栏常驻**：按厂商自动聚合并展示多账号平均剩余（或已用）额度（最多 6 个槽位），低余量自动高亮 `warning` / `danger`，悬停查看各账号明细，点击立即刷新。
- **侧边栏完整面板**：展示全部订阅账号与窗口进度条、额度数值、自动更新的重置倒计时（`<RelativeTime>`），支持按厂商筛选、切换剩余/已用百分比和手动实时刷新。
- **支持本机与远程（Tailscale / 局域网）连接**：内置 `Authorization: Bearer <API Key>` 鉴权支持，API Key 使用 Orca 原生 `secrets:own`（系统钥匙串 / Keyring）加密存储，不明文落盘。

---

## 安装

确保 Orca 版本 `>= 1.4.248`，并在 **Settings → Plugins** 中启用插件功能。

### 方式一：从 GitHub 直接安装（推荐）

```bash
orca plugin install renhaha6/magpie-orca-quotas
```

首次安装会提示需要确认的权限列表与审批指纹（`ap1-...`），确认无误后附带 `--approve <指纹>` 重新执行即可。

### 方式二：从本地目录安装

```bash
git clone https://github.com/renhaha6/magpie-orca-quotas.git
orca plugin install ./magpie-orca-quotas
```

---

## 跨设备连接（Tailscale / 局域网）

Orca 插件运行在各桌面客户端本地。如果你在 Mac 上运行 Magpie，在另一台 Windows / Linux 电脑上使用 Orca：

1. 在另一台电脑的 Orca 中同样安装本插件。
2. 暴露 Mac 上的 Magpie 服务（二选一）：
   - **推荐（Tailscale Serve，仅限你自己的 Tailnet，不暴露局域网）**：在运行 Magpie 的机器上执行：
     ```bash
     tailscale serve --bg http://127.0.0.1:3425
     ```
     然后使用 Tailscale 分配的 HTTPS 地址（如 `https://<your-machine>.<your-tailnet>.ts.net`）。
   - **或者开启 Magpie 局域网访问**：在 Magpie 设置中开启局域网访问并获取 `lanKey`，使用 `http://<tailscale-ip>:3425`。
3. 在 Orca 右侧栏打开 **Magpie Quotas**，展开「**连接与鉴权**」：
   - 填写 Magpie 地址并点击「保存地址」；
   - 如启用了鉴权，填入 Magpie 的 `lanKey` / API Key 并点击「保存 Key」（使用系统钥匙串加密保存）。

---

## 设置项

在 **Orca Settings → Plugins → Magpie Quotas** 中可调整：

| 设置项 | 说明 | 默认值 |
| --- | --- | --- |
| `magpieUrl` | Magpie 服务地址 | `http://127.0.0.1:3425` |
| `keptOnly` | 定时轮询附加 `?kept=1` 读缓存，避免触发上游限流 | `true` |
| `refreshIntervalSec` | 后台刷新间隔（10~600 秒） | `30` |
| `showRemaining` | 开启显示剩余 %，关闭显示已用 % | `true` |
| `maxStatusBarProviders` | 底部状态栏最多展示的厂商槽位数（1~6） | `5` |
| `hideErrorAccounts` | 默认隐藏报错且无窗口数据的账号 | `true` |

---

## 开发与测试

```bash
orca plugin validate .
orca plugin test .
orca plugin check .
```
