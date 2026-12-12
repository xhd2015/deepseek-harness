---
description: "Fork-only thinking-cap auto-continue: after a reasoning-only output-cap stop, queue one more turn so the model continues instead of returning an empty reply."
kind: "package-reference"
---

# @deepseek-ai/dsh-auto-continue

English | [中文](README.zh.md)

## Summary

When a turn ends at the output cap with reasoning but no visible text, this plugin queues one `continue(auto)` turn so the model finishes its answer. It owns both halves of that behavior: the per-Session `thinkingCapAutoContinue` projection the Session menu reads, and the `agent/turn-stopping` listener that decides when a followup is due. Two consecutive followups are allowed; the third interrupt returns. The plugin lives here so no loop package imports it.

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

Mount it beside the Agent loop; it is in the base and `sdk-minimal` compositions. It injects `sessionProjections` and `agents`, registers the policy projection, and listens for each Agent's stopping event. A session turns the behavior on by appending `session/thinking-cap-auto-continue` with `{ enabled: true }`.

<a id="understand-the-implementation"></a>
## Understand the implementation

The projection folds three facts from the log: whether the policy is enabled, whether the newest assistant message is a reasoning-only stop, and how many consecutive auto-continues followed `max-tokens` ends. At `agent/turn-stopping` the listener reads that fold and queues a user message sourced `thinking-cap-auto-continue`. Because the durable log carries the policy event and the generated message, a replayed session reaches the same decision without this plugin.

<a id="further-exploration"></a>
## Further Exploration

- [Fork group](../README.md) — the boundary this package belongs to.
- [Agent loop](../../core/agent-loop/README.md) — the loop that dispatches the stopping event.
- [Session projections](../../session/session-projection/README.md) — the registry this projection joins.

<a id="model-experience"></a>
## Model Experience

None, as the plugin adds no prompt section and no tool: it only queues a user message whose text the model already sees as ordinary input when the policy is on.

#### KV Cache effect

The followup appends one user message after the interrupted turn, so it changes the request prefix only from that turn onward; a session that never reaches an output-cap stop is unaffected.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Two followups only** — after two consecutive auto-continues the interrupt returns, so a model that never produces visible text cannot loop forever.
- **Reasoning must be present** — a `max-tokens` stop that produced only tool calls or nothing at all is not auto-continued; only reasoning without visible output qualifies.
- **Inbox work wins** — a queued next-turn or next-step message suppresses the followup, because the operator already supplied the next input.
- **The policy is per Session** — enabling it is a logged `session/thinking-cap-auto-continue` event, not a deployment setting, so two Sessions in one process can differ.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This code first lived in `@deepseek-ai/dsh-agent-loop` and was wired from `AgentLoop`'s `Service.init`. It moved here when the fork's boundary work needed the loop package to stop importing fork code: the listener only needs the documented `agent/turn-stopping` event, so the wiring is one composition row instead of two edits to a file upstream changes frequently.

The projection key, `stateVersion`, and wire view are unchanged, so existing Sessions and the Session menu read the same values they did before the move.
</details>
