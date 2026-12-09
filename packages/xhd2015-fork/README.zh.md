---
description: "fork 独有能力分组：本 fork 自有代码的归属，rebase 时哪些文件靠重新生成而非合并，以及哪些补丁必须留在上游文件里。"
kind: "package-group"
---

# xhd2015-fork/ — fork 独有能力

[English](README.md) | 中文

## 概述

本组容纳本 fork 在上游之上新增的能力。实现代码放在这里；上游文件只保留触达它的接线。在 rebase 或搬迁 fork 功能之前先读本页：它列明 rebase 时靠重新生成而非合并的文件、绝不能从上游整份取回的文件，以及无法离开上游文件的补丁。

## 目录

- [包](#packages)
- [本组容纳什么](#what-lives-here)
- [Rebase 冲突处理](#rebase-conflict-handling)
- [生成物](#generated-artifacts)
- [绝不取上游的文件](#never-taken-from-upstream)
- [不可外置的补丁](#irreducible-patches)
- [Glue 文件](#glue-files)
- [新增一个包](#adding-a-package)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 |
|---|---|
| [`auto-continue/`](auto-continue/README.zh.md) | 注册 `thinkingCapAutoContinue` projection，并在仅含推理的回复触达输出上限时排队一个 `continue(auto)` turn |
| [`client-composer/`](client-composer/README.zh.md) | 让 Session composer 的文本在刷新后仍可恢复，并与 Host 文档保持一致 |
| [`models-rpc/`](models-rpc/README.zh.md) | 在既有 `models` namespace 上增加 `models/selectDefaultModel` 与 `models/refreshModelCatalog` |
| [`web-open/`](web-open/README.zh.md) | 增加 `dsh web` 的 serve flags 与 `open [dir]` 子命令 |

<a id="what-lives-here"></a>
## 本组容纳什么

- **实现代码归本组。** 能以独立 Cordis 插件运行的 fork 能力放在这里，而不是作为上游包内的改动。
- **上游文件只保留接线**：一行注册、一处钩子调用、一个导出符号。
- **上游包绝不 import 本组。** fork 包依赖上游包，反之不可；反向依赖会给上游每天都在改的文件新增依赖声明、项目引用与 import 行。
- **包名由目录名派生。** `packages/xhd2015-fork/<capacity>` 发布为 `@deepseek-ai/dsh-<capacity>`，因为 `gen-tsconfig-paths` 拒绝包名与目录名不一致，否则会迫使在生成区之外手写别名。
- **一个包只进一个 aggregate。** Host 包进 `tsconfig.host.json`，Client 包进 `tsconfig.client.json`，绝不同时。
- **Client 侧贡献自注册。** fork 的浏览器功能是一个函数插件（`name` / `inject` / `apply`，无 default export），通过 `ctx.slots.inject` 接入既有 slot；上游客户端包绝不能 import fork 包，因为那条反向依赖会让上游频繁改写的文件新增依赖、项目引用与 import 行。只有向上依赖——fork 代码 import 上游契约——才是正确方向。
- **一处已记录的 import 例外。** `packages/api/remotes/src/client/index.ts` import 本组的生成 `remote` 产物，因为该 barrel 是每个 Remote 贡献都要经由的装配点。该产物只携带类型 schema 而非行为，且该 barrel 的上游改动为零；曾改为自挂载 client face，但它会把 fork 端点从上游各包的生成端点联合中移除并破坏它们的分类表，因此被否决。
- **单一挂载点。** fork 插件行只进一个组装文件，绝不散落到多个 `cordis.yml` 或若干 preset。在本组拥有自己的 bundle 包之前，这个文件是 Web bundle 的 host patch；等第二个包需要挂载时再由 fork bundle 接管。

<a id="rebase-conflict-handling"></a>
## Rebase 冲突处理

1. **生成物永不人工合并。** 冲突时取上游版本，完成 rebase 后运行 `pnpm exec tsx scripts/fork-post-rebase.ts`。因为生成器读的是我们的源码，我们的能力会自动重新出现。引入该生成物的提交保留在历史中；重新生成另起一个提交。
2. **手写文件以上游语义优先。** 上游重写了同一行为时以上游为准；两侧各自新增了不同行为时两者都保留。
3. **不可外置的补丁留在上游文件。** 下表即白名单；不在表内的改动应已迁至本组。

这条规则来自度量而非偏好：生成物占本 fork diff hunk 的 27.7%，却占冲突权重的 65%，原因是上游持续重写它们。

<a id="generated-artifacts"></a>
## 生成物

下表每一行都靠重新生成，绝不合并。`scripts/fork-post-rebase.ts` 按依赖顺序运行它们。

| 生成物 | 命令 |
|---|---|
| `packages/extensions/cordis-host-runner/src/api-catalog.ts` | `pnpm run gen-cordis-api` |
| `packages/extensions/cordis-client-runner/src/client/api-catalog.ts` | `pnpm run gen-cordis-inspect-catalog` |
| `packages/extensions/cordis-client-runner/src/client/slot-catalog.ts` | `pnpm run gen-client-catalog` |
| `docs/cli-help.md`、`docs/cli-help.zh.md`、`docs/cli-help.i18n.yaml` | `pnpm run gen-cli-help` |
| `docs/config-catalog.md`、`docs/config-catalog.zh.md` | `pnpm run gen-config-catalog` |
| `docs/persistence-catalog.md`、`.zh.md`、`.i18n.yaml`、`docs/persistence-schema.json`、`packages/core/session/src/known-event-types.ts` | `pnpm run gen-persistence-catalog` |
| `docs/tool-catalog.md` | `pnpm run gen-tool-catalog` |
| `packages/preset/agent-preset/skills/dsh-doc/references/packages.md` | `pnpm run gen-plugin-packages` |
| `docs/subsystems/*.md` 内的 `cordis-surface` 区域 | `pnpm run gen-cordis-catalog` |
| `tsconfig.base.json` 的包别名生成区 | `pnpm run gen-tsconfig-paths` |

`docs/subsystems/*.md` 混合了手写正文与 `BEGIN GENERATED cordis-surface` 区域：只重新生成该区域，绝不整份 checkout。

<a id="never-taken-from-upstream"></a>
## 绝不取上游的文件

- `docs/persistence-changes/*.schema.json` —— 本 fork 的持久化类型变更确认。
- `scripts/gen-*.ts` —— 上游不携带的生成器补丁。
- `docs/subsystems/*.md`、包 README、locale 词典中的手写正文。
- `snapshots/*` —— 重录需要 API key；被 checkout 的夹具会丢失 fork 的期望输出。
- `.specs/` 下的规格与 `.agents/` 下的 Agent Notes。

<a id="irreducible-patches"></a>
## 不可外置的补丁

这些改动留在上游文件中。每一行都因为该能力无法从外部观察或覆写这段行为。

| 领域 | 上游文件 | 为何不能搬 |
|---|---|---|
| Session RPC 端点 | `api/session-controller/src/{index,commands,types,agent}.ts` | 端点实现与线类型紧挨着它读取的投影与回执状态 |
| Agent 契约 | `core/agent/src/runtime-types.ts`、`core/agent-loop/src/agent.ts` | `pause`、`resumePaused`、`injectBatch`、`editBatch` 是循环自身接口的成员 |
| Compaction 行为 | `compaction/compaction-basic/src/index.ts` | 改动位于引擎的 `private` 方法内，子类与委托都无法覆写 |
| 传输层 | `api/gateway/src/**`、`host/webserver/src/**` | unary-over-HTTP 路由、共享 mux、WebSocket 保活都是载体内部的决策 |
| LLM provider | `llm/llm-pi-ai/src/{index,adapter}.ts`、`llm/llm/src/index.ts` | 逐模型拒绝与动态列表属于适配器行为 |
| Chat 渲染 | `client/ui-chat/src/client/**` | Reasoning 与 assistant 的 Definition 无法被替换：重复 `kind` 会抛错，reasoning slot 只包住展开后的正文 |

<a id="glue-files"></a>
## Glue 文件

新增包时预期要改这些文件。它们都很小，且上游很少改动，因此这些编辑能跨 rebase 存活。

| 文件 | 改动 | 上游每 60 个提交的改动次数 |
|---|---|---|
| `tsconfig.host.json` | 一条 `references` | 0 |
| `tsconfig.client.json` | 一条 `references` | 0 |
| `packages/api/remotes/src/client/index.ts` | import 并再导出该包的 `remote` 产物 | 0 |
| `packages/api/remotes/package.json` | 一条对该包的依赖 | 1 |
| `packages/bundle/web-app/cordis.patch.yml` | 一行插件行，即 fork 的单一挂载点 | 0 |
| `packages/bundle/web-app/package.json` | 一条对该包的依赖 | 1 |
| `scripts/verify-package-readme-model-experience.ts` | 当该包没有模型可见面时，加一条 `SENTENCE_MODEL_EXPERIENCE` 条目 | 0 |
| `packages/README.md` | 分组表增加一行 | 0 |

<a id="adding-a-package"></a>
## 新增一个包

1. 创建 `packages/xhd2015-fork/<capacity>/`，包含 `package.json`（`private: true`）、`tsconfig.json`、`src/` 与 README 三件套。
2. 加入对应 aggregate 的 reference，然后运行 `pnpm install` 与 `pnpm run gen-tsconfig-paths`。
3. 当该包导出 Remote 端点时，声明 `"./typert"` 与 `"./remote"` 两个 export 及其 `files` 条目，然后运行 `pnpm exec tsx scripts/generate-typert.ts`。
   - 暴露端点的 Service 必须增强 `declare module '@deepseek-ai/cordis'` 的 `interface Context { <key>: <Class> }`。Typert 只通过该增强发现 service；缺了它包仍能构建与运行，但 `api-catalog.ts` 会静默丢掉它导出的每个端点。
   - 在 `SERVICE_PAGE`（`scripts/gen-cordis-catalog.ts`）登记该 service key；catalog 会拒绝没有子系统页的 service。
   - 在 `scripts/gen-doc-graphs.ts` 分类该 service 角色；能力缝图会拒绝未分类的 key。
4. 在 fork bundle overlay 中挂载它。`verify-product-use` 会拒绝没有产品运行期使用的包。
5. 满足文档门禁：group README 链接一个 subsystem 页；包 README 让 `## Model Experience` 与 `## Known Limitations and Deferred Work` 成为最后两个 H2，`### Dev Note` 放在其后；一句式的 Model Experience 需要对应的 `SENTENCE_MODEL_EXPERIENCE` 条目；中文版链接 `*.zh.md` 目标并记录 pairing。
6. 运行 `pnpm run build` 与 `pnpm run doc-sync`。

<a id="related-documentation"></a>
## 相关文档

- [Session 子系统](../../docs/subsystems/session.zh.md) —— 大多数不可外置补丁触及的界面。
- [包分组](../README.zh.md) —— 本组所属的分组地图。
- [新增一个包](../../docs/cookbook/adding-a-package.zh.md) —— 上游的包契约。
- [架构](../../docs/architecture.zh.md) —— 新行为应挂在哪里而不是改循环。

<a id="dev-note"></a>
## 开发备注

本组位于 `packages/` 之下而非顶层目录，因为 `packages/*/*` 已经是 workspace、门禁与别名的 glob：新增分组除生成区外无需任何根配置；顶层目录则会永久修改 `pnpm-workspace.yaml`、`tsconfig.base.json` 与若干门禁。

上面的规则来自针对 rebase 后代码树所做的 spike，而非偏好：

- 对 13 个生成物取上游后重新生成，逐一逐字节复现。
- 在既有 `models` 命名空间上挂第二个 Service 可在类型层合并：两个包发出同一个 `TypertRemoteNamespace` 接口，Gateway 按 Service 解析各自不同的端点。
- reasoning 行无法搬迁：注册相同 Definition `kind` 会抛错；不同 `kind` 匹配同一事件时，要么多出一个节点，要么在 target 上冲突。
- Compaction 引擎的 fork 改动位于 `private` 方法内，替换 provider 需复制 2077 行并失去对上游演进的跟踪。
