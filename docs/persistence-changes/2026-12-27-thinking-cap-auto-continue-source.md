---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-27-thinking-cap-auto-continue-source

English | [中文](2026-12-27-thinking-cap-auto-continue-source.zh.md)

## Summary

Restores the fork's `thinking-cap-auto-continue` message source to the persistence history: the `source` union on `user/message`, `developer/message`, `agent/inbox/spliced` inserted messages, and `session/title-llm-request` messages gains the `{ kind: "thinking-cap-auto-continue" }` variant after the rebased upstream history superseded the earlier acknowledgement.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-27-thinking-cap-auto-continue-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "5ff4819cd01c7a11079489e9ff6e9b484255e49414bb1e5c326270d3de8bd5de"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "b33f92a00bb57207f6ef042c20ec3c9078209b2cdbc564a5b5d95084a9ee3052"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "07444560cee713d483dd3f1d7c2dfc25068af37dad2bc3692a3b4d93e304134e"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "19831950569e400b565d21e93de49859222f95244a908da2868a5fc6325a8037"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Adding a message-source union variant is a same-version change. A reader that predates the kind preserves the user message's text and treats the unknown source as an opaque value; a new reader accepts the variant. Writers that predate it never emit it, so the old meaning of every existing source kind is unchanged. The auto-continue policy event remains ignorable and an old log without the variant still keeps auto-continue off.

<a id="verification"></a>
## Verification

The rebuilt persistence schema reports only the four reader-compatible union-variant additions above; `pnpm run verify-persistence-changes` passes. The auto-continue suite covers writing the source and replaying it, and the repository typecheck passes.

<a id="dev-note"></a>
## Dev Note

None.
