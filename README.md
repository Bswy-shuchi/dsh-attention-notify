# dsh-attention-notify

Pops one Windows notification per pending confirmation card — one toast per card, never collapsed into one — and clicking it jumps back to the session that asked.

有待确认的卡片时，弹一条 Windows 系统通知（每张卡片一条，互不覆盖）；点通知直接跳回那条卡片所在的会话。

[中文说明见下](#中文)

## What it adds

- Watches the current session for confirmation cards and spawns one toast per card through the local PowerShell host.
- Clicking a toast focuses DSH and switches to the session that produced the card.
- A small settings row on the *Plugins* page turns the whole thing off.

## How it works

- Read side: the session's pending confirmation cards. Write side: `%TEMP%\dsh-attention-notify\` — `req-*.json` (one request per toast), `ack-*.json` (which ones the user clicked) and `popup.log`.
- The toast is drawn by a local PowerShell WinForms window; the plugin makes no network calls and needs no credentials.
- The popup script is copied to `%TEMP%\dsh-attention-notify\popup.ps1` before each spawn. The plugin directory itself is not executed from (its path may contain non-ASCII characters, which breaks `powershell -File`).
- Exposes three local routes, all under `/api/attention/`: `cards` (list pending cards), `diag` (self-check) and `jump` (switch back to a session after a click).
- State is disposable: deleting `%TEMP%\dsh-attention-notify\` clears every trace.

## Install

```sh
dsh plugin add github:Bswy-shuchi/dsh-attention-notify
```

Then restart DSH. Trigger something that asks for approval — a toast appears in the bottom-right corner.

## Limitations

- Windows only (WinForms toast); there is no macOS or Linux path.
- One toast per card, and no batching: ten pending cards mean ten toasts.
- Closing the plugin does not delete `%TEMP%\dsh-attention-notify\`; delete the folder to clean up.

## Uninstall

Turn the plugin off, then delete `%TEMP%\dsh-attention-notify\`.

## License

MIT

---

## 中文

有待确认的卡片时，弹一条 Windows 通知（每张卡片一条，互不覆盖）；点通知直接跳回那条卡片所在的会话。

- **侧栏/插件页开关**：一键关掉全部通知。
- **读写位置**：读当前会话的待确认卡片；写 `%TEMP%\dsh-attention-notify\`（`req-*.json` 一次弹窗请求、`ack-*.json` 点过哪条、`popup.log`）。
- **不出网**：弹窗由本机 PowerShell 画出来，不需要任何凭据。
- **复制脚本再跑**：每次弹窗前把 `popup.ps1` 复制到 `%TEMP%\dsh-attention-notify\` 再 spawn——插件目录路径含中文时 `powershell -File` 会失败。
- **三条本机路由**：`/api/attention/cards`（列卡片）、`/api/attention/diag`（自检）、`/api/attention/jump`（点了通知后跳回会话）。

**装法**：`dsh plugin add github:Bswy-shuchi/dsh-attention-notify`，装完重启 DSH。

**限制**：只支持 Windows；一张卡一条通知、不合并；关插件不会自动删 `%TEMP%\dsh-attention-notify\`，要清就手动删。
