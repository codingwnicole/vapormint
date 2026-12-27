# Agent rules for Vapormint

Vapormint is a cross-platform desktop video sifting / VapourSynth processing studio (Windows + Mac). Read `CONTEXT.md`, `notes.md`, and `README.md` before changing code; `MAC_PORT_INSTRUCTIONS.md` for Mac work.

## Working rules
- Morphy routing: local/free first for triage/QA, Claude for writing/review, Codex only for scoped hard fixes/builds. One Codex chat per canvas.
- Permissions: Liz keeps no-guardrails (bypassPermissions) so agents can work unattended — do not re-enable permission babysitting. Still never delete releases, push, or publish without her explicit go-ahead in that chat.
- Verify before calling fixed: run relevant tests/build, check installer candidate locally before any GitHub release step.
- Update `notes.md` / project brain with state + next step at the end of a chat (continuity without re-briefing).
- Rename chats immediately; never leave "New chat".
