---
description: "fork 独有的 dsh web 扩展：额外的 serve 参数、指向运行中 GUI 的 open 子命令、平台浏览器启动器，以及第二个进程读取的监听记录。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-open

[English](README.md) | 中文

## 概述

本包拥有 fork 对 `dsh web` 的新增能力：追加 fork 的 serve 参数、新增 `open [dir]` 子命令、启动平台浏览器，并写入让第二个进程能到达运行中 GUI 的监听记录。上游启动模块以注入方式读取本包提供的单个 `webOpen` 服务，因此没有任何上游包 import 本包。参数名、错误文案与发布的值都与 fork 此前在 Web bundle 内声明时一致。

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

在 Web 组合中把它挂在 `web-startup` 行之前，因为该行在解析命令行时会注入 `webOpen`。缺少本插件的 profile 无法提供服务：启动模块把该扩展视为必需项，因此忘记挂载的组合会在挂载时报错，而不是静默丢掉这些参数。

<a id="understand-the-implementation"></a>
## 理解实现

插件提供一个服务，包含三组操作。命令组追加参数与 `open` 子命令，并读取和校验每种模式发布的值。记录组在 Harness home 下写入与清除 `web-listen.json`，把监听器自身的 origin 与进程 token 配对（浏览器认证开启时）。交接组通过 `open` 启动指定浏览器，运行在环境被清洗过的子进程中，使 Harness 凭据不会传给启动器。

`open` 模式以客户端身份运行：读取监听记录，通过运行中 GUI 的 RPC 创建工作区与 Session，把初始提示作为已提交消息或可编辑草稿应用，再按需要打开会话 URL。

<a id="further-exploration"></a>
## 进一步探索

- [Fork 分组](../README.zh.md) —— 本包所属的边界。
- [Web 应用 bundle](../../bundle/web-app/README.zh.md) —— 挂载本包的那个组合。

<a id="model-experience"></a>
## 模型体验

无：本包塑造命令行与浏览器交接，不贡献提示词段落、工具或 Session 事件。

#### KV 缓存影响

无；`open` 调用应用的初始提示是普通用户输入，对前缀的影响与任何其他提示相同。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **`--trusted-host-for-settings` 需要 `--trusted-host`** —— 设置授权比浏览器信任围栏更窄，被围栏拒绝的 authority 不能使用它。
- **`open` 只面向运行中的单个 GUI** —— 它读取最后一个绑定监听器的进程所写的记录；共享同一 Harness home 的两个服务器会互相覆盖记录。
- **监听记录携带 token** —— 它位于 Harness home 下，与该 profile 受同等保护；`--no-auth` 进程只记录 origin。
- **启动器错误不回显** —— 启动失败信息可能内嵌已认证的 URL，因此只有通用警告会写到 stderr。
- **`--no-submit` 需要提示** —— 没有 `--prompt`/`--prompt-file` 的草稿模式属于用法错误，而不是产生空草稿。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作背景 —— 点击展开</summary>

这些模块最初位于 `@deepseek-ai/dsh-web-app` 内：命令行参数在 `startup.ts`，启动器与监听记录在 `index.ts`，`open` 模式则是一个独立的行。它们迁到这里，是因为那个 bundle 属于上游文件集，而 fork 的额外表面是其中最大的一块编辑。

需要保持的形态正是这次搬迁确立的：上游启动模块在 inject 列表中声明 `webOpen` 并读取 `ctx.webOpen`，于是依赖只通过服务注册表跨入 fork 分组，而永不表现为 import。
</details>
