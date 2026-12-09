---
description: "The fork-only capability group: where this fork's own code lives, which files a rebase regenerates instead of merging, and which patches must stay inside upstream files."
kind: "package-group"
---

# xhd2015-fork/ — fork-only capabilities

English | [中文](README.zh.md)

## Summary

This group holds the capabilities this fork adds on top of upstream. Implementation code lives here; upstream files keep only the wiring that reaches it. Use this page before rebasing or moving a fork feature: it names the files a rebase regenerates rather than merges, the files that must never be checked out from upstream, and the patches that cannot leave upstream files.

## Table of Contents

- [Packages](#packages)
- [What lives here](#what-lives-here)
- [Rebase conflict handling](#rebase-conflict-handling)
- [Generated artifacts](#generated-artifacts)
- [Never taken from upstream](#never-taken-from-upstream)
- [Irreducible patches](#irreducible-patches)
- [Glue files](#glue-files)
- [Adding a package](#adding-a-package)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role |
|---|---|
| [`auto-continue/`](auto-continue/README.md) | Registers the `thinkingCapAutoContinue` projection and queues a `continue(auto)` turn when a reasoning-only answer hits the output cap |
| [`client-composer/`](client-composer/README.md) | Keeps a Session composer's text recoverable across reloads and consistent with the Host document |
| [`models-rpc/`](models-rpc/README.md) | Adds `models/selectDefaultModel` and `models/refreshModelCatalog` to the existing `models` namespace |
| [`web-open/`](web-open/README.md) | Adds `dsh web` serve flags and the `open [dir]` subcommand |

<a id="what-lives-here"></a>
## What lives here

- **This group owns implementation code.** A fork capability that can run as its own Cordis plugin belongs here, not as an edit inside an upstream package.
- **Upstream files keep wiring only**: one registration line, one hook call, one exported symbol.
- **Upstream packages never import this group.** A fork package depends on upstream packages, never the reverse; a reverse edge would add a dependency, a project reference, and an import line to a file upstream edits daily.
- **Package names derive from directory names.** `packages/xhd2015-fork/<capacity>` publishes `@deepseek-ai/dsh-<capacity>`, because `gen-tsconfig-paths` refuses a package named after something other than its directory and would force a hand-written alias outside the generated region.
- **One aggregate per package.** A Host package joins `tsconfig.host.json`; a Client package joins `tsconfig.client.json`; never both.
- **A Client contribution registers itself.** A fork browser feature is a function plugin (`name` / `inject` / `apply`, no default export) that joins an existing slot through `ctx.slots.inject`; the upstream client package must never import the fork package, because that reverse edge costs a dependency, a project reference, and an import line in a file upstream rewrites. Only an upward dependency — fork code importing upstream contracts — is correct.
- **One documented exception to the import rule.** `packages/api/remotes/src/client/index.ts` imports this group's generated `remote` artifact, because that barrel is the assembly every Remote contribution mounts through. The artifact carries type schemas only, never behavior, and the barrel's upstream churn is zero; a self-mounting client face was tried instead and rejected, because it removed the fork endpoints from every upstream package's generated endpoint union and broke their classification tables.
- **One mount point.** Fork plugin rows go into one composition file, never into scattered `cordis.yml` files or several presets. Until this group has its own bundle package, that file is the Web bundle's host patch; the fork bundle takes over once a second package needs mounting.

<a id="rebase-conflict-handling"></a>
## Rebase conflict handling

1. **Generated products are never hand-merged.** On conflict, take the upstream version, finish the rebase, then run `pnpm exec tsx scripts/fork-post-rebase.ts`. Our capabilities reappear because the generators read our source. The commit that introduced the product stays in history; regeneration adds its own commit.
2. **Hand-written files follow upstream semantics.** Where upstream rewrote the same behavior, upstream wins. Where both sides added distinct behavior, keep both.
3. **Irreducible patches stay in upstream files.** The table below is the allowlist; anything not listed should have moved to this group.

The rule exists because of measurement, not preference: generated products carried 27.7% of this fork's diff hunks but 65% of its collision weight, since upstream rewrites them constantly.

<a id="generated-artifacts"></a>
## Generated artifacts

Each row is regenerated, never merged. `scripts/fork-post-rebase.ts` runs them in dependency order.

| Product | Command |
|---|---|
| `packages/extensions/cordis-host-runner/src/api-catalog.ts` | `pnpm run gen-cordis-api` |
| `packages/extensions/cordis-client-runner/src/client/api-catalog.ts` | `pnpm run gen-cordis-inspect-catalog` |
| `packages/extensions/cordis-client-runner/src/client/slot-catalog.ts` | `pnpm run gen-client-catalog` |
| `docs/cli-help.md`, `docs/cli-help.zh.md`, `docs/cli-help.i18n.yaml` | `pnpm run gen-cli-help` |
| `docs/config-catalog.md`, `docs/config-catalog.zh.md` | `pnpm run gen-config-catalog` |
| `docs/persistence-catalog.md`, `.zh.md`, `.i18n.yaml`, `docs/persistence-schema.json`, `packages/core/session/src/known-event-types.ts` | `pnpm run gen-persistence-catalog` |
| `docs/tool-catalog.md` | `pnpm run gen-tool-catalog` |
| `packages/preset/agent-preset/skills/dsh-doc/references/packages.md` | `pnpm run gen-plugin-packages` |
| the `cordis-surface` region inside `docs/subsystems/*.md` | `pnpm run gen-cordis-catalog` |
| `tsconfig.base.json` package-alias region | `pnpm run gen-tsconfig-paths` |

`docs/subsystems/*.md` mixes hand-written prose with a `BEGIN GENERATED cordis-surface` region: regenerate the region, never check out the file.

<a id="never-taken-from-upstream"></a>
## Never taken from upstream

- `docs/persistence-changes/*.schema.json` — this fork's persistence-type acknowledgements.
- `scripts/gen-*.ts` — generator patches that upstream does not carry.
- Hand-written prose in `docs/subsystems/*.md`, package READMEs, and locale dictionaries.
- `snapshots/*` — re-recording needs an API key; a checked-out fixture loses the fork's expected output.
- Specs under `.specs/` and Agent Notes under `.agents/`.

<a id="irreducible-patches"></a>
## Irreducible patches

These edits stay inside upstream files. Each one is here because the capability cannot observe or override the behavior from outside.

| Area | Upstream files | Why it cannot move |
|---|---|---|
| Session RPC endpoints | `api/session-controller/src/{index,commands,types,agent}.ts` | Endpoint bodies and wire types sit next to the projection and receipt state they read |
| Agent contract | `core/agent/src/runtime-types.ts`, `core/agent-loop/src/agent.ts` | `pause`, `resumePaused`, `injectBatch`, and `editBatch` are members of the loop's own interface |
| Compaction behavior | `compaction/compaction-basic/src/index.ts` | Changes sit in `private` engine methods, which no subclass or delegate can override |
| Transport | `api/gateway/src/**`, `host/webserver/src/**` | Unary-over-HTTP routing, shared mux, and WebSocket keepalive are decisions inside the carrier |
| LLM provider | `llm/llm-pi-ai/src/{index,adapter}.ts`, `llm/llm/src/index.ts` | Per-model refusal and dynamic listing are adapter behavior |
| Chat rendering | `client/ui-chat/src/client/**` | Reasoning and assistant Definitions cannot be replaced: a duplicate `kind` throws, and the reasoning slot wraps only the expanded body |

<a id="glue-files"></a>
## Glue files

Editing these is expected when a package is added. Each is small and upstream touches it rarely, so the edit survives rebases.

| File | Edit | Upstream commits per 60 |
|---|---|---|
| `tsconfig.host.json` | one `references` entry | 0 |
| `tsconfig.client.json` | one `references` entry | 0 |
| `packages/api/remotes/src/client/index.ts` | import and re-export the package's `remote` artifact | 0 |
| `packages/api/remotes/package.json` | one dependency on the package | 1 |
| `packages/bundle/web-app/cordis.patch.yml` | one plugin row, the fork's single mount point | 0 |
| `packages/bundle/web-app/package.json` | one dependency on the package | 1 |
| `scripts/verify-package-readme-model-experience.ts` | one `SENTENCE_MODEL_EXPERIENCE` entry when the package has no model surface | 0 |
| `packages/README.md` | one row in the group table | 0 |

<a id="adding-a-package"></a>
## Adding a package

1. Create `packages/xhd2015-fork/<capacity>/` with `package.json` (`private: true`), `tsconfig.json`, `src/`, and the README trio.
2. Add the aggregate reference, then run `pnpm install` and `pnpm run gen-tsconfig-paths`.
3. Declare `"./typert"` and `"./remote"` exports plus their `files` entries when the package exports Remote endpoints, then run `pnpm exec tsx scripts/generate-typert.ts`.
   - A Service that exposes endpoints must augment `declare module '@deepseek-ai/cordis'` with `interface Context { <key>: <Class> }`. Typert finds services only through that augmentation; without it the package builds and serves, but `api-catalog.ts` silently drops every endpoint it exports.
   - Register the service key in `SERVICE_PAGE` (`scripts/gen-cordis-catalog.ts`); the catalog refuses a service with no subsystems page.
   - Classify the service role in `scripts/gen-doc-graphs.ts`; the capability-seam graph refuses an unclassified key.
4. Mount it in the fork bundle overlay. `verify-product-use` rejects a package with no product runtime use.
5. Satisfy the documentation gates: the group README links a subsystem page; the package README keeps `## Model Experience` and `## Known Limitations and Deferred Work` as its final two H2 sections with `### Dev Note` after them; a short Model Experience sentence needs its `SENTENCE_MODEL_EXPERIENCE` entry; the Chinese pair links `*.zh.md` targets and records its pairing.
6. Run `pnpm run build` and `pnpm run doc-sync`.

<a id="related-documentation"></a>
## Related documentation

- [Session subsystem](../../docs/subsystems/session.md) — the surface most irreducible patches touch.
- [Package groups](../README.md) — the group map this one belongs to.
- [Adding a package](../../docs/cookbook/adding-a-package.md) — the upstream package contract.
- [Architecture](../../docs/architecture.md) — where new behavior attaches instead of the loop.

<a id="dev-note"></a>
## Dev Note

The group lives under `packages/` rather than a top-level directory because `packages/*/*` is already a workspace, gate, and alias glob: a new group needs no root configuration beyond the generated alias region. A top-level directory would add permanent edits to `pnpm-workspace.yaml`, `tsconfig.base.json`, and several gates.

The rules above came from spikes run against the rebased tree, not from preference:

- Taking upstream for 13 generated products and regenerating reproduced every one byte for byte.
- A second Service on the existing `models` namespace merges at the type level: both packages emit the same `TypertRemoteNamespace` interface, and the Gateway resolves distinct endpoints per Service.
- The reasoning row cannot move: registering the same Definition `kind` throws, and a different `kind` matching the same event either adds a node or collides on its target.
- The compaction engine's fork changes sit in `private` methods, so a replacement provider would copy 2077 lines and stop tracking upstream.
