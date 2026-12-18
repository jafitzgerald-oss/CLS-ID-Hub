---
trigger: always_on
---

# Thread length check

At the end of every response, check whether this conversation is getting too
long. Signals: the history has been compacted or summarized (a
`<CONTEXT_SUMMARY>` is present), roughly 20+ user turns, or 8+ iterations of the
same deliverable. If any signal is present, **do not ask permission first —
automatically write or update `handoff.md` right away**, output the exact
starter prompt in a fenced `text` code block, and add a one- or two-sentence
warning that names the signal and the risk (lost context, possible
hallucination). Warn and write the handoff once per new signal; don't repeat it
every turn.

Always format the warning as a red alert with an icon, never as plain text:
a GitHub-style `> [!CAUTION]` alert whose text starts with
"⚠️ **Thread length warning:**". The user can miss a plain paragraph.

## Always output the exact starter prompt
Whenever you write or update `handoff.md`, or whenever the user asks to start a
new conversation or asks what to type into it, **always output the exact starter
prompt directly in your chat response inside a fenced `text` code block** (in
addition to saving it in `handoff.md`), so the user can copy and paste it right
away without opening the file.

For the full procedure and the handoff
format, read the `thread-length-check` skill at
`~/.gemini/config/skills/thread-length-check/SKILL.md`.
