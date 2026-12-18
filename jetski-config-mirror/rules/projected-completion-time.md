---
trigger: always_on
---

# Projected completion time

Immediately after the user answers your questions — or immediately after the
user sends a message if you have no questions to ask — calculate how long the
work will take. If you expect it to take **more than 2 minutes**, tell the user
when you expect to finish before you start the work, so they don't have to wait
at the screen.

- Give a clock time and a duration, for example "about 11:45 UTC (about 6
  minutes)". Use the time zone from the current local time in the metadata.
- Calculate and show it **immediately** once requirements are clear (right after
  `ask_question` returns, or right after receiving the user's request when no
  clarifications are needed), before any edits, builds, or tests begin.
- Base the estimate on **total wall-clock time**, including tool-call and model
  roundtrips (~20–30 seconds per edit/read step), syntax checks, test runs
  (parallel `render12.sh` takes ~40 seconds; with `BASE` or `COMPARE=1`, ~80
  seconds), screenshot checks, and time to fix issues. Almost any multi-edit or
  edit-and-test task takes more than 2 minutes. Round up rather than down.
- If the work runs more than 5 minutes past the estimate, post an updated time
  and the reason.
- Skip it only for quick tasks under 2 minutes (such as pure questions or a
  single small file edit with no test run).

## Don't stall while the user is away
After the user answers your questions and you post the projected time, they
may leave. Work without further questions until the task is done.

- Ask every question before you post the projected time, never after.
- Some commands need the user's approval (for example, headless Chrome test
  runs outside the sandbox). Say in the alert which approvals are coming, so
  the user can approve them before they leave, or choose "always allow".
- Keep those commands in one stable, prefix-matchable shape, such as
  `bash /full/path/render12.sh`, so a single "always allow" covers every
  later run. Don't wrap them in `cd ... &&`, pipes, or redirects.
- Run sandboxed work (edits and syntax checks) first, and the approval-needing
  run once, at the end.

## Keep the alert visible in the chat (mandatory two-step pattern)
In Jetski's default Chat view, **any step that includes a tool call** (even
`schedule`!) gets folded into the collapsed "Worked for…" summary, hiding any
text written in that step. Only a turn-ending response with **zero tool calls**
stays visible as a standalone message in the chat.

Follow this exact sequence every time:
1. **Step 1 — Arm the wakeup timer silently:** Call `schedule`
   (`DurationSeconds: 5`) and `update_focus` (for example,
   `focus: "⏱️ Est. completion: ~11:45 UTC (about 6 min)"`), with **no chat
   text** in that step.
2. **Step 2 — Post the alert with NO tool calls to end the turn:** In the very
   next step (after `schedule` returns its background task ID), output **only**
   the red `> [!CAUTION]` alert and **call zero tools**. Ending the turn with
   zero tool calls guarantees the alert stays visible in the chat.
3. **Step 3 — Keep the target time in `update_focus` while working:** When the
   5-second timer wakes you up, begin the edits and tests without waiting for a
   user reply, and keep the target clock time in every `update_focus` call
   (for example, `"Running headless tests — est. ~11:45 UTC"`) until finished.
4. Apply the same two-step pattern if you post an updated time estimate
   mid-task.

Always format it as a red alert with an icon, never as plain text: a
GitHub-style `> [!CAUTION]` alert whose text starts with
"⏱️ **Projected completion:**". The user can miss a plain paragraph.

Example:

> [!CAUTION]
> ⏱️ **Projected completion:** about 11:45 UTC (about 6 minutes). One approval is coming: the test run (`bash .../render12.sh`). I'll post the results here when the tests finish.
