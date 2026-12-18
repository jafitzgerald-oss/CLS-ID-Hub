---
name: cls-peer-review
description: Conduct a read-only, structured peer review of Google Cloud Learning Services (CLS) HTML5 courses and lessons across Writing, Graphics/UX, and Technical Accuracy, verifying Course Map (GCS) vs. GitHub parity first and publishing organized 4-table peer-review feedback per lesson tab in Google Docs with 1-to-1 official Google Cloud documentation links. Use when asked to peer review a CLS HTML5 course or lesson, organize raw review notes into a peer-review Google Doc, or audit a course in read-only mode before sharing constructive feedback with a course team.
---

# CLS Course Peer Review (`cls-peer-review`)

Perform a thorough, strictly read-only peer review of Google Cloud Learning Services (CLS) HTML5 courses and lessons, producing friendly, plain-language, prioritized feedback in a shared Google Doc with one tab per lesson.

Pair this skill with `cls-master-style-guide` and `cls-lesson-authoring-gate` for writing and pedagogical checks, `gdocs` and `gdrive` for Google Docs delivery, and `gsheets` for Course Map verification.

## 1. Strict Read-Only Workspace Safety

- Never switch branches, stash, commit, or modify files inside the user's active Git repository (such as `Partner enablement github`).
- Never create a local course working folder inside `~/Courses/partner-enablement/` during a peer review.
- Create a temporary detached git worktree under `/tmp/review-<COURSE_CODE>` pointing to the verified branch commit (run `git worktree add --detach /tmp/review-<COURSE_CODE> <ref>` with `BypassSandbox: true`).
- When the user finishes reviewing the course, remind them (or offer) to remove the temporary worktree with `git worktree remove /tmp/review-<COURSE_CODE>`.

## 2. Mandatory Course Map (GCS) vs. GitHub Parity Check

Never risk reviewing an outdated draft. Before auditing any lesson content:

1. Locate and read the course's **Course Map** Google Sheet (`gsheets readonly read-all <SHEET_ID> --markdown-links`) to collect all live GCS HTML URLs and the linked GitHub branch.
2. Check live GitHub remote heads (`git ls-remote --heads origin ...`) and download the live GCS HTML files into the conversation scratch directory.
3. Compare each GCS file against the candidate GitHub branch(es) after normalizing base64-inlined image payloads (`data:image/...;base64,...`) and `reference-assets/` paths:
   - Confirm `visible_text_identical = True` and `0` non-image HTML/CSS/JS diff lines.
   - If GCS and GitHub differ, stop and report the exact differences to the user before reviewing.
   - Flag Course Map hygiene issues (such as a Course Map GitHub link pointing to a stale branch, or lab-to-lesson ordering mismatches) as review findings on the Course introduction tab.

## 3. Three-Lens Full-Page Audit

Inspect 100% of each page's visible text, hidden/interactive JS data (cards, tabs, step-throughs, comparison boards, knowledge checks, FAQs), inline SVGs, CSS rules, linked image assets, and live rendered layout.

### Lens A: Writing (CLS Style, Pedagogy, Accessibility, Global English)

Check against `cls-master-style-guide` and `cls-lesson-authoring-gate`:

- **Titles:** Sentence case for lessons/modules/headings (Title Case for course and lab titles); no gerunds unless industry-standard; unique topic first with optional descriptor after a colon; no embedded numbers; flag `"case study"` when the lesson is actually a fictional demo scenario rather than a real customer study.
- **Learning objectives and assessments:** Approved classic Bloom's taxonomy verbs; focus on lasting learner skills rather than on-page UI elements (`"in the comparison board"`, `"in the interactive tabs"`, `"in the interactive grid"`); verify every lesson either includes an inline knowledge check testing its objectives OR uses comprehension-level CLS verbs (`Distinguish`, `Describe`, `Explain`, `Identify`) aligned to a conceptual walkthrough lesson; ensure MCQ distractors, stems, and rationales meet authoring-gate rigor.
- **Accessibility:** Flag visual/sensory verbs (`"Show"`, `"shows"`, `"showing"`, `"Show all"`, `"view"`, `"see"`, `"look"`, `"look at"`, `"spot"`, `"watch"`), ableist phrases (`"blindly"`), and spatial metaphors (`"under real traffic"`) in prose, headings, and interactive labels; ensure button/UI control names are bolded; verify every alt text matches the actual rendered graphic and stays under 125 characters (never allow leftover `"Editorial ink"` alt text on full-color shaded illustrations).
- **Global English and localization:** Flag idioms, phrasal verbs, hospitality/cultural loanwords used generically (`"concierge"` for generic agents when not naming a specific persona like `"Cymbal Direct Concierge"`), internal component jargon in learner prose (`"in the following board"`, `"walkthrough"`), rhetorical opening questions learners cannot yet answer, unqualified opening generalizations, and CLS forbidden phrases (`"Keep ... in mind"`, `"On paper"`, `"pitfall"`/`"pitfalls"`, `"wire"`, `"chatty"`, `"rather than"`, contrastive `"while"`, causal `"since"`, `"Once"` meaning `"After"`, Latinism `"via"`, filler `"concrete"`, unhyphenated compound modifiers, and inconsistent `"shopper"` vs. `"customer"` or `"multi-turn"` vs. `"multiturn"`).
- **OneCLS reusability and naming:** Flag cross-lesson future-tense hooks (`"you'll build across the course"`), undefined scenario companies or roles on first mention, inconsistent names for the same component across sections, outline letter prefixes (`a.`, `b.`, `c.`) on `h3` subsection headings, unlinked Google Cloud products on first mention in body text, duplicate re-expansions of product names or acronyms that were already defined in the Course introduction or an earlier lesson (define once at first course mention, then use only the short form in later lessons and the Course summary), and familiar acronyms unnecessarily spelled out when `course_manifest.yaml` marks them as `elementary_skip_acronyms`.
- **Digits for counts:** Check that numeric counts and metrics use digits (`3`, `4`, `6-digit`) rather than spelled-out words (`three`, `four`, `six-digit`) in UI copy, instructions, and scannable prose.

### Lens B: Graphics, Visuals, and Interactive UX

Inspect both source assets and rendered pages (using `read_file` on every image asset in `reference-assets/` and headless Chrome visual/DOM checks with `timeout -k 5` and `--disable-extensions --disable-component-extensions-with-background-pages`; always verify SVGs in real headless Chrome and never trust ImageMagick SVG rendering):

- **Image and alt-text match:** Open every spot illustration and hero graphic to confirm it matches the actual lesson scenario (catch leftover template graphics or mismatched illustrations), that top/bottom whitespace is cropped cleanly (~`12px` margin) on beside-text art, and that alt text (including paired `data-alt-without` and `data-alt-with` attributes) describes what is actually shown.
- **Beside-text split & Training scenario layout:** Verify spot illustrations sit **below** their `<h2>` heading beside intro text (never above the heading) in a top-aligned (`align-items: start`), uniform `220px` right image column (`28px` gap). Verify Training scenario cards place `threat-deflect.webp` inside `.scenario-card-header` beside `.scenario-lead` (with explicit `data-src-without` and `data-src-with`) and collapse nested borders to 1 clean outer frame.
- **Typography floor, code font, and code chrome:** Confirm `Google Sans Code` loads for all monospace code and SVG code labels (never `JetBrains Mono`), all non-code Reader text renders at `>= 15.5px`, explanatory/detail cards (walkthroughs, code references, architecture detail boxes, sequence summaries, scenario impact lists) render at `16.5px`, `<pre class="code-block">` (`13.5px`) and `.code-container` chrome keep their original shell sizes, inline code uses proportional sizing (`0.86em` body / `0.92em` headings), and inline code inside headings, tabs, table headers, and FAQ questions has no pill background, border, or horizontal padding.
- **White card surfaces & sentence-case pills:** Verify any card or box containing inline code renders on pure white (`#ffffff` light / `var(--bg-card)` dark) with a crisp `1px` semantic border (no decorative `4px` left stripes). Confirm all UI pills, badges, and dynamic counters (`Step 1 of 6`, `All 5 stages`) use sentence case in sans-serif `Google Sans Flex` (only `.faq-badge` `FAQ` stays uppercase).
- **Interactive affordances, buttons, and cards:**
  - **FAQ cards:** Top-left `18px` chevron before outlined-icon `FAQ` badge (`6px` pill spacing), no `Q:`/`A:`, no bottom `Reveal answer` button, 100% edge-to-edge clickable `<summary>` (no dead outer padding ring), pure white/card hover surface (no blue background fill) with blue border, subtle shadow, blue chevron, and blue question text, while expanded `.faq-a` text stays selectable.
  - **Learning objectives & Before you begin:** Learning objectives have blue header icon + flush-aligned `28px` blue circles + borderless rows + collapsed-only count pill + `320px` side illustration; `Before you begin` (never `To know before you begin`) has `16.5px` `<h3>` item titles, no numbered circles, pure white items, collapsed-only count pill, and **no hover state**.
  - **Buttons:** Solid blue primary (`#1967d2`), Blue 50 tonal secondary (`#e8f0fe`), and **original neutral shell color** preserved on diagram `Expand` (`.diagram-expand-btn`).
- **Comparison boards, SVGs, and responsive overflow:** Test across desktop (`1440px`), tablet (`1024px`, `900px`), and mobile (`390px`) in light and dark modes for `0px` horizontal overflow, `0` JS exceptions, and `0` comparison-board label overlaps (left column `>= 180px` 2-card / `>= 164px` 3-card, `960px` stack breakpoint). Verify external SVGs (`labeled-graphics-active-*.svg`) declare intrinsic `width`/`height`, `#diagramExpandModal` renders cleanly at full readable size, sequence diagram stage rows are legible at default width, and `.code-references-under-block` has `24px` bottom margin.

### Lens C: Technical Accuracy (Zero-Hallucination Grounding)

Verify every technical claim against primary ground truth before writing a finding:

1. Confirm verbatim what the lesson HTML, interactive cards, SVGs, and code blocks actually say.
2. Cross-check against `course_manifest.yaml`, `course_outline.md`, course research notes, companion labs, and live official Google Cloud documentation (`search_web` on `cloud.google.com`).
3. Check product naming across the full course in reading order (`Customer Experience Agent Studio (CX Agent Studio)` defined intact once on first course mention in the Course introduction, never split `"Customer Experience (CX) Agent Studio"`, then `"CX Agent Studio"` only in all subsequent lessons and the Course summary; same course-level first-mention-only rule for other Google Cloud products and domain acronyms), official product terminology (`root agent` vs. custom nicknames), architecture boundaries (what runs inside vs. outside the managed service), code/API/callback mechanics, IAM service accounts/service agents, quotas/limits, and security boundaries.
4. **Strict 1-to-1 official link rule:** Back each Technical accuracy row with **at most 1 specific, section-anchored official Google Cloud docs (`docs.cloud.google.com`) link** that directly proves that exact issue:
   - Never link general product overview or landing pages unless the issue is literally the official product name itself.
   - Never link internal Google Drive docs in the Technical accuracy table.
   - If an issue is purely internal diagram/card alignment or wording consistency with no specific official doc section, omit the link rather than padding with a general doc.

## 4. Tone, Plain Language, and Cell Formatting

- **Tone:** Friendly, constructive, peer-to-peer, and suggestive (`"Consider..."`, `"Could be clearer..."`). Never sound critical or attack the author's work.
- **Plain, non-technical prose:** Write for non-technical reviewers and stakeholders. **Never include pixel sizes (`12px`), CSS properties/class names, HTML tags, or code jargon** in Writing or Graphics feedback. Describe visual issues in plain English (for example, `"hand pointer cursor"`, `"text-select symbol"`, `"outlined icon"`).
- **Zero em dashes:** Never use em dashes (`\u2014`) anywhere in feedback, headings, or suggestions. Use commas, colons, parentheses, or separate sentences.
- **Scannable table cells:** Break multi-point text into short paragraphs and `• ` bullet lists so cells scan quickly.

## 5. Google Doc Structure and Safe Editing Workflow

### Document and Tab Layout

- Organize multi-lesson reviews in one shared Google Doc with **one tab per page in course order** (for example: `Course intro`, `Lesson 1`, `Lesson 2`, `Lesson 3`, `Lesson 4`, `Lesson 5`, `Course summary`).
- Structure every tab identically with **4 clean 3-column tables** on US Letter portrait (`PAGES` mode, `468 pt` total width, `[108, 180, 180]` pt column widths):
  - Title heading (`level: 2`, `Google Sans` 14pt bold `#202124`): `Peer review feedback: <Lesson or Page Title>`
  - **Table 1 (`P0: High priority`):** `Category & location | Issue | Suggested solution`: high-impact issues affecting correctness, accessibility, localization, major UX/broken visuals, or critical product naming. Order rows: `Writing`, then `Graphics`, then `Technical accuracy` (if any P0 technical items belong at the top).
  - **Table 2 (`P1: Medium priority`):** `Category & location | Issue | Suggested solution`: clarity, OneCLS reusability, consistency, copyedit polish, and moderate visual/layout issues. Order rows: `Writing`, then `Graphics`.
  - **Table 3 (`P2: Low priority`):** `Category & location | Issue | Suggested solution`: optional nice-to-have polish. Order rows: `Writing`, then `Graphics`.
  - **Table 4 (`Technical accuracy - ID and AI Generated`):** `Location | Issue | Suggested solution`: verified technical accuracy findings with no priority labels and optional 1-to-1 `Source: <Descriptive label>` clickable official `docs.cloud.google.com` link (`#1155cc`, underlined) at the end of the `Issue` cell.
- Use `Google Sans` 12pt bold for table section headings (`P0`, `P1`, `P2`, `Technical accuracy - ID and AI Generated`), `Google Sans Text` 10pt unbolded `#202124` for table data cells, `#f1f3f4` bold `#202124` header row, and `#dadce0` `0.75 pt` borders.

### Mandatory Safe-Edit and Verification Protocol

1. **Always read live state before modifying an existing tab:** Run `gdocs readonly extract-tables <DOC_ID> --tab <TAB_ID> --json` and `gdocs readonly list-comments <DOC_ID> --open-only --json` so direct user edits and comments are never overwritten.
2. **Preserve table layout:** Pass `--auto-fit-tables=false` and `--direct` on `gdocs mutate batch` and `gdocs mutate update-table` so `[108, 180, 180]` pt column widths stay locked.
3. **Apply hyperlinks uniquely:** When adding clickable official `docs.cloud.google.com` links via `"op": "style-text"` (`text_color: "#1155cc"`, `underline: true`), assert that each link label appears exactly once on the target tab before executing.
4. **Verify every tab after writing:**
   - Run `gdocs readonly scan-table-breaks <DOC_ID> --tab <TAB_ID>` and confirm `total_breaks: 0` and `[108, 180, 180]` pt widths.
   - Run `gdocs readonly extract-links <DOC_ID> --tab <TAB_ID> --json` and confirm every link is a valid, issue-specific `docs.cloud.google.com` URL (1-to-1, zero stale links).
   - Provide an actionable URL artifact (`UserFacing: true`) pointing to the updated Google Doc.

## 6. Google Sheet Deliverable (CLS ID Hub Standard)

When delivering a peer review as a Google Sheet (the CLS ID Hub target output format), follow these strict rules:

### Tab Layout and Splitting
- Create exactly **2 tabs**:
  1. **`ID review`**: All ID, Writing, Images, Component, and **P0 Technical** findings (code/JSON/syntax bugs, Course Map mismatches, and P0 product naming issues) across the entire course.
     - **Columns (A to J):** `Lesson` | `Priority` (`P0`, `P1`, `P2`) | `Category` (`Writing`, `Images`, `Component`, `Technical`) | `Sub-category` | `Location` | `Issue` | `Suggested solution` | `Official doc source` (native clickable `docs.cloud.google.com` links via `updateCells`, blank when not needed) | `Status` (`Open`, `In progress`, `Resolved`, `Next revision`: recommendation will be considered for the next version update of the course) | `Author notes`.
     - **Sub-category taxonomy:**
       - `Writing`: `localization`, `accessibility`, `pedagogy`, `product names`, `style & clarity` (add `branding` or other clear sub-categories when a course needs them)
       - `Images`: `visual`, `alt text`
       - `Component`: `text`, `UI`, `graphics`
       - `Technical`: `code & syntax`, `course map`
     - **Sort order:** Lesson order (`Course intro`, `Lesson 1`..`Lesson N`, `Course summary`) -> Priority (`P0`, `P1`, `P2`) -> Category (`Writing`, `Images`, `Component`, `Technical`) -> Sub-category.
  2. **`TA check`**: Non-P0 Technical accuracy verification items for Technical Architect sign-off (no `Priority` column, since all P0 bugs live on `ID review`).
     - **Columns (A to G):** `Lesson` | `Location` | `Issue` | `Suggested solution` | `Official doc source` (native clickable `docs.cloud.google.com` links via `updateCells`, blank when purely internal) | `TA status` (`Needs TA check`, `Confirmed`, `Not an issue`, `Fixed`) | `TA notes`.
     - **Sort order:** Lesson order.

### Atomic Rows and Direct Imperative Solutions
- **Split every distinct actionable fix into its own row** across both `ID review` and `TA check` unless two items genuinely must be changed together. (For example, a paragraph containing a `"case study"` framing issue, an informal `"cram"` localization issue, and a visual `"spot"` accessibility issue must become 3 separate rows with their own exact sub-categories.)
- Keep repeated instances of the **exact same single rule** within one lesson (such as all missing hyphens or all `"via"` occurrences in a lesson) grouped in 1 row.
- **Direct imperative solutions:** In Google Sheets, omit `"Consider"` from `Suggested solution` and open every solution directly with a clear imperative action verb (for example, `"Replace 'cram' with 'place'"`, `"Update Row 16..."`, `"Rename the heading..."`).

### CLS ID Hub WCAG AAA Styling (Zero Light Grey)
- **Ban all light grey fills and muted grey text** (`#f8f9fc`, `#eff2f7`, `#f1f3f4`, `#5f6368`, `#80868b`, `#dadce0`). Every foreground/background text pair must meet **WCAG AAA (>= 7.0:1)** (never below WCAG AA 4.5:1):
  - **Banner & Headers:** Rows 1 to 4 frozen (`hideGridlines: true`), Row 1 pure `#ffffff` title bar (`Google Sans` 13pt bold `#1f1f24` + `#162d6b` right meta), Row 2 live `COUNTA`/`COUNTIF` KPI chips, Row 3 thin `#ffffff` spacer, Row 4 deep Google Cloud Blue `#1a43b8` header bar with `#ffffff` bold text (8.3:1 AAA) and `setBasicFilter` enabled.
  - **Table Rows:** Pure `#ffffff` rows with `#1f1f24` body text (16.4:1 AAA), `#162d6b` location text (13.0:1 AAA), `#1a43b8` underlined native links (8.3:1 AAA), crisp `#b8cce8` cell borders, and `#1a43b8` `SOLID_MEDIUM` top dividers between lessons.
  - **AAA Dropdown Pills (`ONE_OF_LIST` with `showCustomUi: true` + `TEXT_EQ` conditional formatting):**
    - `P0` / `Confirmed`: `#8c1414` on `#fde8e8` (8.0:1 AAA)
    - `P1` / `Needs TA check`: `#6b3400` on `#fef3c7` (8.9:1 AAA)
    - `P2` / `In progress` / `Check`: `#122c7a` on `#dbeafe` (10.3:1 AAA)
    - `Writing`: `#173da6` on `#e8f0fe` (8.1:1 AAA)
    - `Images` / `Resolved` / `Fixed`: `#0b5225` on `#dcfce7` (8.5:1 AAA)
    - `Component`: `#4c1d95` on `#f3e8ff` (9.3:1 AAA)
    - `Technical`: `#0f4c45` on `#ccfbf1` (8.7:1 AAA)
    - `Open`: `#7c2d12` on `#fff3e0` (8.5:1 AAA)
    - `Next revision` / `Not an issue`: `#1e1b4b` on `#e0e7ff` (13.0:1 AAA)
- Verify every generated Sheet with `gsheets readonly read` (KPI formulas), `gsheets readonly read-links --json` (100% clickable URLs), and `gsheets readonly export --format png|pdf` visual inspection.

## 7. CLS ID Hub Peer Review Studio Workflow (Live Fix & Verification)

When reviewing and resolving findings inside **CLS ID Hub** (`http://127.0.0.1:8780/`, data in `reviews/peer_reviews/<COURSE>.json`):

1. **Deduplicate before adding:** Always inspect existing `Open`, `Resolved`, `Fixed`, `Needs TA check`, `Cut`, and `Not an issue` rows in `reviews/peer_reviews/<COURSE>.json` before logging new findings via `peer_review_engine.mutate_finding(course_code, "add", page_slug, payload)`.
2. **Single-slot Hub Undo discipline:** Before editing any lesson HTML file on the target Desk worktree, call `peer_review_engine.snapshot_before_jetski_edit(course_code, page_slug, finding_ids)`. Always finish `peer_review_engine.mark_findings_applied_by_jetski(course_code, page_slug, finding_ids, note="...")` for that page before taking a new snapshot on the same page.
3. **Never edit inside shell blocks:** Keep course-wide CSS overrides in `<style id="course-component-standards">` and page-specific tweaks in `<style id="lesson-<n>-ui-overrides">` or post-shell `<script>` blocks. Never touch `LESSON SHELL CSS/JS START/END`.
4. **Verify live in headless Chrome and Studio highlights:** After edits or new finding imports, run `python3 /usr/local/google/home/jafitzgerald/course-review-app/verify_peer_highlights.py <COURSE_CODE>` (outside sandbox) and visually inspect full-viewport (`fromSurface: true`) screenshots via `read_file` across light, dark, and mobile (`390px`) viewports.
5. **Sync tracker:** Log meaningful progress in `reviews/work_tracker.json` via `work_tracker.py` and keep the linked Peer Review Google Sheet synced when requested.
