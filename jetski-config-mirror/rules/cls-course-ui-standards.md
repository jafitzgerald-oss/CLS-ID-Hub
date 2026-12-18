# CLS HTML5 Course Reader UI & Component Standards

Apply these settled Google Cloud Learning Services (CLS) HTML5 Reader UI, typography, card, illustration, and diagram standards whenever authoring, editing, or peer-reviewing standalone course HTML pages (`course_content/<COURSE-CODE>/`). Put shared course-wide overrides in `<style id="course-component-standards">` and page-specific overrides in `<style id="lesson-<n>-ui-overrides">` or post-shell `<script>` blocks; never edit inside `LESSON SHELL CSS START/END` or `LESSON SHELL JS START/END`.

## 1. Typography, Fonts, and Code Chrome

- **Font families:** Use `Google Sans Flex` for headings and UI labels, `Google Sans Text` for body prose, and **`Google Sans Code`** (loaded via Google Fonts `<link>` in `<head>`, overriding `--font-mono`) for all code blocks, inline code, and monospace SVG labels (replaces `JetBrains Mono`).
- **15.5px minimum Reader floor:** Every visible non-code HTML text element in Reader Mode (UI labels, pills, badges, captions, subtitles, counters, table headers, interactive instructions, scenario toggle buttons) must render at **at least `15.5px`** (`--fs-ui: 0.96875rem`, `--fs-badge: 0.96875rem`). Fixed SVG labels, citation superscripts, and hotspot pin numbers are exempt.
- **16.5px explanatory detail boxes:** Keep all explanatory prose cards and detail panels at **`16.5px` (`var(--fs-body)`)**, including `.code-walkthrough-card`, `.code-ref-card`, `.agent-tools-box`, `.agent-boundary-box`, `.sequence-sticky-summary`, and `.scenario-impact-list`.
- **Preserve original code-block chrome:** Do **not** enlarge `<pre class="code-block">` (`13.5px`) or `.code-container` chrome (`.code-lang-tag`, `.copy-btn`, `.code-tooltip-hint`, code tooltips, and drawer controls keep their original shell font sizes).
- **Proportional inline code & pill-less heading code:** Size inline code proportionally (`0.86em` in body copy, `0.92em` in headings and FAQ questions) instead of hardcoded `11px` `.kbd-micro`. Strip background fill, border, and horizontal pill padding from inline `<code>` inside headings (`h1` to `h6`), tab buttons (`[role="tab"]`), table headers (`th`), and FAQ question headings (`.faq-q`).

## 2. Surfaces, Pills, and Button Hierarchy

- **White surface standard for inline-code cards:** Any card, callout, admonition, scenario panel, or `.faq-a` box containing inline `<code>` renders on pure white (`#ffffff` in light mode, `var(--bg-card)` in dark mode, `background-image: none`) with a crisp `1px` semantic border (never thick `4px` left stripes).
- **Sentence-case sans-serif UI badges:** Neutralize forced `text-transform: uppercase` across all UI pills, badges, counters, and labels, and render them in `Google Sans Flex` (never monospace). **Only `.faq-badge` (`FAQ`) stays uppercase.** Normalize dynamic JS counters (such as `Step 1 of 6` or `All 5 stages`) in HTML and via a post-shell `MutationObserver` when shell JS updates them.
- **Clickable button color hierarchy:**
  - **Primary actions** (`Next step`, active toggle): solid CLS Blue 700 (`#1967d2` fill, `#ffffff` text).
  - **Secondary actions** (stepper `Expand all` / `Display all` / `Start over`, diagram `Prev` / `Overview`): Blue 50 tonal (`#e8f0fe` fill, `#aecbfa` border, `#174ea6` text; dark mode translucent blue).
  - **Diagram Expand button (`.diagram-expand-btn`):** Keep its **original neutral shell color** (`var(--bg-secondary)` fill, `1px` `var(--border-subtle)` border, `var(--text-primary)` text at rest; blue hover with readable `#8ab4f8` border and text in dark mode) at `15.5px`.

## 3. Standard Card Patterns

- **FAQ cards (`.faq-card`):**
  - Place the `18px` `.collapsible-card-chevron` at top-left directly before the outlined-icon `FAQ` badge (`6px` uniform pill spacing). Omit `Q:` and `A:` prefixes and omit separate bottom `Reveal answer` buttons.
  - Move `20px 24px` outer padding from `.faq-card` (`padding: 0; overflow: hidden;`) onto `<summary class="faq-disclosure-summary">` (with `padding-bottom: 14px` when `[open]`, and `.faq-a { margin: 0 24px 20px 24px; padding: 14px 16px; }`) so 100% of each collapsed FAQ card is clickable edge-to-edge while open answer text stays selectable.
  - Hover and keyboard `:focus-visible` state: keep pure white / `var(--bg-card)` background (**no blue background fill**), apply a crisp `1px` blue border (`#1967d2` light / `#8ab4f8` dark), subtle shadow, blue chevron, and blue question text (`#174ea6` light / `#8ab4f8` dark), with no vertical jump.
- **Learning objectives / Learning outcomes cards:**
  - Blue header icon badge (`#e8f0fe` / `#1967d2`) with `18px` full circle-checkmark SVG, uniform blue `28px` numbered circles aligned flush left (`0px` delta) with the header icon and top-aligned to each objective, transparent borderless rows with no divider lines, count pills hidden when `[open]`, and a `320px` right-hand split illustration (`project-management-01.webp`, hidden below `780px` and in Stage Mode).
- **Before you begin cards:**
  - Always title the card `Before you begin` (never `To know before you begin`), hide the count pill when `[open]`, set `.principle-name` `<h3>` titles to `16.5px`, remove all numbered circles, use pure white (`#ffffff` light / `var(--bg-card)` dark) item cards with a uniform `1px` border, and **remove hover states** (non-interactive cards must not look clickable).

## 4. Layout, Illustrations, Comparison Boards, and Diagrams

- **Beside-text spot illustrations (`.section-intro-split`):**
  - Place section spot illustrations **below** their `<h2>` heading beside the intro paragraph (never above the heading).
  - Top-align (`align-items: start`, `margin-top: 0` on the first text child) with a uniform **`220px` right image column and `28px` gap** across all lessons.
  - Trim excessive top and bottom whitespace on beside-text PNG/WebP artwork (keeping a ~`12px` vertical margin to preserve soft shadows) so text and art align cleanly at the top edge.
- **Training scenario cards (`#scenario-with-without`):**
  - Place `threat-deflect.webp` **inside** `.scenario-card-header` below `.scenario-title` beside `.scenario-lead` in the same `220px` top-aligned `.section-intro-split` (always declaring both `data-src-without` and `data-src-with` plus matching `data-alt-without` and `data-alt-with`).
  - Collapse nested boxes into **1 clean outer frame** with borderless inner `.scenario-card`, `.scenario-prompt-callout`, `.scenario-impact-box`, and a top hairline divider on `.scenario-slider-box`.
- **Comparison boards (`.product-comparison-board`):**
  - Set the left dimension-label track to at least **`180px`** (2-card) or **`164px`** (3-card) in `Google Sans Flex` `15.5px` bold (never monospace corner labels), and stack 3-card boards at `<= 960px` so labels never overlap adjacent cards.
- **Interactive SVGs and labeled graphics:**
  - Always declare explicit intrinsic `width` and `height` attributes on `<svg>` roots and `<img>` tags loading external SVGs so Chrome renders full-bleed aspect ratios reliably.
  - Enlarge `#diagramExpandModal` (`max-width: 1180px`, `max-height: 62vh` graphic stage), remove decorative `4px` left stripes on `.lg-hotspot-panel`, and set `.lg-panel-title` to at least `17.5px`.
  - Always verify SVG rendering in real headless Chrome (never rely on ImageMagick SVG rasterization).
- **Spacing, headings, and dividers:**
  - Add `margin-bottom: 24px` below `.code-references-under-block`.
  - Remove outline letter prefixes (`a.`, `b.`, `c.`) from `h3.stage-subsection-header`.
  - Place `.ln-hr` dividers between major sections in numbered lessons only (omit on Course introduction and Course summary).
