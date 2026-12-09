---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-27-thinking-cap-auto-continue-source

[English](2026-12-27-thinking-cap-auto-continue-source.md) | 中文

## 概述

在持久化历史中恢复 fork 的 `thinking-cap-auto-continue` 消息 source：`user/message`、`developer/message`、`agent/inbox/spliced` 插入消息和 `session/title-llm-request` 消息的 `source` 联合新增 `{ kind: "thinking-cap-auto-continue" }` 变体；此前 upstream 的历史权威记录取代了旧确认。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-27-thinking-cap-auto-continue-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "5ff4819cd01c7a11079489e9ff6e9b484255e49414bb1e5c326270d3de8bd5de"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "b33f92a00bb57207f6ef042c20ec3c9078209b2cdbc564a5b5d95084a9ee3052"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "07444560cee713d483dd3f1d7c2dfc25068af37dad2bc3692a3b4d93e304134e"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "19831950569e400b565d21e93de49859222f95244a908da2868a5fc6325a8037"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

这是新增消息 source 联合变体的同版本变更。早于该 kind 的 reader 保留用户消息文本，并把未知 source 当作不透明值；新 reader 接受该变体。旧 writer 从不产生它，既有各 source kind 的旧含义不变。自动续写策略事件仍为 ignorable，不含该变体的旧日志仍然默认关闭自动续写。

<a id="verification"></a>
## 验证

重建持久化 schema 后只报告上述四个兼容的联合变体新增；`pnpm run verify-persistence-changes` 通过。auto-continue 测试覆盖写入该 source 与重放，仓库 typecheck 通过。

<a id="dev-note"></a>
## 开发备注

无。
