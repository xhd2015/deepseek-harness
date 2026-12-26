---
description: "Fork-only composer draft handling: browser-local recovery, durable Host synchronization, and the ?appendDraft= deep-link parameter."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-composer

English | [中文](README.zh.md)

## Summary

This package keeps a Session composer's text recoverable across reloads and consistent with Host storage. It owns the mirror between the browser-local draft and the Host document, the serialized writes that coalesce edits while one is in flight, and the `?appendDraft=` parameter that appends text to a linked Session once its Host draft has loaded. The conversation client calls it through the cordis service it declares, so no upstream file carries the logic.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

### Dev Note

-----

<a id="use-this-package"></a>
## Use this package

The conversation client imports it as a declared client external and constructs one `DraftMirror` per input hub. A Session binds its composer with `bind`, receives `loaded` to sequence work after the initial Host read, and releases with `release` when the composer scope is torn down.

<a id="understand-the-implementation"></a>

`DraftPersistence` observes one composer, loads the Host draft once, and serializes writes: an edit made while a write is in flight becomes the next write rather than a concurrent one. `DraftMirror` keeps one persistence per Session, so a remount reuses the running synchronization instead of starting a competing one. `bindAppendDraftQuery` captures the URL parameter before the composer exists and applies it after the initial load, so the Host's own draft cannot overwrite it.

<a id="further-exploration"></a>
## Further Exploration

- [Fork group](../README.md) — the boundary this package belongs to.
- [Conversation client](../../client/ui-conversation/README.md) — the composer this package mirrors.
- [Client store](../../client/store/README.md) — the observable the mirror subscribes to.

<a id="model-experience"></a>
## Model Experience

None, as the package mirrors composer text the person is editing and adds nothing to a model request.

#### KV Cache effect

None; draft text reaches the model only when it is submitted as an ordinary user message.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Editor changes win over a pending load** — text typed before the Host read settles is kept and written back, so a reload never replaces what the person is currently typing.
- **One mirror per Session** — a second bind joins the running synchronization; only the scope teardown releases it.
- **`?appendDraft=` waits for the Host read** — applying it earlier would be overwritten by the adopted Host draft.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This logic first lived inside `@deepseek-ai/dsh-client-ui-conversation`: `DraftPersistence` and the query helper as its own modules, and the per-Session mirror as two methods on `InputHub`. It moved here because those methods were among the most-edited lines of a client package upstream rewrites often. The hub now keeps one teardown hook, because scope disposal must still await the drained writes before the composer's command adjudication is cancelled.
</details>
