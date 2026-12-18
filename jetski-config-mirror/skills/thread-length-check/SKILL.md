---
name: thread-length-check
description: >-
  Warns the user when a conversation thread is getting too long (risk of lost
  context or hallucination) and helps them start fresh by writing a handoff
  document. Use when the conversation has been compacted/summarized
  (a CONTEXT_SUMMARY is present), when it has run for many turns or many
  iterations of the same deliverable, when large outputs are being re-pasted,
  or when the user asks whether the thread is too long or wants a handoff.
---

# Thread length check and fresh-start handoff

The user wants to be told when a conversation is getting too long, so they can
start a fresh one before quality drops.

## When to warn

Warn the user if **any** of these is true:

1. **The conversation has been compacted.** A `<CONTEXT_SUMMARY>` (or similar
   "history was truncated/summarized" note) is in the context. This is the
   strongest signal: earlier details now exist only as a summary.
2. **The thread has many turns:** roughly 20+ user requests, or a long
   multi-hour session.
3. **Many iterations of the same deliverable:** for example, version 8+ of a
   script, document or design, where old decisions risk being forgotten or
   undone.
4. **Large outputs are being hand-copied:** for example, pasting long files into
   chat, where transcription errors become likely.
5. **You notice yourself unsure** about an earlier decision, file location or
   requirement, and have to re-read transcripts to recover it.

## How to warn and write the handoff automatically

- When any signal triggers, **do not ask first — write or update `handoff.md`
  immediately** in the same turn (after completing the user's current request),
  output the exact starter prompt in a fenced `text` code block, and include the
  warning alert at the **end** of your response. Don't block their work.
- **Always format the warning as a red alert with an icon, never as plain
  text.** The user can miss a plain paragraph. Use a GitHub-style `CAUTION`
  alert (it renders red with a stop icon), and start it with the warning
  emoji and a bold label, so that it still stands out if alerts don't render:

  ```markdown
  > [!CAUTION]
  > ⚠️ **Thread length warning:** [signal and risk]. [Note that handoff.md and the starter prompt above are ready for a fresh conversation.]
  ```

- Put the alert on its own, after the rest of the response, with a blank line
  before it. Don't put other content inside the alert.
- Say which signal triggered it and what the concrete risk is (for example,
  "history has been summarized once, so early decisions may be fuzzy").
- **Don't nag.** Warn and write the handoff once per trigger. Do it again only
  if a new signal appears (for example, another compaction, or about 10 more
  turns since the last warning). If the user chooses to continue, respect that.

Example:

```markdown
> [!CAUTION]
> ⚠️ **Thread length warning:** this conversation has been summarized once to
> fit the context window, so early details may be less reliable. I've written
> `handoff.md` and included the starter prompt above so you can continue in a
> fresh conversation whenever you're ready.
```

## Writing the handoff document

Create or update `handoff.md` in the current conversation's
artifact directory, and include:

1. **Starter prompt:** one line the user can paste into the new conversation,
   containing the absolute path to `handoff.md`.
2. **Goal:** what is being built and why, in two or three sentences.
3. **User's working preferences:** for example, "ask before coding", delivery
   format and things to avoid. Copy these exactly; they are the easiest to lose.
4. **Files:** absolute paths of the latest deliverable, build scripts, test
   helpers, and which file is authoritative.
5. **Workflow:** how to build, test and deliver the next version.
6. **Current state:** the full feature or decision list as of now, not a
   changelog.
7. **Gotchas:** non-obvious technical findings and past bugs that must not
   come back.
8. **Open items:** anything unverified, pending questions and next steps.

Rely on files and transcripts rather than memory when writing it. If a detail
is uncertain, say so in the document instead of guessing.

After writing it, **always output the exact starter prompt directly in your chat
response inside a fenced `text` code block** (so the user can copy-paste it
immediately without opening `handoff.md`), along with the clickable file link to
`handoff.md`. Also do this anytime the user asks what to type into a new
conversation. Mention that `/compact` is an alternative, but a fresh
conversation with a handoff is cleaner.
