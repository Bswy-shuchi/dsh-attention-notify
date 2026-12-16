# dsh-attention-notify · 设计契约

## 档位

工具。通知卡片是挂在 DSH 边缘的浮层，密度优先，颜色只用来标状态，不做装饰。

## 主参考

Linear（`E:\DSH\workfiles\awesome-design-md-main\design-md\linear.app\DESIGN.md`）。次参考：无。
理由：近黑画布 + 1px hairline + 单一强调色 + 12px 圆角，正好压住 348×76 这种小面积浮层，不会浮、不会空。

## Token 表

颜色不写死，全部来自 DSH 主题，由 `client.js` 读 CSS 变量后用 canvas 转成 `#rrggbb` 随卡片请求传进来：

| token | 来源 | 浅色 | 深色 |
|---|---|---|---|
| `surface.card` | `--dsw-alias-bg-overlay` | `#ffffff` | `#1f2023` |
| `surface.layer` | `--dsw-alias-bg-layer-1` | `#f7f7f8` | `#2a2b2f` |
| `surface.hover` | 计算值，见下 | `#eef3fd` | `#2c3242` |
| `border.hairline` | `--dsw-alias-border-l1` | `#e4e4e7` | `#33343a` |
| `text.primary` | `--dsw-alias-label-primary` | `#18181b` | `#e4e4e7` |
| `text.secondary` | `--dsw-alias-label-secondary` | `#71717a` | `#a1a1aa` |
| `accent` | `--dsw-alias-brand-primary` | `#2563eb` | `#3b82f6` |

- 几何：卡片 348×76，圆角 12，描边 1px 内缩；标题基线 15、会话名 40、左侧 6px 圆点 `(18, 35)`、`×` 命中区 `(310, 20, 24, 36)`。
- 字号：标题 9.75pt Bold，副行与 `×` 8.25–11pt，全部 Microsoft YaHei UI（系统栈，不引入字体文件）。

## hover 为什么是浅蓝

`surface.hover = mix(bg, accent, 8% 浅 / 14% 深)`，实测 `#eef3fd` / `#2c3242`。

- 工具档位允许颜色表达**状态**，而“整张卡可以点”就是一个状态；用中性灰只能说明“有反应”，用 accent 淡洗还能说明“点了会走”。
- 8% 是刻意压住的量：6%（`#f2f6fe`）在白色 DSH 页面上几乎测不出来，10% 往上开始像“已选中”，而这张卡点下去是“跳转并关掉”，不是选中。
- 深色底需要 14% 才有一致可辨度，8% 在 `#1f2023` 上与底色几乎同亮度。
- 不做成“边框也变蓝”：边框在 Linear 里是结构线，不承载状态；变蓝会和 `×`、圆点抢注意力。
- 文字对比度实测仍达标：标题 16.4:1、副行 4.9:1（浅色 `#eef3fd` 底），标题 11.8:1、副行 5.4:1（深色 `#2c3242` 底）。

## 组件状态

| 状态 | 表现 |
|---|---|
| default | 卡面 `surface.card`，1px hairline，圆点 accent，`×` 隐藏 |
| hover | 卡面 `surface.hover`，`×` 用 `text.secondary` 出现在右上 |
| click·卡身 | 提 DSH 窗口 + 写 `{"action":"open"}` + 关闭 |
| click·`×` | 只写 `{"action":"dismiss"}` + 关闭，不抢焦点 |
| 键盘 | 卡片是浮层不是表单，不设 tab 焦点；整卡可点，`×` 区只是禁区不是独立控件 |
| empty | 无待确认卡片时不建窗（窗口即状态） |

## 禁止项

- 不用第二个主色：全卡只有 accent 一种彩度。
- 不用阴影做层级：层级靠 1px hairline 和 12px 圆角。
- 不在卡片里塞子控件：文字一律 `TextRenderer.DrawText` 画进表单 Paint，否则 hover 时各控件重绘会出现方块。
- 不做半套深浅色：两套都从主题取，缺 token 才用兜底色。
- 不放大字号救可读性：卡片只有两行信息，字号变化只会破坏与 DSH 侧栏的比例。
