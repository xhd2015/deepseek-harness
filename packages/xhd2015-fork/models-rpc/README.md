---
description: "Fork-only Remote endpoints that share the upstream models namespace: choose a deployment default model and re-read every provider listing."
kind: "package-reference"
---

# @deepseek-ai/dsh-models-rpc

English | [中文](README.zh.md)

## Summary

This package adds two endpoints to the `models` namespace that the upstream settings controller already owns: `models/selectDefaultModel` saves the deployment default model, and `models/refreshModelCatalog` re-reads every provider listing before describing the catalog. Both live here so the upstream controller keeps only its own endpoints. Wire names, results, and access classification are identical to the endpoints the fork previously declared inside that controller.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package in a Host composition, by the fork bundle overlay. It registers one Service under the `forkModelController` key and contributes `models/selectDefaultModel` and `models/refreshModelCatalog`; nothing else changes for a caller already using the `models` namespace.

<a id="understand-the-implementation"></a>
## Understand the implementation

`ForkModelController` extends `TypertRemoteService` with `namespace: 'models'`. The Gateway resolves an invocation by namespace and method across every active Service, so a second Service on an existing namespace is legal; only two Services exporting the same endpoint would be rejected as ambiguous. `refreshModelCatalog` refreshes the LLM listings and then delegates to the upstream controller's own catalog method, so the fork does not copy the catalog projection.

<a id="further-exploration"></a>
## Further Exploration

- [Fork group](../README.md) — the boundary this package belongs to.
- [Settings controller](../../api/settings-controller/README.md) — the upstream owner of the `models` namespace.
- [Gateway](../../api/gateway/README.md) — namespace and endpoint resolution.

<a id="model-experience"></a>
## Model Experience

None, as the endpoints persist a deployment default and re-read provider listings without adding a prompt section, tool, or Session event.

#### KV Cache effect

No effect on the request prefix: the endpoints change which models a later request may select, never the prefix sent with it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **One namespace, two owners** — an endpoint of this package and one of the upstream controller cannot share a method name; a duplicate endpoint makes the Gateway refuse the call as ambiguous rather than picking a winner.
- **Refresh forces a provider round-trip** — every invocation re-reads each provider listing, so it is an explicit user action and stays owner-only in share classification.
- **Default without a Session** — saving the default validates it against the live registry first; a provider that is temporarily unreachable refuses the write rather than storing an unusable selection.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Both endpoints originally extended the upstream `ModelController`. They moved here because that file is part of the rebase surface: the two methods were two conflict hunks per upstream change, while a separate Service costs one composition row. The one behavior that stayed behind is the per-model `unavailable` short-circuit inside the catalog projection, which cannot be observed from outside that projection.
</details>
