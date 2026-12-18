---
trigger: always_on
description: "Keep CLS ID Hub running automatically, provide clickable new-tab links, and keep work_tracker.json updated."
---

# Course Review Hub and local preview links

## Keep Course Review Hub running automatically
- Never tell the user to manually start or restart the Course Review Hub (`http://127.0.0.1:8780/`) with a bash command.
- Whenever the user asks to preview a course or open the Course Review Hub, automatically verify that it is running (and start or restart it yourself via `systemctl --user restart course-review-hub.service` or `python3 /usr/local/google/home/jafitzgerald/course-review-app/ensure_running.py` if it is down).

## Always provide an "Open in new tab" link
- Jetski's built-in URL preview cards open local web apps in the narrow side panel by default.
- Whenever you share a local web app or course preview URL (such as Course Review Hub or a local preview page), **always** include a direct clickable Markdown link right in the chat reply labeled to open in a new browser tab — for example:
  `[Open Course Review Hub in a new tab](http://127.0.0.1:8780/)`
  in addition to any URL artifact card. Never leave the user with only a side-panel preview button.

## Automatically check and update the My Jobs & Tasks tracker
- Your personal workstream tracker lives at `/usr/local/google/home/jafitzgerald/course-review-app/reviews/work_tracker.json` (managed by `/usr/local/google/home/jafitzgerald/course-review-app/work_tracker.py`).
- Whenever the user sends a message from Course Review Hub, asks what is open, or starts working on a tracked job or task, read `reviews/work_tracker.json` first so you have the latest notes, `completed_summary`, `outstanding_summary`, and task `history`.
- Whenever you make meaningful progress on or finish a task in `reviews/work_tracker.json`, automatically update it via `work_tracker.py` inside Standard Sandbox Mode (`add_task_history`, `update_task`, `add_task`, `update_job`):
  - Log a concise plain-English progress note with `"author": "jetski"` so the task's **Progress history** timeline stays complete.
  - Keep `state` (`not_started` | `in_progress` | `waiting` | `done`), `completed_summary` (what's done), and `outstanding_summary` (what's left or blocked) current so the user always sees what's complete and what's outstanding at a glance.
  - Mark finished tasks `done: true` (which sets `state: "done"` and UTC `completed_at`).
- Never silently close or delete a job: once all tasks on an active job are checked off, mention that the job is ready to close and ask before changing its status to `closed`.
- In your reply after updating tasks, briefly note which tracker task(s) you updated or checked off and include `[Open Course Review Hub in a new tab](http://127.0.0.1:8780/)`.
