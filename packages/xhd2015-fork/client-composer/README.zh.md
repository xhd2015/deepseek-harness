---
description: "fork 独有的编辑器草稿处理：浏览器本地恢复、与 Host 的持久同步，以及 ?appendDraft= 深链参数。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-composer

[English](README.md) | 中文

## 概述

本包让 Session 编辑器的文本在刷新后仍可恢复，并与 Host 存储保持一致。它拥有浏览器本地草稿与 Host 文档之间的镜像、在一次写入进行中合并后续编辑的串行写入，以及在 Host 草稿载入后把文本追加到被链接 Session 的 `?appendDraft=` 参数。会话客户端通过它声明的 cordis 服务调用它，因此上游文件不携带这些逻辑。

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

会话客户端把它作为已声明的 client external 导入，并为每个输入 hub 构造一个 `DraftMirror`。Session 通过 `bind` 绑定其编辑器，通过 `loaded` 在初次 Host 读取之后编排工作，并在编辑器作用域拆除时用 `release` 释放。

<a id="understand-the-implementation"></a>

`DraftPersistence` 观察单个编辑器，载入一次 Host 草稿，并串行化写入：在一次写入进行中产生的编辑会成为下一次写入，而不是并发写入。`DraftMirror` 为每个 Session 保留一份持久化，因此重新挂载会复用正在运行的同步而不是启动一个竞争的同步。`bindAppendDraftQuery` 在编辑器存在之前捕获 URL 参数，并在初次载入之后应用它，使 Host 自身的草稿无法覆盖它。

<a id="further-exploration"></a>
## 进一步探索

- [Fork 分组](../README.zh.md) —— 本包所属的边界。
- [会话客户端](../../client/ui-conversation/README.zh.md) —— 本包所镜像的编辑器。
- [Client store](../../client/store/README.zh.md) —— 镜像订阅的可观察对象。

<a id="model-experience"></a>
## 模型体验

无：本包镜像的是人正在编辑的编辑器文本，不向模型请求添加任何内容。

#### KV 缓存影响

无；草稿文本只有在作为普通用户消息提交时才到达模型。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **编辑器改动优先于未完成的载入** —— 在 Host 读取结算之前输入的文本会被保留并写回，因此刷新不会替换人正在输入的内容。
- **每个 Session 一份镜像** —— 第二次绑定会加入正在运行的同步；只有作用域拆除才会释放它。
- **`?appendDraft=` 等待 Host 读取** —— 更早应用它会被采纳的 Host 草稿覆盖。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作背景 —— 点击展开</summary>

这些逻辑最初位于 `@deepseek-ai/dsh-client-ui-conversation`：`DraftPersistence` 与查询辅助函数是它自己的模块，而按 Session 的镜像则是 `InputHub` 上的两个方法。它们迁到这里，是因为那些方法属于上游频繁重写的客户端包中被改动最多的行。hub 现在只保留一个拆除钩子，因为作用域拆除仍需等待写入排空完成后才取消编辑器的命令裁决。
</details>
