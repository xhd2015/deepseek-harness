---
description: "Fork-only dsh web extensions: the extra serve flags, the open subcommand that targets a running GUI, the platform browser opener, and the listen record a second process reads."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-open

English | [中文](README.zh.md)

## Summary

This package owns the fork's additions to `dsh web`. It appends the fork's serve flags, adds the `open [dir]` subcommand, launches the platform browser, and writes the listen record that lets a second process reach a running GUI. The upstream startup module injects one `webOpen` service from it, so no upstream package imports this one. Wire flags, error text, and the published values match what the fork previously declared inside the Web bundle.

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

Mount it in a Web composition before the `web-startup` row, because that row injects `webOpen` while it parses the command line. A profile without this plugin does not serve: the startup module treats the extension as a requirement, so a composition that forgets it fails at mount instead of silently losing the flags.

<a id="understand-the-implementation"></a>
## Understand the implementation

The plugin provides one service with three groups of operations. The command group appends flags and the `open` subcommand, then reads and validates the values each mode publishes. The record group writes and clears `web-listen.json` under the Harness home, pairing the listener's own origin with the process token when browser authentication is on. The handoff group launches the named browser through `open`, in a child process with a scrubbed environment so Harness credentials never reach the launcher.

`open` mode runs as a client: it reads the listen record, creates a Workspace and Session over the running GUI's RPC, applies the initial prompt as a submitted message or an editable draft, then opens the session URL when asked.

<a id="further-exploration"></a>
## Further Exploration

- [Fork group](../README.md) — the boundary this package belongs to.
- [Web app bundle](../../bundle/web-app/README.md) — the composition that mounts it.

<a id="model-experience"></a>
## Model Experience

None, as the package shapes a command line and a browser handoff and contributes no prompt section, tool, or Session event.

#### KV Cache effect

None; the initial prompt an `open` invocation applies is ordinary user input, so it affects the prefix exactly as any other prompt does.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **`--trusted-host-for-settings` needs `--trusted-host`** — the settings grant is narrower than the browser-trust fence, so an authority the fence rejects cannot use it.
- **`open` targets one running GUI** — it reads the record of the last process that bound a listener; two servers sharing a Harness home overwrite each other's record.
- **The listen record carries the token** — it lives under the Harness home with the same protection as the profile, and a `--no-auth` process records only its origin.
- **Opener errors are not echoed** — a launch failure may embed the authenticated URL, so only a generic warning reaches stderr.
- **`--no-submit` needs a prompt** — draft mode without `--prompt`/`--prompt-file` is a usage error rather than an empty draft.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

These modules first lived inside `@deepseek-ai/dsh-web-app`: the CLI flags in `startup.ts`, the opener and listen record in `index.ts`, and `open` mode as a separate row. They moved here because that bundle is an upstream file set, and the fork's extra surface was the largest single block of edits in it.

The shape to keep is the one this move established: the upstream startup module declares `webOpen` in its inject list and reads `ctx.webOpen`, so the dependency crosses into the fork group only at the service registry, never as an import.
</details>
