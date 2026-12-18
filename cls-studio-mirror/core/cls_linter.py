"""Live CLS Style Guide, Authoring Gate, and Reader UI Standards Linter."""

from __future__ import annotations

import html as html_lib
import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

CONTENT_START_MARKER = "<!-- ==================== LESSON CONTENT START ==================== -->"
CONTENT_END_MARKER = "<!-- ==================== LESSON CONTENT END ==================== -->"
CSS_START_MARKER = "<!-- ==================== LESSON SHELL CSS START ==================== -->"
CSS_END_MARKER = "<!-- ==================== LESSON SHELL CSS END ==================== -->"
JS_START_MARKER = "<!-- ==================== LESSON SHELL JS START ==================== -->"
JS_END_MARKER = "<!-- ==================== LESSON SHELL JS END ==================== -->"


class _MainTextExtractor(HTMLParser):
    """Extract structured headings, images, code blocks, and visible prose from <main>."""

    def __init__(self) -> None:
        super().__init__()
        self.skip_depth = 0
        self.in_heading: str | None = None
        self.heading_buf: list[str] = []
        self.headings: list[dict[str, Any]] = []
        self.in_pre = False
        self.pre_buf: list[str] = []
        self.code_blocks: list[str] = []
        self.images: list[dict[str, str]] = []
        self.text_chunks: list[str] = []
        self.current_section_id = ""
        self.current_section_title = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        d = {k: (v or "") for k, v in attrs}
        if tag in {"script", "style", "svg"}:
            self.skip_depth += 1
            return
        if self.skip_depth > 0:
            return
        if tag == "section" and d.get("id"):
            self.current_section_id = d["id"]
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.in_heading = tag
            self.heading_buf = []
        if tag == "pre":
            self.in_pre = True
            self.pre_buf = []
        if tag == "img":
            self.images.append(
                {
                    "src": d.get("src", ""),
                    "alt": d.get("alt", ""),
                    "data_src_with": d.get("data-src-with", ""),
                    "data_src_without": d.get("data-src-without", ""),
                    "data_alt_with": d.get("data-alt-with", ""),
                    "data_alt_without": d.get("data-alt-without", ""),
                    "section": self.current_section_id or "main",
                }
            )

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "svg"}:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth > 0:
            return
        if self.in_heading == tag:
            text = re.sub(r"\s+", " ", "".join(self.heading_buf)).strip()
            level = int(tag[1])
            if level in {1, 2} and text:
                self.current_section_title = text
            self.headings.append(
                {
                    "tag": tag,
                    "level": level,
                    "text": text,
                    "section": self.current_section_id or "main",
                }
            )
            self.in_heading = None
            self.heading_buf = []
        if tag == "pre" and self.in_pre:
            self.code_blocks.append("".join(self.pre_buf))
            self.in_pre = False
            self.pre_buf = []

    def handle_data(self, data: str) -> None:
        if self.skip_depth > 0:
            return
        if self.in_heading:
            self.heading_buf.append(data)
        if self.in_pre:
            self.pre_buf.append(data)
        else:
            cleaned = data.strip()
            if cleaned:
                self.text_chunks.append(cleaned)


def extract_main_html(full_html: str) -> str:
    m = re.search(r"<main\b[^>]*>(.*?)</main>", full_html, re.S | re.I)
    return m.group(1) if m else full_html


def lint_html_content(
    full_html: str,
    *,
    course_dir: Path | None = None,
    filename: str = "",
) -> dict[str, Any]:
    """Run deterministic CLS Writing, Graphics/UX, and Shell Integrity checks."""
    issues: list[dict[str, Any]] = []

    def add_issue(
        *,
        lens: str,
        priority: str,
        category: str,
        location: str,
        anchor_text: str,
        issue: str,
        recommendation: str,
        autofix_code: str = "",
    ) -> None:
        issues.append(
            {
                "lens": lens,
                "priority": priority,
                "category": category,
                "location": location,
                "anchor_text": anchor_text[:140],
                "issue": issue,
                "recommendation": recommendation,
                "autofix_code": autofix_code,
            }
        )

    # 1. Shell landmark integrity
    for label, marker in (
        ("LESSON CONTENT START", CONTENT_START_MARKER),
        ("LESSON CONTENT END", CONTENT_END_MARKER),
    ):
        if marker not in full_html:
            add_issue(
                lens="graphics_ux",
                priority="P0",
                category="Component",
                location="HTML shell",
                anchor_text="",
                issue=f"Missing required shell landmark comment ({label}).",
                recommendation="Preserve the canonical LESSON CONTENT landmark boundaries so shell CSS and JS remain intact.",
            )

    # 2. Google Sans Code font check (if code blocks exist)
    main_html = extract_main_html(full_html)
    if "<code" in main_html and "Google+Sans+Code" not in full_html and "Google Sans Code" not in full_html:
        add_issue(
            lens="graphics_ux",
            priority="P1",
            category="Component",
            location="Page head & code blocks",
            anchor_text="",
            issue="Page contains code elements without loading the Google Sans Code font stylesheet.",
            recommendation="Include Google Sans Code in the page head and set --font-mono to Google Sans Code.",
            autofix_code="add_google_sans_code",
        )

    parser = _MainTextExtractor()
    parser.feed(main_html)
    plain_text = "\n".join(parser.text_chunks)

    # 3. Em dashes anywhere in visible <main> content (including entities)
    em_matches = list(re.finditer(r"(\u2014|&mdash;|&#8212;)", main_html))
    if em_matches:
        sample = ""
        m0 = em_matches[0]
        snippet = re.sub(r"<[^>]+>", " ", main_html[max(0, m0.start() - 45) : min(len(main_html), m0.end() + 45)])
        sample = re.sub(r"\s+", " ", html_lib.unescape(snippet)).strip()
        add_issue(
            lens="writing",
            priority="P0",
            category="Writing",
            location="Lesson prose",
            anchor_text=sample,
            issue=f"Found {len(em_matches)} em dash occurrence(s) inside lesson content.",
            recommendation="Replace em dashes with commas, colons, parentheses, or separate sentences.",
            autofix_code="replace_em_dashes",
        )

    # 4. Forbidden / localized-risk wording and visual verbs
    pattern_checks = [
        (
            "writing",
            "P0",
            "Writing",
            r"\b(Show all)\b",
            "Interactive control uses visual verb 'Show all'.",
            "Replace 'Show all' with 'Display all' or 'Expand all' for non-visual accessibility.",
            "fix_show_all",
        ),
        (
            "writing",
            "P0",
            "Writing",
            r"\b(chatty)\b",
            "Colloquial phrasing ('chatty') does not localize cleanly.",
            "Replace 'chatty' with a plain technical description such as 'high-chatter' or 'multi-call'.",
            "",
        ),
        (
            "writing",
            "P0",
            "Writing",
            r"\b(blindly)\b",
            "Ableist adverb 'blindly' appears in learner prose.",
            "Replace 'blindly' with 'automatically' or 'without verification'.",
            "fix_blindly",
        ),
        (
            "technical",
            "P0",
            "Technical",
            r"\bCustomer Engagement Suite\b",
            "Legacy product name 'Customer Engagement Suite' appears in lesson prose.",
            "Use 'Customer Experience Agent Studio' on first course mention and 'CX Agent Studio' thereafter.",
            "",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\bTo know before you begin\b",
            "Prerequisite card uses legacy title 'To know before you begin'.",
            "Standardize the card title to 'Before you begin'.",
            "fix_before_you_begin_title",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\bKeep\b[^.\n]{0,40}\bin mind\b",
            "CLS-discouraged phrase 'Keep ... in mind' appears in prose.",
            "Rewrite directly using an imperative or clear takeaway statement.",
            "",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\bpitfalls?\b",
            "Idiom 'pitfall(s)' appears in prose.",
            "Replace 'pitfall(s)' with 'common mistakes' or 'failure modes'.",
            "fix_pitfalls",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\butilize[ds]?\b",
            "Formal verb 'utilize' appears in prose.",
            "Replace 'utilize' with plain-English 'use'.",
            "fix_utilize",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\brather than\b",
            "CLS-discouraged connector 'rather than' appears in prose.",
            "Replace 'rather than' with 'instead of'.",
            "fix_rather_than",
        ),
        (
            "writing",
            "P1",
            "Writing",
            r"\bdead air\b",
            "Broadcast idiom 'dead air' does not localize cleanly.",
            "Replace 'dead air' with 'awkward silence' or 'long voice pauses'.",
            "",
        ),
        (
            "writing",
            "P2",
            "Writing",
            r"\b(in the following board|walkthrough card)\b",
            "Internal component jargon appears in learner-facing text.",
            "Describe the content naturally (for example, 'in the following comparison' or 'step').",
            "",
        ),
    ]

    for lens, prio, cat, pat, msg, rec, fix_code in pattern_checks:
        matches = list(re.finditer(pat, plain_text, re.I if fix_code != "fix_show_all" else 0))
        if matches:
            m0 = matches[0]
            ctx = plain_text[max(0, m0.start() - 35) : min(len(plain_text), m0.end() + 35)].replace("\n", " ").strip()
            add_issue(
                lens=lens,
                priority=prio,
                category=cat,
                location="Lesson text",
                anchor_text=ctx,
                issue=f"{msg} ({len(matches)} match(es)).",
                recommendation=rec,
                autofix_code=fix_code,
            )

    # 5. Consistency checks: shopper vs customer, multi-turn vs multiturn
    if re.search(r"\bshopper\b", plain_text, re.I) and re.search(r"\bcustomer\b", plain_text, re.I):
        add_issue(
            lens="writing",
            priority="P1",
            category="Writing",
            location="Terminology consistency",
            anchor_text="shopper",
            issue="Lesson mixes 'shopper' and 'customer' across sections.",
            recommendation="Standardize on 'customer' across all headings, narrative copy, and scenarios.",
        )

    if re.search(r"\bmulti-turn\b", plain_text, re.I) and re.search(r"\bmultiturn\b", plain_text, re.I):
        add_issue(
            lens="writing",
            priority="P2",
            category="Writing",
            location="Terminology consistency",
            anchor_text="multiturn",
            issue="Lesson mixes 'multi-turn' and 'multiturn'.",
            recommendation="Use one consistent spelling ('multi-turn') throughout the lesson.",
            autofix_code="fix_multiturn",
        )

    # 6. Headings: outline letter prefixes (a., b., c.), heading level skips, trailing periods
    prev_level = 0
    for h in parser.headings:
        lvl = h["level"]
        txt = h["text"]
        if h["tag"] == "h3" and re.match(r"^[a-z]\.\s+", txt):
            add_issue(
                lens="graphics_ux",
                priority="P1",
                category="Component",
                location=f"Section #{h['section']}",
                anchor_text=txt,
                issue=f"Subsection heading '{txt}' includes an outline letter prefix.",
                recommendation="Remove the outline letter prefix (a., b., c.) so the heading stands cleanly on its own.",
                autofix_code="strip_h3_letter_prefixes",
            )
        if prev_level > 0 and lvl > prev_level + 1:
            add_issue(
                lens="writing",
                priority="P1",
                category="Writing",
                location=f"Section #{h['section']}",
                anchor_text=txt,
                issue=f"Heading level jumps from h{prev_level} to h{lvl} at '{txt}'.",
                recommendation=f"Nest heading levels sequentially without skipping h{prev_level + 1}.",
            )
        if lvl in {1, 2, 3} and txt.endswith(".") and not txt.endswith("..."):
            add_issue(
                lens="writing",
                priority="P2",
                category="Writing",
                location=f"Section #{h['section']}",
                anchor_text=txt,
                issue=f"Heading '{txt}' ends with a trailing period.",
                recommendation="Remove trailing periods from lesson and section headings.",
            )
        prev_level = lvl

    # 7. Image & Alt-text checks
    for img in parser.images:
        src = img["src"]
        alt = img["alt"].strip()
        if src.startswith("data:"):
            continue
        if not alt:
            add_issue(
                lens="graphics_ux",
                priority="P0",
                category="Images",
                location=f"Image in #{img['section']}",
                anchor_text=src,
                issue=f"Image '{src}' is missing descriptive alt text.",
                recommendation="Add a concise visual description under 125 characters.",
            )
        else:
            if len(alt) > 125:
                add_issue(
                    lens="graphics_ux",
                    priority="P1",
                    category="Images",
                    location=f"Image in #{img['section']}",
                    anchor_text=alt,
                    issue=f"Alt text for '{src}' is {len(alt)} characters (exceeds the 125-character limit).",
                    recommendation="Shorten the alt text to 125 characters or fewer while keeping key visual details.",
                )
            if "editorial ink" in alt.lower():
                add_issue(
                    lens="graphics_ux",
                    priority="P0",
                    category="Images",
                    location=f"Image in #{img['section']}",
                    anchor_text=alt,
                    issue=f"Leftover 'Editorial ink' alt text found on '{src}'.",
                    recommendation="Replace with an accurate description of the actual rendered graphic under 125 characters.",
                )
            if re.match(r"^(illustration|image|picture)\s+of\b", alt, re.I):
                add_issue(
                    lens="graphics_ux",
                    priority="P2",
                    category="Images",
                    location=f"Image in #{img['section']}",
                    anchor_text=alt,
                    issue=f"Alt text for '{src}' starts with redundant phrasing ('{alt[:24]}').",
                    recommendation="Start directly with what the visual depicts without 'Illustration of' or 'Image of'.",
                )
        if course_dir and src and not src.startswith(("http://", "https://", "/")):
            img_path = (course_dir / src).resolve()
            if not img_path.is_file():
                add_issue(
                    lens="graphics_ux",
                    priority="P0",
                    category="Images",
                    location=f"Image in #{img['section']}",
                    anchor_text=src,
                    issue=f"Broken local image reference: '{src}' was not found in the course folder.",
                    recommendation="Add the missing asset under reference-assets/ or update the image path.",
                )

    # 8. Code block line width (<= 70 chars target)
    long_code_lines = 0
    for block in parser.code_blocks:
        for line in block.splitlines():
            if len(line) > 74:
                long_code_lines += 1
    if long_code_lines > 0:
        add_issue(
            lens="graphics_ux",
            priority="P1",
            category="Component",
            location="Code blocks",
            anchor_text="",
            issue=f"Found {long_code_lines} code line(s) exceeding 74 characters inside <pre> blocks.",
            recommendation="Wrap long code lines to 70 characters or fewer so Stage Mode and narrow viewports never clip code.",
        )

    counts = {
        "total": len(issues),
        "P0": sum(1 for x in issues if x["priority"] == "P0"),
        "P1": sum(1 for x in issues if x["priority"] == "P1"),
        "P2": sum(1 for x in issues if x["priority"] == "P2"),
        "autofixable": sum(1 for x in issues if x.get("autofix_code")),
    }
    score = max(0, 100 - counts["P0"] * 18 - counts["P1"] * 6 - counts["P2"] * 2)
    return {
        "filename": filename,
        "score": score,
        "passed": counts["P0"] == 0,
        "counts": counts,
        "issues": issues,
    }


def apply_safe_autofix(full_html: str, autofix_code: str) -> tuple[str, int, str]:
    """Apply a deterministic, shell-safe autofix strictly inside LESSON CONTENT (or <head> font)."""
    if autofix_code == "add_google_sans_code":
        if "Google+Sans+Code" in full_html:
            return full_html, 0, "Google Sans Code is already loaded."
        link_tag = (
            '  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?'
            'family=Google+Sans+Code:ital,wght@0,400..700;1,400..700&display=swap" />\n'
        )
        updated, n = re.subn(r"(</head>)", link_tag + r"\1", full_html, count=1, flags=re.I)
        return updated, n, "Added Google Sans Code stylesheet link in <head>."

    m = re.search(
        re.escape(CONTENT_START_MARKER) + r"(.*?)" + re.escape(CONTENT_END_MARKER),
        full_html,
        re.S,
    )
    if not m:
        raise ValueError("Cannot run safe autofix because LESSON CONTENT markers are missing.")

    content = m.group(1)
    replaced = content
    count = 0
    note = ""

    if autofix_code == "replace_em_dashes":
        # Replace spaced em dashes with ", " and tight em dashes with ": " safely outside tag attributes.
        def _clean_text_node(seg: str) -> str:
            nonlocal count
            c1 = len(re.findall(r"\s*(?:\u2014|&mdash;|&#8212;)\s*", seg))
            if c1:
                count += c1
                seg = re.sub(r"\s*(?:\u2014|&mdash;|&#8212;)\s*", ", ", seg)
            return seg

        parts = re.split(r"(<[^>]+>)", content)
        replaced = "".join(p if p.startswith("<") else _clean_text_node(p) for p in parts)
        note = f"Replaced {count} em dash occurrence(s) with commas."

    elif autofix_code == "fix_before_you_begin_title":
        replaced, count = re.subn(r"To know before you begin", "Before you begin", content)
        note = f"Updated {count} card title(s) to 'Before you begin'."

    elif autofix_code == "fix_show_all":
        replaced, count = re.subn(r"\bShow all\b", "Display all", content)
        note = f"Updated {count} 'Show all' label(s) to 'Display all'."

    elif autofix_code == "fix_blindly":
        replaced, count = re.subn(r"\bblindly\b", "without verification", content)
        note = f"Replaced {count} occurrence(s) of 'blindly'."

    elif autofix_code == "fix_pitfalls":
        replaced, count = re.subn(r"\bpitfalls\b", "common mistakes", content)
        replaced, c2 = re.subn(r"\bpitfall\b", "common mistake", replaced)
        count += c2
        note = f"Replaced {count} occurrence(s) of 'pitfall(s)'."

    elif autofix_code == "fix_utilize":
        replaced, count = re.subn(r"\butilize\b", "use", content)
        replaced, c2 = re.subn(r"\butilizes\b", "uses", replaced)
        replaced, c3 = re.subn(r"\butilized\b", "used", replaced)
        count += c2 + c3
        note = f"Replaced {count} occurrence(s) of 'utilize'."

    elif autofix_code == "fix_rather_than":
        replaced, count = re.subn(r"\brather than\b", "instead of", content)
        note = f"Replaced {count} occurrence(s) of 'rather than' with 'instead of'."

    elif autofix_code == "fix_multiturn":
        replaced, count = re.subn(r"\bmultiturn\b", "multi-turn", content)
        note = f"Standardized {count} occurrence(s) to 'multi-turn'."

    elif autofix_code == "strip_h3_letter_prefixes":
        replaced, count = re.subn(
            r"(<h3\b[^>]*>\s*)[a-z]\.\s+",
            r"\1",
            content,
            flags=re.I,
        )
        note = f"Removed {count} outline letter prefix(es) from h3 headings."

    else:
        raise ValueError(f"Unknown autofix_code: {autofix_code}")

    if count == 0:
        return full_html, 0, "No matching patterns required changes."

    new_full = full_html[: m.start(1)] + replaced + full_html[m.end(1) :]
    return new_full, count, note
