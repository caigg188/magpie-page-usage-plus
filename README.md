# 用量速览Pro · magpie 页面插件

在 magpie 窗口的左侧栏加一个 **用量+** 页面：模型、供应商（含每把 key）、搜索渠道（含每把 key）、生图、MCP 的今天 / 7 天 / 30 天用量，一屏看完。

它是在 [`@magpie-community/page-usage`](https://github.com/magpie-community/plugins/tree/main/packages/usage)（只读 `usage:summary`、只显示模型）的基础上扩出来的：视觉、`view.js` 的组织方式、i18n 都沿用那一个；数据面换成插件自己的本地服务，才能拿到按类目、按 key 的明细。

## 为什么不是一个纯页面插件

magpie 给页面插件的读只有三个（`internal/plugin/page.go` 的 `PageReads`）：

```
usage:summary   总量 + top 20 模型
usage:day       某天 → 每个 agent → 每个模型（带 provider 名）
providers:list  供应商 id 与名字
```

没有 kind 维度（搜索 / MCP / 生图分不出来），也没有 key 维度。而页面本身跑在 `sandbox="allow-scripts"`、`connect-src 'none'` 的 frame 里，**不能 fetch**，连自己的服务都探测不了——唯一被允许的联网动作是把自身导航到别处。

所以走官方支持的「带路页 + 本地服务」：

```
magpie 窗口
 └─ iframe：page/index.html + boot.js（带路页）
      │  读 magpie.theme / magpie.options / magpie.service
      │  location.replace(服务地址)
      ▼
   127.0.0.1:3488（宿主 index.mjs → lib/server.mjs）
      ├─ GET /            真界面 ui/*
      └─ GET /api/data    数据
```

## 数据从哪来

| 来源 | 拿什么 | 说明 |
|---|---|---|
| `GET /v1/magpie/usage?period=…` | 总量、时序、模型、供应商、供应商 key、账号 | 与窗口里「用量」页同一套 JSON，含费用 |
| `GET /v1/magpie/usage/requests?purpose=kind:web_search` | 搜索明细（渠道、key、耗时、状态） | `limit` 上限 500，按页翻完 |
| `GET /v1/magpie/usage/requests?purpose=kind:mcp` | MCP 工具调用（服务器、工具、耗时） | 同上 |
| `~/.config/magpie/usage.jsonl` | 生图（`operation=generate_content`） | 网关接口没有 operation 过滤，见下 |
| `~/.config/magpie/providers.json` | 搜索渠道与 key 清单 | 用来列出「配了但没用过」的 key |
| `https://api.tavily.com/usage` | Tavily 每把 key 已用/上限/套餐 | 只在服务端问，5 分钟缓存一次（落盘，429 退避 10 分钟） |

**为什么生图单独走账本**：网关的 requests 接口只能按 `purpose` 过滤，`generate_content` 的行落在 `purpose=unmarked`（数万行），翻页不现实；而账本里 `generate_content` 的行没有重复（每行一个 route_id），计数可信。账本里普通对话行会按重试写多条，所以其它类目一律走网关接口。

**模型自带搜索单独列一组**：`providerKeyId` 为空的搜索行是模型供应商自己跑的 web search（Codex 的 `web_search`、WorkBuddy 的搜索），不消耗任何搜索渠道的 key，页面上标成「模型自带搜索 · 不经渠道」。

## 装

```sh
magpie plugin add /Users/caizg/myProjects/magpie-page-usage-plus
```

装完在左侧栏 **插件** 组里出现「用量速览Pro」。改完代码后在 magpie 里把插件关一次再开，或重启 magpie，宿主会重新加载。

插件选项（`plugins.json` 里的 `options`）：

```json
{ "port": 3488 }
```

端口被占用时服务每 500ms 重试，最多 60 秒；端口等于 magpie 网关端口时会被拒绝。

## 开发

```sh
node --test test/*.test.mjs      # 纯函数单测（聚合、脱敏、渲染逻辑）
node lib/server.mjs --port 3488  # 单独起服务，浏览器直接看 http://127.0.0.1:3488/
```

单独起服务时页面拿不到 magpie 的主题变量，可以用 `?theme=dark|light&lang=zh` 指定；装进 magpie 后主题由窗口带过来。

## 页面内容

- 四个磁贴：调用、错误率、Token、费用。
- 三个类目卡：搜索、MCP、生图（点一下切到对应页签）。
- 时序柱：今天按小时，7 / 30 天按天。
- 页签：
  - **模型**：按「模型 + 供应商」合并（网关是按账号拆行的），调用 / Token / 费用 / 错误。
  - **供应商**：每个供应商的调用、Token、费用、错误、key 数。
  - **Agent**：谁在花钱——Codex、DeepSeek Harness、Hermes、Claude Code、magpie 自己……按费用排。
  - **账号**：供应商 → 账号（订阅账号）或 key（按量付费）→ 模型，点一行展开它的模型。
  - **搜索**：上面两张卡是 Tavily 每把 key 的官方额度、以及搜索的按小时/按天趋势；下面模型自带搜索一组，再按渠道分组列每把 key，配置了但没用的 key 置灰。
  - **生图**：按「渠道 + 模型」列次数、失败、平均耗时（同一个模型走不同渠道会分开），上面还有成功率与按小时/按天趋势。
  - **MCP**：按服务器分组，每个工具的调用、失败、平均耗时。

## 安全

- 服务只绑 `127.0.0.1`，只读，没有写接口。
- 只允许 `Origin` 为空（本页 / 直接打开）或 `null`（沙盒 frame）的请求读 `/api/data`，其它来源 403。
- 搜索 key 在服务端脱敏（首 4 + `…` + 末 4），页面永远拿不到完整 key。
- 沙盒 frame 的 origin 是 opaque，WebKit 不认 `'self'`：CSP 与 CORS 都用完整源写。

## 文件

```
index.mjs          宿主部分：起服务（不等端口，避免插件加载超时）
lib/server.mjs     HTTP 服务：静态界面 + /api/data + CSP/CORS
lib/data.mjs       数据装配与聚合（纯函数，可测）
lib/gateway.mjs    网关用量接口（含翻页）
lib/ledger.mjs     账本里取生图（按 mtime 缓存）
lib/config.mjs     配置目录 / 账本路径 / 网关地址
lib/mask.mjs       key 脱敏与尾号比对
page/              带路页（magpie 里加载的那一页）
ui/                真界面（服务提供的那一页）
test/              node:test 单测
DESIGN.md          调研与设计记录
```

## 已知限制

- 费用以 magpie 的价格表为准；没有定价的调用计入 `unpriced`，费用里不含它们。
- 搜索 / MCP 明细按页取（每页 500 条），30 天量级下要翻 5 + 3 页，首次打开约 1–2 秒；之后 15 秒内走缓存。
- Tavily 额度 5 分钟才读一次（Tavily 允许 10 分钟 10 次），缓存落盘，宿主重启不会重新问一遍；被 429 时按 10 分钟退避，手上还有上次的数就先显示并标「缓存」，真的没有才说「读不到额度」。
- 按量付费供应商若有多把 key，模型只归得到「#key」这一层，无法再细分到单个 key（网关的 models 不带 key 维度）。
- 时序的横轴标签用 magpie 给的 `label`（英文月份缩写），没有本地化。
