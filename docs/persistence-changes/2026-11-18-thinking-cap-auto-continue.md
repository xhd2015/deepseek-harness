---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-18-thinking-cap-auto-continue

English | [中文](2026-11-18-thinking-cap-auto-continue.zh.md)

## Summary

Adds the log-only `session/thinking-cap-auto-continue` event, which records whether a Session auto-continues a reasoning-only `max-tokens` stop, and the `thinking-cap-auto-continue` source on `user/message` for the followup that policy produces.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-18-thinking-cap-auto-continue
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "70c3d7b25e8741b3a60729d588cc86b22bbaa96640639f5780d8314681c31076"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "99bafccbfbbf304b5899d7d1da15d89304321b5a290646a5a9d739bb91ccba01"
    decision: same-version
  - root: "event:session/thinking-cap-auto-continue"
    previous: null
    after: "dd91d27c73c092df79ec5a54b350165a702d40a62ec248d7fedead5ffaa27973"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "c2187a22a8430432e0ef626baaa0df59101d7876e8a0ae2824d1c4cb44a8b7b8"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "f0833dddf987089e18b4ec418c0abd57405e142334908d0af670d5ce6535549f"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The new event is log-only and marked `ignorable`, so a reader that predates it skips the record and keeps auto-continue off instead of refusing the Session. The new `user/message` source is an added union variant; a reader that predates it keeps the message text and treats the source as unknown. Neither change moves a committed generation, so both are same-version additions.

<a id="verification"></a>
## Verification

`agent-loop` covers the fold (latest flag wins, consecutive-auto-continue counting, an ordinary user message resetting the streak), the reasoning-only `max-tokens` predicate, and the loop itself: two auto-continues then the interrupt banner returns, an inbox with queued work is left alone, and a followup failure still ends the turn. `session` covers writing and reading the `ignorable` envelope, including that a known log-only type still rejects surface metadata.

<a id="dev-note"></a>
## Dev Note

None.
