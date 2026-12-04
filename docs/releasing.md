# 发版（维护者）

> README 只放使用者关心的内容，这份是给维护自己的。

CI 负责暂存，在 npm 网页用通行密钥批准后才上线（2FA 决定 npm 只能「先暂存、再批准」）。

## 正常发版

```sh
node --test test/*.test.mjs
npm version patch          # 自动 commit + 注记 tag
git push --follow-tags     # 触发 .github/workflows/publish.yml
```

工作流：跑测试 → `npm stage publish --provenance`（OIDC 可信发布，npm 侧登记的 `publish.yml` 只有 stage 权限）→ 你在网页批准。

批准命令（本机 npm 11.13 没有 `stage`，用 npx 拿新版）：

```sh
npx -y npm@latest stage list
npx -y npm@latest stage approve <stage-id> -y
```

## 两个坑

- `--follow-tags` **只推注记 tag**。`npm version` 生成的是注记 tag；手打 `git tag` 要加 `-a`，否则工作流不触发。
- 批准之后再跑 `npm publish` 会报 `cannot publish over the previously published versions` —— 它已经发布了。

## 测试要时区无关

CI 跑在 UTC。测试里不要写死 `+08:00` 的时间戳，用 `new Date(y, m, d, h)` 按本地时间构造，否则本机过、CI 挂（0.1.2 就是这么挂的）。本机可以先自检：

```sh
TZ=UTC node --test test/*.test.mjs
```

## 两种安装形态

- 开发：`magpie plugin rm magpie-page-usage-plus && magpie plugin add /Users/caizg/myProjects/magpie-page-usage-plus`（改完 ⌘R 重载）
- 使用：`magpie plugin rm magpie-page-usage-plus && magpie plugin add npm:magpie-page-usage-plus`（`npm:` 前缀必需，短名会去社区 registry 解析）
