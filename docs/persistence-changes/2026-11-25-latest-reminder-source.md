---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-25-latest-reminder-source

English | [中文](2026-11-25-latest-reminder-source.zh.md)

## Summary

Records the date, weekday, platform, and language line that the chat preset appends behind user input.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-25-latest-reminder-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-18-thinking-cap-auto-continue"
    after: "c813559bf6431897f0a0b1f12237e726d3af0ba118d6b274d712f7881077fe31"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-18-thinking-cap-auto-continue"
    after: "b8c868f84577aa454010ffaa944cc716843697ee00745a4541ff1f45bdef7687"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-18-thinking-cap-auto-continue"
    after: "b057a94628bd6b80215b3b1534afe96a079e11ff898d18247f684639b78705f1"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-18-thinking-cap-auto-continue"
    after: "aa6e66d691ed25acf72a42667d1806cc9b65985452edd6218bc807455c9a9c1c"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The latest-reminder source adds a discriminator variant without changing existing message payloads. Released V4 readers preserve unknown producer source metadata and message content; current readers continue to accept existing sources. The line is advisory user-role context in the snapshot form that time-context already uses, not a new control event, so the Session format version remains unchanged.

<a id="verification"></a>
## Verification

The latest-reminder unit and headless Loader tests cover the recorded source and text: 14 unit tests and 1 composition test passed. The chat-preset Web snapshot replays a Session that holds one such record: 3 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
