# Shelved Features Log — CLS ID Hub

This file tracks CLS ID Hub features that were intentionally removed to keep the interface focused, along with enough implementation detail to restore any of them cleanly later.

---

## 1. Responsive Viewport Width Switcher (Desktop / Tablet / Mobile)

- **Shelved:** 2026-12-11
- **Where it lived:** Viewer top bar, between the **Review queue** button and the page stepper (`prev-page-btn` / `next-page-btn`).
- **What it did:** Let reviewers narrow the rendered lesson preview frame inside `#preview-frame-shell` to simulate **Desktop** (full width), **Tablet** (`min(820px, 100%)`), or **Mobile** (`min(390px, 100%)`), persisting the choice in `localStorage` under `"crh-viewport"` and announcing width changes via toast.
- **Why it was shelved:** Decluttering the viewer top bar while focusing on desktop course review and Google Docs syncing.
- **How to restore:**
  1. **`web/index.html`:** Re-add `<div id="viewport-switcher" class="viewport-switcher" role="group" aria-label="Preview width">` with three `.viewport-btn` buttons (`data-viewport="desktop"`, `"tablet"`, `"mobile"`) beside `.page-stepper`, and add `data-viewport="desktop"` to `#preview-frame-shell`.
  2. **`web/styles.css`:** Re-add `.viewport-switcher`, `.viewport-btn`, `.viewport-btn.is-active`, responsive `@media (max-width: 960px) { .viewport-switcher { display: none; } }`, and the frame width rules:
     - `.preview-frame-shell[data-viewport="tablet"] { width: min(820px, 100%); box-shadow: var(--gc-elevation-2); }`
     - `.preview-frame-shell[data-viewport="mobile"] { width: min(390px, 100%); box-shadow: var(--gc-elevation-2); }`
  3. **`web/app.js`:** Re-add `VIEWPORT_LABELS`, `state.viewport` (`localStorage` `"crh-viewport"`), `els.viewportSwitcher`, `applyViewport(mode, { announce })`, and click listeners on `.viewport-btn`.

---

## 2. Partial-Save Diff Checkboxes (Save HTML / Save Markdown / Push to Google Docs)

- **Shelved:** 2026-12-11
- **Where it lived:** Footer left side of the **Review diff & save** modal (`#diff-modal`).
- **What it did:** Provided three checkboxes (`Save HTML`, `Save Markdown`, and `Push to Google Docs`) so a user could save only one side of a synced diff or save locally without pushing to Google Docs.
- **Why it was shelved:** To enforce a strict **single source of truth** across HTML, local Markdown, and Google Docs. Allowing half-saves (especially saving Markdown without HTML when pulling Google Doc edits) cleared remote-change alerts while leaving the HTML lesson silently out of date. Replaced with a read-only footer summary (`#diff-save-summary`) and all-or-nothing synced saves.
- **How to restore:**
  1. **`web/index.html`:** Replace `#diff-save-summary` in `.modal-footer-left` with the three `<label class="diff-sync-option">` checkboxes (`#diff-save-html-checkbox`, `#diff-save-md-checkbox`, `#diff-sync-checkbox`).
  2. **`web/app.js`:** Re-bind the checkbox refs in `els`, wire `change` listeners to `updateDiffFooterControls`, and gate `wantHtml`, `wantMd`, and `wantGdocs` in `executeSaveFromDiff` on checkbox state.

---

## 3. Split-Screen Markdown Raw / Edit / Manual Sync Doc Controls

- **Shelved:** 2026-12-11 *(prior session)*
- **Where it lived:** Split Screen left Markdown pane header (`#markdown-pane`).
- **What it did:** Let reviewers switch the left Markdown pane between `Rendered`, `Raw`, and `Edit` modes (including a formatting toolbar and in-pane Find bar) and click a manual `Sync Doc` button to pull/push Google Docs.
- **Why it was shelved:** Streamlined Split Screen into a clean read-only rendered Markdown reference paired with direct in-place **Quick edit** on the HTML preview, **Component Swap Preview** (`Swap preview` pills on component notes), and the automatic top-of-lesson **Google Doc edit notification banner** (plus the compact Check Google Doc icon in the top bar).
- **How to restore:**
  1. **Backend:** `PUT /api/courses/<code>/markdown`, `POST /api/courses/<code>/markdown/sync`, and `POST /api/courses/<code>/propose-sync-edits` (`direction: "markdown_to_html"`) are still intact in `server.py`.
  2. **Frontend:** Re-add the mode switcher (`Rendered` / `Raw` / `Edit`), Markdown textarea editor, formatting toolbar, and manual `Sync Doc` button in `#markdown-pane` in `web/index.html` and re-bind editor state/diff handlers in `web/app.js`.

---

## 4. Course Map Tab Duplication / Versioning (`v1.0` → `v1.1`)

- **Shelved:** 2026-12-11
- **Where it lived:** Google Sheet connection bar inside `#course-map-modal` (`Template tab to duplicate` dropdown + `New tab name` input + `Duplicate tab & push A–D` button).
- **What it did:** Duplicated a chosen template tab in Google Sheets via `duplicateSheet` (`gsheets mutate raw-batch`) into a brand-new versioned tab (e.g., `Course Map v1.0`, `Course Map v1.1`), rejecting duplicate names with HTTP 409, copying formatting strictly in Columns A–D, and writing the full A–D grid onto the new tab.
- **Why it was shelved:** Deferring Course Map versioning until courses are signed off and Course Maps pull from the `main`/`master` branch. For active authoring, the spreadsheet only needs one live tab (`Course Map v1.0`) updated automatically in place whenever HTML edits change Course Map fields.
- **How to restore:**
  1. **`course_map_builder.py`:** Add a `duplicate_and_push_course_map(...)` mode using Google Sheets `duplicateSheet` (`mutate raw-batch`) + `copyPaste` (`PASTE_FORMAT` in Columns `0..4`) and collision check (`code: "tab_exists"`).
  2. **`server.py`:** Accept `mode: "duplicate"` + `new_tab_name` in `POST /api/courses/<code>/course-map/push` and restore `suggest_unique_tab_name()`.
  3. **`web/index.html` & `web/app.js`:** Add a mode toggle (`Update tab in place` vs. `Create new version tab`) and `#cmap-new-tab-name` input back inside `.cmap-connect-card` in `#course-map-modal`.

---

## 5. Dark Mode Theme Toggle (Main CLS ID Hub)

- **Shelved:** 2026-12-11
- **Where it lived:** Homepage top bar (`#theme-toggle-btn`), Viewer top bar (`#viewer-theme-toggle-btn`), `<head>` boot script in `web/index.html` (`localStorage` key `"crh-theme"`), `toggleTheme()` in `web/app.js`, and 29 `html.dark-mode` rule blocks in `web/styles.css`. *(Note: The personal Component Catalog at `/component-catalog` still retains its own light/dark theme switcher so components can be previewed in both themes.)*
- **What it did:** Toggled `html.dark-mode` using the Deep Obsidian Agentic SOC palette (`--gc-bg: #121317`, `--gc-surface: #18191d`, `--gc-surface-subtle: #212226`, `--gc-surface-strong: #2f3034`, `--gc-ink: #f8f9fc`, `--gc-blue-primary: #3186ff`, `--gc-border: #2f3034`) and persisted `"dark"`/`"light"` in `localStorage` under `"crh-theme"`.
- **Why it was shelved:** Decluttering the CLS ID Hub top menu bars and simplifying styling maintenance while focusing on light-mode course review (matching the light-mode HTML course pages and Google Docs).
- **How to restore:**
  1. **`web/index.html`:** Re-add the `<head>` boot script checking `window.localStorage.getItem("crh-theme") === "dark"` to toggle `html.dark-mode`, and re-add `#theme-toggle-btn` (in `.gc-topbar-right`) and `#viewer-theme-toggle-btn` (in `.viewer-right`) with `.icon-sun` and `.icon-moon` SVGs.
  2. **`web/styles.css`:** Re-add `html.dark-mode { color-scheme: dark; --gc-bg: #121317; --gc-surface: #18191d; --gc-surface-subtle: #212226; --gc-surface-strong: #2f3034; --gc-ink: #f8f9fc; --gc-ink-secondary: #bdc1c6; --gc-ink-muted: #9aa0a6; --gc-border: #2f3034; --gc-border-hover: #4fa0ff; --gc-blue-brand: #4fa0ff; --gc-blue-primary: #3186ff; --gc-blue-tonal: #14204f; --gc-on-blue-tonal: #bbe2ff; }`, `.icon-sun` / `.icon-moon` visibility rules, and component-specific `html.dark-mode` contrast overrides.
  3. **`web/app.js`:** Re-add `els.themeToggleBtn`, `els.viewerThemeToggleBtn`, `toggleTheme()`, and click listeners on both buttons.

---

## 6. Standalone Check Google Doc Icon & Top-of-Lesson Remote-Edit Banner

- **Shelved:** 2026-12-11
- **Where it lived:** Viewer top bar (`#check-gdocs-btn` + `#gdocs-remote-dot`) and top of the rendered preview frame (`#gdocs-remote-bar`, `#gdocs-remote-text`, `#gdocs-remote-open-link`, `#gdocs-remote-review-btn`, `#gdocs-remote-reject-btn`).
- **What it did:** Displayed a dedicated document icon in the top bar for manual Google Doc edit checks and pushed the lesson iframe down with an amber notification banner whenever remote Google Doc edits were detected.
- **Why it was shelved:** Replaced by the unified **Notification Bell** (`#notif-bell-btn` + `#notif-popover`) in the top menu bar so the viewer toolbar is less crowded and the lesson reading view stays completely unobstructed. All Google Doc check, diff-review, and reject actions remain available inside the Notification Bell popover.
- **How to restore:**
  1. **`web/index.html`:** Re-add `#check-gdocs-btn` in `.viewer-right` and `#gdocs-remote-bar` inside `#preview-frame-shell`.
  2. **`web/styles.css`:** Re-add `.gdocs-remote-bar`, `.gdocs-remote-pulse`, and `.check-gdocs-btn` styles.
  3. **`web/app.js`:** Re-wire `renderGdocsRemoteBanner()` to toggle `#gdocs-remote-bar` alongside `renderNotificationBell()`.
