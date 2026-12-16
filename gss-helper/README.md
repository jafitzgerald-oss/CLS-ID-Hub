# Course Editor Tools (GSS Helper)

Shared codebase for **Course Editor Tools** (currently **v30**) for Google Skills Studio (`https://skills-studio.corp.google.com/`), **Compose modules** (Step 3 of 4).

One canonical JavaScript source file ([src/course_editor_tools.js](src/course_editor_tools.js)) builds **both**:
1. **Unpacked Chrome Extension (Manifest V3)** in `extension/`: auto-loads on Compose modules with zero clicks, a toolbar on/off toggle, a Reload button, and no bookmark size ceiling.
2. **One-line Bookmarklet** in `dist/bookmarklet_latest.js`: zero-install fallback for teammates who prefer a browser bookmark.

## Load the Chrome extension (1-time setup)

1. Open `chrome://extensions` in Chrome and confirm **Developer mode** (top right) is turned **On**.
2. Click **Load unpacked** and select:
   ```text
   /usr/local/google/home/jafitzgerald/course-review-app/gss-helper/extension
   ```
3. Pin **Course Editor Tools (GSS)** to your Chrome toolbar (puzzle-piece icon -> pin) so you can see live status, toggle auto-enable on or off, or click **Reload tools** on any Compose modules tab.
4. Open (or refresh) a course in Google Skills Studio (`https://skills-studio.corp.google.com/`) and navigate to **Compose modules (Step 3)**. The tools activate automatically on Step 3 and tear down cleanly when you navigate to other steps.

## Folder layout

- `src/course_editor_tools.js`: Canonical single-line source (shared by extension and bookmarklet).
- `build.py`: Validates safety rules (0 `%XX` sequences, Trusted Types checks, `gjs` syntax checks), generates `extension/course_editor_tools.js`, `extension/icons/icon{16,48,128}.png`, `dist/bookmarklet_v<N>.js`, `dist/bookmarklet_latest.js`, and `dist/chk_v<N>.js`, and syncs `extension/manifest.json` version.
- `extension/`: Ready-to-load Manifest V3 Chrome extension (`manifest.json`, `course_editor_tools.js`, `main_entry.js` in `MAIN` world, `bridge.js` in `ISOLATED` world, `popup.html/css/js`, and `icons/`).
- `dist/`: Generated bookmarklet files (`bookmarklet_v30.js`, `bookmarklet_latest.js`, `chk_v30.js`).
- `tests/`: Automated `gjs` test suites (`run_all.sh`, `run30.js`, `test_extension_bridge.js`, `test_hotspots30.js`, `test_quiz30.js`, `test_panels30.js`, `test_v30.js`, `test_misc30.js`, `test_table30.js`, `test_picker30.js`, `test_move30.js`, plus read-only Console helpers in `tests/diagnostics/`).
- `docs/`: Training guide mirror (`course_editor_bookmarklet_guide.md`) and Gemini Refine prompts (`refine_quiz_prompt.md`, `refine_hotspots_prompt.md`).

## Build and test workflow

Run all builds, safety checks, and `gjs` unit + extension lifecycle tests in one command:

```bash
bash /usr/local/google/home/jafitzgerald/course-review-app/gss-helper/tests/run_all.sh
```

After updating `src/course_editor_tools.js` and rebuilding:
- In Chrome (`chrome://extensions`), click the circular **Reload** button on the **Course Editor Tools (GSS)** card, then refresh your GSS tab.
- To share the bookmarklet fallback with teammates, copy `dist/bookmarklet_latest.js`.

## Adding another GSS domain

If Google Skills Studio ever serves the course editor from another hostname, add its match pattern to both `content_scripts` entries in `extension/manifest.json` and update `GSS_PREFIX` in `extension/popup.js`.
