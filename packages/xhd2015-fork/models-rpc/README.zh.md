---
description: "与上游 models 命名空间共享的 fork 独有 Remote 端点：选择部署默认模型，并重新读取全部 provider 列表。"
kind: "package-reference"
---

# @deepseek-ai/dsh-models-rpc

[English](README.md) | 中文

## 概述

本包向上游 settings 控制器已拥有的 `models` 命名空间新增两个端点：`models/selectDefaultModel` 保存部署默认模型，`models/refreshModelCatalog` 在描述目录前重新读取每个 provider 的列表。它们放在这里，使上游控制器只保留自己的端点。线名、返回值与访问分级都与 fork 此前在该控制器内声明时完全一致。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在 Host 组装中由 fork bundle overlay 挂载本包。它注册一个 `forkModelController` 键下的 Service，并贡献 `models/selectDefaultModel` 与 `models/refreshModelCatalog`；对已经在使用 `models` 命名空间的调用方没有任何其他变化。

<a id="understand-the-implementation"></a>
## 理解实现

`ForkModelController` 以 `namespace: 'models'` 继承 `TypertRemoteService`。Gateway 按命名空间与方法名在所有活动 Service 中解析调用，因此在既有命名空间上挂第二个 Service 是合法的；只有两个 Service 导出同名端点才会被判为 ambiguous。`refreshModelCatalog` 先刷新 LLM 列表，再委托上游控制器自身的目录方法，因此 fork 不复制目录投影。

<a id="further-exploration"></a>
## 进一步探索

- [Fork 分组](../README.zh.md) —— 本包所属的边界。
- [Settings 控制器](../../api/settings-controller/README.zh.md) —— `models` 命名空间的上游归属方。
- [Gateway](../../api/gateway/README.zh.md) —— 命名空间与端点解析。

<a id="model-experience"></a>
## 模型体验

无：这些端点保存部署默认模型并重新读取 provider 列表，不新增提示词段落、工具或 Session 事件。

#### KV 缓存影响

对请求前缀没有影响：端点改变的是后续请求可选用的模型，而非随请求发送的前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **一个命名空间，两个归属方** —— 本包的端点与上游控制器的端点不能同名；重复端点会让 Gateway 以 ambiguous 拒绝调用，而不是挑一个胜出。
- **刷新会强制一次 provider 往返** —— 每次调用都重新读取每个 provider 的列表，因此它是显式的用户操作，在共享分级中保持 owner-only。
- **无 Session 的默认模型** —— 保存默认值前会先对实时注册表校验；暂时不可达的 provider 会拒绝写入，而不是存下一个不可用的选择。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作背景 —— 点击展开</summary>

两个端点原本扩展上游 `ModelController`。它们迁到这里，是因为那个文件属于 rebase 面：两个方法在每次上游改动中都是两个冲突 hunk，而独立 Service 只花一条组装行。留在线上的唯一行为是目录投影内针对单个模型 `unavailable` 的短路，它无法从该投影之外观察到。
</details>
