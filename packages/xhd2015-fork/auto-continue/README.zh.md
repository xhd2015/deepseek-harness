---
description: "fork 独有的 thinking-cap 自动续跑：当回合因输出上限停在只有推理内容时，排队让模型继续，而不是返回空回复。"
kind: "package-reference"
---

# @deepseek-ai/dsh-auto-continue

[English](README.md) | 中文

## 概述

当一个回合在输出上限处结束、只有推理内容而没有可见文本时，本插件排队一个 `continue(auto)` 回合，让模型把答案写完。它拥有该行为的两个部分：Session 菜单读取的 `thinkingCapAutoContinue` 投影，以及决定何时该续跑的 `agent/turn-stopping` 监听器。允许连续两次续跑，第三次中断则返回。插件放在这里，使任何循环包都不必 import 它。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

### 开发备注

-----

<a id="use-this-package"></a>
## 使用本包

把它挂在 Agent 循环旁边；base 与 `sdk-minimal` 组合均已包含。它注入 `sessionProjections` 与 `agents`，注册策略投影，并监听每个 Agent 的停止事件。会话通过追加 `session/thinking-cap-auto-continue` 并带上 `{ enabled: true }` 来开启该行为。

<a id="understand-the-implementation"></a>
## 理解实现

投影从日志中折叠三个事实：策略是否开启、最新 assistant 消息是否只有推理内容的停止、以及有多少次连续续跑跟在 `max-tokens` 结束之后。在 `agent/turn-stopping` 时，监听器读取该折叠结果并排队一条 source 为 `thinking-cap-auto-continue` 的用户消息。由于持久日志同时记录策略事件与生成的消息，重放会话无需本插件也能得到相同判断。

<a id="further-exploration"></a>
## 进一步探索

- [Fork 分组](../README.zh.md) —— 本包所属的边界。
- [Agent 循环](../../core/agent-loop/README.zh.md) —— 派发停止事件的循环。
- [Session 投影](../../session/session-projection/README.zh.md) —— 本投影加入的注册表。

<a id="model-experience"></a>
## 模型体验

无：本插件不新增提示词段落，也不提供工具；它只排队一条用户消息，而该消息在策略开启时本来就会作为普通输入被模型看到。

#### KV 缓存影响

续跑在被中断的回合之后追加一条用户消息，因此只从该回合起改变请求前缀；从未触及输出上限的会话不受影响。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **只续跑两次** —— 连续两次自动续跑后即返回中断，使始终不产出可见文本的模型无法无限循环。
- **必须有推理内容** —— 只产生工具调用或什么都没产生的 `max-tokens` 停止不会续跑；只有「有推理、无可见输出」才算合格。
- **收件箱优先** —— 已排队的下一回合或下一步消息会抑制续跑，因为操作者已经给出了下一条输入。
- **策略按会话生效** —— 开启它是一条被记录的 `session/thinking-cap-auto-continue` 事件而非部署配置，因此同一进程内的两个会话可以不同。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作背景 —— 点击展开</summary>

这段代码最初位于 `@deepseek-ai/dsh-agent-loop`，由 `AgentLoop` 的 `Service.init` 接线。fork 的边界工作要求循环包不再 import fork 代码后，它迁到这里：监听器只需要文档化的 `agent/turn-stopping` 事件，因此接线变成一行组合配置，而不再是对上游频繁改动文件的两处编辑。

投影的 key、`stateVersion` 与线视图均未改变，因此既有会话与 Session 菜单读到的值与此前一致。
</details>
