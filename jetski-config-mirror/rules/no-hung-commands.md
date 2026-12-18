---
trigger: always_on
description: Prevents hung background commands, infinite polling loops, and stuck Working states.
---

# Never leave hung commands or loops running

Jetski does not auto-kill backgrounded `run_command` tasks, and
`NotificationTimeoutSeconds` fires **only once** per command. If you end a turn
while a hung background command is still `RUNNING`, the conversation stays stuck
on **Working** indefinitely.

## 1. Bound every command and child process
- Always set `NotificationTimeoutSeconds` (typically `60`–`90` seconds, or ~2×
  expected runtime) on every non-daemon `run_command`.
- Whenever a command or script launches headless Chrome, browsers, network
  tools, or parallel `wait` jobs, wrap every child invocation in
  `timeout -k 5 <seconds>` so a single hung child can never block `wait`
  forever.
- For headless Chrome on corp machines, always pass
  `--disable-extensions --disable-component-extensions-with-background-pages` so
  auto-loaded extension workers don't keep `--virtual-time-budget` alive
  indefinitely.

## 2. Never go back to sleep on a hung background task
When `NotificationTimeoutSeconds` wakes you up because a command is still
running:
1. **Distinguish "waiting for user approval" from "started and hung":** Check
   whether output files, directories, or child processes were created. (A script
   that buffers stdout until `wait` finishes will show an empty task log even
   after starting.)
2. **Kill hung runs immediately:** If the command has already started and
   exceeded ~2× its expected duration (or a child process is stuck), call
   `manage_task` (`Action: "kill"`), clean up any orphaned child processes, add
   a `timeout` wrapper, and either retry once or report the failure to the user.
   **Never** end your turn leaving a hung task `RUNNING`.
3. **Arm a watchdog if genuinely waiting:** Because `NotificationTimeoutSeconds`
   never fires a second time, if you ever wait on a still-running background
   task (such as pending user approval or a long build), you **must** call
   `schedule` (`DurationSeconds: 120`, `TimerCondition: "<task-id>"`) before
   ending your turn. If that watchdog fires without completion, kill the task
   (`manage_task` `kill`) and post a clear status message so the conversation
   exits cleanly.

## 3. Break out of retry loops
- Never call the exact same tool with identical arguments more than twice in a
  row, and never poll `manage_task` in a loop. If an approach fails twice for
  the same reason, stop, explain the blocker, and change strategy or ask the
  user.
