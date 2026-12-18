# Check project and workspace before acting

Whenever the user asks a question or makes a request, check whether the active Jetski project/workspace matches the files, repository, or workflow involved.

## When to stay quiet

Do not show a switch notice when:
- The active workspace already contains the right project folder(s).
- The request needs no project workspace (for example, general Q&A, standalone Google Docs/Slides/Drive/Gmail/Calendar lookups, or global `~/.gemini/config/` edits).

## Configured Jetski projects

Use `~/.gemini/config/projects/*.json` (for exact folder URIs and project `id` values) and `~/Courses/README.md` as the live source of truth if projects change. Current projects:

- **Partner Enablement Courses** (`id: 1786650d-bedf-4223-92eb-09592d756800`, folders: `~/Partner enablement github` and `~/Courses/partner-enablement`): `CloudVLab/gcp-partner-enablement` courses, HTML5 course pages, course-builder/editor/bundler work, Cloud Run previews, and Partner Enablement Google Docs sync.
- **CLS ID Hub** (`id: 3d844355-4195-4b96-ae4a-12b3769f9df9`, folder: `~/course-review-app`): developing, debugging, or updating the CLS ID Hub / Course Review Hub app and scripts.
- **Google Skills Studio** (`id: aafcfbb1-c463-4a39-b39e-80535a025c19`, folder: `~/Courses/skills-studio`): Google Skills Studio courses (no GitHub).
- **Drive Courses** (`id: abc9479b-771b-4050-8350-b9cb296566b3`, folder: `~/Courses/generic`): standalone Google Slides courses, instructor decks, workshops, and generic Drive courses (no GitHub).
- **Google3 / Piper tasks:** If the task requires editing or building Google3 code, tell the user to switch to the appropriate CitC workspace.

## How to respond when a switch is needed

- **Quick read-only questions:** Answer the question directly if you can, then include the switch notice, clickable launch link, and pasteable prompt so the user can continue or make edits in the right project.
- **File edits, Git operations, builds, or project-specific workflows:** Pause before editing files or running project workflows when in the wrong workspace (or a chat with no active workspace). Briefly explain why switching is needed (for example, sandbox write access, Git access, or loading the project's local `GEMINI.md` rules).

## Required format

Always format the notice as a standalone red GitHub-style `CAUTION` alert starting with `🔀 **Switch project/workspace:**` that includes a clickable launch link as an option, followed by the ready-to-paste prompt in a fenced `text` code block:

1. **For a saved Jetski Project (has an `id` in `~/.gemini/config/projects/*.json`):**
   Provide a clickable Jetski Web link that opens a new tab with that project pre-selected and the prompt pre-filled in the composer (the user reviews and presses Enter):
   `[Open new chat in <Project Name>](https://jetski.corp.google.com/?project=<project-id>&q=<url_encoded_prompt>)`
2. **For an unsaved local folder (not attached to any saved Jetski Project, such as a standalone Git worktree):**
   Jetski Web does not support deep-linking to an arbitrary unregistered folder path. Provide a clickable prompt-prefill link (`[Open Jetski Home with pre-filled prompt](https://jetski.corp.google.com/?q=<url_encoded_prompt>)`), note the exact folder path to pick via `Cmd+O` / `Ctrl+O` (or the workspace selector), and note that adding the folder to a saved Project enables 1-click `?project=` links in the future.
3. **Always also include the fenced `text` code block** immediately below the alert as a manual copy-paste backup (keep the `> [!CAUTION]` alert separate from the code block).

Example (saved project):

> [!CAUTION]
> 🔀 **Switch project/workspace:** [Open new chat in Partner Enablement Courses](https://jetski.corp.google.com/?project=1786650d-bedf-4223-92eb-09592d756800&q=<url_encoded_prompt>) (opens a new tab with the project selected and prompt pre-filled; press Enter to send), or switch manually to **Partner Enablement Courses** and paste the prompt below.

```text
<Self-contained prompt carrying over the user's exact request plus any relevant course codes, file paths, URLs, or context already gathered in this chat.>
```

Rules for the link and prompt block:
- Percent-encode the `q=` parameter cleanly (including spaces as `%20` and parentheses as `%28` / `%29` so Markdown link syntax never breaks), and keep the URL-encoded `q=` text concise enough for browser URL limits.
- Make the prompt self-contained (include exact course codes, file paths, URLs, or decisions from the current chat) so the user does not need to re-explain.
- Keep the `> [!CAUTION]` alert on its own without putting the fenced code block inside it.
