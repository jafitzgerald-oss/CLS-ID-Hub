# CLS ID Hub

Local web app for previewing and reviewing Google Cloud training courses from your local GitHub repository before committing and pushing changes.

## Access

Open `http://127.0.0.1:8780/` in your browser.

The app runs automatically in the background on boot and login (without opening a browser tab) using four coordinated layers:

- `systemd --user` service (`course-review-hub.service`) with user linger enabled
- Desktop login autostart (`~/.config/autostart/course-review-hub.desktop`)
- Shell login fallback (`~/.profile` non-blocking guard)
- Jetski `SessionStart` hook (`~/.gemini/config/hooks.json`)

Click **Auto-start** / **Status** in the top navigation bar on the homepage to view live status across all 4 layers, toggle auto-start on or off, or run an immediate health check. You can also manage it from the terminal via `python3 ~/course-review-app/autostart_manager.py [status|enable|disable|ensure]`.

## GitHub backup (private repo)

CLS ID Hub backs up app code, synced Jetski extension files (`jetski-plugin/`), and tracker/review data (`reviews/`, `state.json`) to a private GitHub repository (`git@github.com:jafitzgerald-oss/cls-id-hub.git`), while excluding runtime logs and caches (`server.log`, `__pycache__/`, `.autostart_status.json`, `.backup_status.json`).

- **In the UI:** Open the topbar status popover to see backup status, toggle the daily automatic backup (`cls-id-hub-backup.timer`, runs at 18:00 daily with catch-up on boot), or click **Back up now**.
- **From the terminal:** Run `~/course-review-app/backup.sh` or `python3 ~/course-review-app/backup_github.py [status|run|enable-timer|disable-timer]`.

## What it does

- **Actively working on:** Automatically highlights courses with local uncommitted edits in your GitHub repository, plus any courses you pin with the star button.
- **All courses toggle:** Switch to view every course folder in your local repository and filter by title or course code.
- **Course review viewer:** Click any course to open its HTML pages with a collapsible page navigation bar, Previous/Next controls, a quick Reload button, and **Open in new tab** options on the header, every course card, and every page in the sidebar.
- **Zero Git pollution:** Lives cleanly outside the GitHub repository and never modifies your course files.
