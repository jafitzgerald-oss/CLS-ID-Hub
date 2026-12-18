"""Articulate Rise-style HTML5 Block Parser, Serializer, Component Library, and Swapper.

Operates directly on real Partner Enablement standalone HTML5 files while
keeping LESSON SHELL CSS and LESSON SHELL JS 100% untouched.
"""

from __future__ import annotations

import html as html_lib
import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from core import config, db

VOID_ELEMENTS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}

COMPONENT_LIBRARY: list[dict[str, Any]] = [
    # Text & Prose
    {
        "type": "prose_slide_group",
        "group": "Text & prose",
        "name": "Prose & stage slide",
        "code": "3A",
        "description": "On-demand narrative paragraphs paired with concise 16:9 Stage slide bullets.",
        "swappable_to": ["paragraph", "admonition"],
    },
    {
        "type": "paragraph",
        "group": "Text & prose",
        "name": "Text paragraph",
        "code": "3B",
        "description": "Clean Reader Mode narrative paragraph (16.5px Google Sans Text).",
        "swappable_to": ["prose_slide_group", "admonition"],
    },
    {
        "type": "subheading",
        "group": "Text & prose",
        "name": "Subsection heading",
        "code": "3C",
        "description": "Sentence-case h3 subsection heading (never uses a./b./c. prefixes).",
        "swappable_to": [],
    },
    {
        "type": "intro_split",
        "group": "Text & prose",
        "name": "Text with side illustration",
        "code": "3D",
        "description": "Top-aligned 2-column split with a 220px right spot illustration.",
        "swappable_to": ["paragraph"],
    },
    # Structure & Lists
    {
        "type": "topic_breakdown",
        "group": "Structure & lists",
        "name": "Topic breakdown cards",
        "code": "3",
        "description": "Numbered concept cards with heading, 1-sentence lead, and labeled bullets.",
        "swappable_to": ["progressive_steps", "tabs", "comparison_board", "table", "checklist"],
    },
    {
        "type": "progressive_steps",
        "group": "Structure & lists",
        "name": "Progressive step-through",
        "code": "4F",
        "description": "Sequential stepper revealing 1 step at a time with Next step and Display all.",
        "swappable_to": ["topic_breakdown", "tabs", "checklist", "table"],
    },
    {
        "type": "checklist",
        "group": "Structure & lists",
        "name": "Production checklist",
        "code": "5F",
        "description": "Interactive checkable cards with bold action titles and plain-English details.",
        "swappable_to": ["topic_breakdown", "progressive_steps", "table"],
    },
    {
        "type": "ref_cards",
        "group": "Structure & lists",
        "name": "Reference card stack",
        "code": "5A",
        "description": "Developer-docs style bordered card stack with grouped property rows.",
        "swappable_to": ["topic_breakdown", "table", "tabs"],
    },
    # Comparisons & Tables
    {
        "type": "comparison_board",
        "group": "Comparisons & tables",
        "name": "Comparison board (2 or 3 columns)",
        "code": "5C",
        "description": "Color-coded Google Cloud comparison cards with widened 180px dimension labels.",
        "swappable_to": ["table", "tabs", "topic_breakdown"],
    },
    {
        "type": "table",
        "group": "Comparisons & tables",
        "name": "Structured reference table",
        "code": "5E",
        "description": "Multi-column Google Cloud table for scanning dimensions side by side.",
        "swappable_to": ["comparison_board", "tabs", "topic_breakdown", "progressive_steps"],
    },
    {
        "type": "tabs",
        "group": "Comparisons & tables",
        "name": "Horizontal tabs",
        "code": "5H",
        "description": "Compact Material 3 horizontal tab switcher for 2 to 5 sibling concepts.",
        "swappable_to": ["topic_breakdown", "progressive_steps", "comparison_board", "table"],
    },
    # Interactive & Callouts
    {
        "type": "admonition",
        "group": "Interactive & callouts",
        "name": "Callout (Note / Tip / Warning)",
        "code": "4",
        "description": "Clean semantic 1px-bordered callout with Stage takeaway excerpt.",
        "swappable_to": ["paragraph", "faq"],
    },
    {
        "type": "faq",
        "group": "Interactive & callouts",
        "name": "Collapsible FAQ card",
        "code": "5G",
        "description": "Edge-to-edge clickable question-first card with top-left chevron and FAQ badge.",
        "swappable_to": ["admonition"],
    },
    # Knowledge Checks & Code
    {
        "type": "knowledge_check_mc",
        "group": "Knowledge checks & code",
        "name": "Inline knowledge check (MCQ)",
        "code": "6A",
        "description": "Interactive multiple-choice question aligned to lesson objectives with feedback.",
        "swappable_to": [],
    },
    {
        "type": "code_block",
        "group": "Knowledge checks & code",
        "name": "Code snippet (Google Sans Code)",
        "code": "7A",
        "description": "Copyable code block kept under 70 characters per line with clean shell chrome.",
        "swappable_to": [],
    },
    {
        "type": "training_scenario",
        "group": "Knowledge checks & code",
        "name": "Without vs. With scenario",
        "code": "2",
        "description": "Single-frame interactive OFF/ON grounding scenario contrasting failure vs. fix.",
        "swappable_to": [],
    },
]


def _line_offsets(text: str) -> list[int]:
    offsets = [0]
    for line in text.splitlines(keepends=True):
        offsets.append(offsets[-1] + len(line))
    return offsets


class _ChildSliceParser(HTMLParser):
    """Find exact (start, end, tag, attrs) slices of direct child elements of an HTML snippet."""

    def __init__(self, source: str) -> None:
        super().__init__(convert_charrefs=False)
        self.source = source
        self.line_starts = _line_offsets(source)
        self.depth = 0
        self.current: dict[str, Any] | None = None
        self.children: list[dict[str, Any]] = []

    def _offset(self) -> int:
        line, col = self.getpos()
        idx = line - 1
        base = self.line_starts[idx] if 0 <= idx < len(self.line_starts) else len(self.source)
        return base + col

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        pos = self._offset()
        t = tag.lower()
        if self.depth == 0:
            raw_tag = self.get_starttag_text() or ""
            item = {
                "tag": t,
                "attrs": {k: (v or "") for k, v in attrs},
                "start": pos,
                "end": pos + len(raw_tag),
            }
            if t in VOID_ELEMENTS:
                self.children.append(item)
                return
            self.current = item
        if t not in VOID_ELEMENTS:
            self.depth += 1

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        pos = self._offset()
        raw_tag = self.get_starttag_text() or ""
        if self.depth == 0:
            self.children.append(
                {
                    "tag": tag.lower(),
                    "attrs": {k: (v or "") for k, v in attrs},
                    "start": pos,
                    "end": pos + len(raw_tag),
                }
            )

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in VOID_ELEMENTS:
            return
        if self.depth > 0:
            self.depth -= 1
            if self.depth == 0 and self.current is not None:
                pos = self._offset()
                close_end = self.source.find(">", pos)
                self.current["end"] = (close_end + 1) if close_end != -1 else pos
                self.children.append(self.current)
                self.current = None


def parse_direct_children(fragment: str) -> list[dict[str, Any]]:
    parser = _ChildSliceParser(fragment)
    parser.feed(fragment)
    for item in parser.children:
        item["html"] = fragment[item["start"] : item["end"]]
    return parser.children


def _strip_tags(snippet: str) -> str:
    no_scripts = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", snippet, flags=re.S | re.I)
    txt = re.sub(r"<[^>]+>", " ", no_scripts)
    return re.sub(r"\s+", " ", html_lib.unescape(txt)).strip()


def sanitize_inline_rich_html(raw: str) -> str:
    """Keep clean CLS inline formatting tags while removing scripts, handlers, and editor artifacts."""
    cleaned = str(raw or "")
    cleaned = re.sub(r"<(script|style|iframe|object|embed)\b[^>]*>.*?</\1>", "", cleaned, flags=re.S | re.I)
    cleaned = re.sub(r'\s+on[a-z]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", cleaned, flags=re.I)
    cleaned = re.sub(r'\s+contenteditable\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", cleaned, flags=re.I)
    cleaned = re.sub(r'\s+spellcheck\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", cleaned, flags=re.I)
    cleaned = re.sub(r'\s+data-cls-editable\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", cleaned, flags=re.I)
    cleaned = re.sub(r'\s+style\s*=\s*(?:"[^"]*"|\'[^\']*\')', "", cleaned, flags=re.I)
    cleaned = re.sub(r"\bjavascript:", "", cleaned, flags=re.I)
    # Normalize <b>/<i> produced by execCommand to semantic <strong>/<em>
    cleaned = re.sub(r"<(/?)b\b([^>]*)>", r"<\1strong\2>", cleaned, flags=re.I)
    cleaned = re.sub(r"<(/?)i\b([^>]*)>", r"<\1em\2>", cleaned, flags=re.I)
    return cleaned.strip()


def clean_main_editor_artifacts(main_html: str) -> str:
    """Strip temporary inline-WYSIWYG attributes and highlight classes before saving <main>."""
    out = re.sub(r'\s+contenteditable\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", main_html, flags=re.I)
    out = re.sub(r'\s+spellcheck\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", out, flags=re.I)
    out = re.sub(r'\s+data-cls-editable\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", out, flags=re.I)
    out = re.sub(r"\bcls-studio-(?:anchor-hit|editable|editing)\b", "", out)
    out = re.sub(r'\s+class="\s*"', "", out)
    out = re.sub(r'\s+style="\s*"', "", out)
    # Normalize <b>/<i> from contenteditable to semantic <strong>/<em>
    out = re.sub(r"<(/?)b>", r"<\1strong>", out, flags=re.I)
    out = re.sub(r"<(/?)i>", r"<\1em>", out, flags=re.I)
    return out


def _inner_html(element_html: str) -> str:
    m = re.match(r"^<[a-zA-Z0-9:-]+(?:\s[^>]*)?>(.*)</[a-zA-Z0-9:-]+\s*>$", element_html.strip(), re.S)
    return m.group(1) if m else element_html


def _first_match_text(snippet: str, pattern: str) -> str:
    m = re.search(pattern, snippet, re.S | re.I)
    return _strip_tags(m.group(1)) if m else ""


def _slugify_id(text: str, fallback: str = "section") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:48] or fallback


def detect_block_type(tag: str, attrs: dict[str, str], raw_html: str) -> str:
    cls = set(attrs.get("class", "").split())
    eid = attrs.get("id", "")
    if tag == "hr":
        return "divider"
    if tag == "section":
        if "lesson-hero" in cls or eid == "overview":
            return "hero"
        if "objectives-section" in cls or eid == "learning-objectives":
            return "learning_objectives"
        if "first-principles-card" in cls or eid in {"to-know-before-you-begin", "before-you-begin"}:
            return "before_you_begin"
        if "training-scenario-section" in cls or "scenario-card" in raw_html:
            return "training_scenario"
        if eid == "summary-takeaways" or "summary-pill-item" in raw_html:
            return "summary_takeaways"
        if "references-section" in cls or eid == "references":
            return "references"
        return "lesson_section"

    if "stage-section-header" in cls:
        return "section_header"
    if "section-intro-split" in cls:
        return "intro_split"
    if "prose-slide-group" in cls:
        return "prose_slide_group"
    if "topic-breakdown-list" in cls:
        return "topic_breakdown"
    if "progressive-steps-card" in cls:
        return "progressive_steps"
    if "product-comparison-board" in cls:
        return "comparison_board"
    if "comparison-table-wrapper" in cls or tag == "table":
        return "table"
    if "lesson-tabs-card" in cls:
        return "tabs"
    if "gdoc-ref-stack" in cls:
        return "ref_cards"
    if "admonition" in cls:
        return "admonition"
    if "faq-card" in cls:
        return "faq"
    if "checklist-card-stack" in cls:
        return "checklist"
    if "kc-choice-card" in cls:
        return "knowledge_check_mc"
    if "code-container" in cls:
        return "code_block"
    if "code-walkthrough-card" in cls or "code-walkthrough-list" in cls:
        return "code_walkthrough"
    if "code-references-under-block" in cls:
        return "code_references"
    if "diagram-container" in cls or "oauth-flow-container" in cls or "scrollable-sequence-diagram" in cls or "agent-pipeline-section" in cls:
        return "diagram"
    if tag == "figure" or "spot-illustration" in cls:
        return "spot_illustration"
    if tag == "h3":
        return "subheading"
    if tag == "p":
        return "paragraph"
    if tag in {"ul", "ol"}:
        return "list"
    return "custom_html"


def extract_block_fields(block_type: str, attrs: dict[str, str], raw_html: str) -> dict[str, Any]:
    """Extract structured Rise-editable fields from canonical Partner Enablement HTML."""
    fields: dict[str, Any] = {"id": attrs.get("id", "")}

    if block_type == "hero":
        fields["title"] = _first_match_text(raw_html, r"<h1\b[^>]*>(.*?)</h1>")
        paras = [
            _strip_tags(m.group(1))
            for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", raw_html, re.S | re.I)
            if _strip_tags(m.group(1))
        ]
        fields["overview"] = "\n\n".join(paras)
        m_img = re.search(r'data-stage-image="([^"]*)"', raw_html)
        fields["stage_image"] = m_img.group(1) if m_img else ""

    elif block_type == "learning_objectives":
        fields["title"] = _first_match_text(raw_html, r'class="[^"]*collapsible-card-title[^"]*"[^>]*>(.*?)</') or "Learning objectives"
        items = [
            _strip_tags(m.group(1))
            for m in re.finditer(r'class="[^"]*objective-text[^"]*"[^>]*>(.*?)</(?:span|div|p)>', raw_html, re.S | re.I)
        ]
        if not items:
            items = [_strip_tags(m.group(1)) for m in re.finditer(r"<li\b[^>]*>(.*?)</li>", raw_html, re.S | re.I)]
        fields["items"] = [x for x in items if x]

    elif block_type == "before_you_begin":
        fields["title"] = _first_match_text(raw_html, r'class="[^"]*collapsible-card-title[^"]*"[^>]*>(.*?)</') or "Before you begin"
        items = []
        for m in re.finditer(r'<li\b[^>]*class="[^"]*principle-item[^"]*"[^>]*>(.*?)</li>', raw_html, re.S | re.I):
            chunk = m.group(1)
            name = _first_match_text(chunk, r'class="[^"]*principle-name[^"]*"[^>]*>(.*?)</') or _first_match_text(chunk, r"<h3\b[^>]*>(.*?)</h3>")
            detail = _first_match_text(chunk, r'class="[^"]*principle-desc[^"]*"[^>]*>(.*?)</') or _first_match_text(chunk, r"<p\b[^>]*>(.*?)</p>")
            items.append({"title": name, "detail": detail})
        fields["items"] = items

    elif block_type == "section_header":
        fields["heading"] = _first_match_text(raw_html, r"<h2\b[^>]*>(.*?)</h2>")
        m_img = re.search(r'data-stage-image="([^"]*)"', raw_html)
        fields["stage_image"] = m_img.group(1) if m_img else ""

    elif block_type == "subheading":
        fields["heading"] = _strip_tags(raw_html)

    elif block_type == "paragraph":
        fields["text"] = _strip_tags(raw_html)
        fields["rich_html"] = sanitize_inline_rich_html(_inner_html(raw_html))

    elif block_type == "intro_split":
        paras = [_strip_tags(m.group(1)) for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", raw_html, re.S | re.I)]
        fields["text"] = "\n\n".join(p for p in paras if p)
        copy_m = re.search(r'class="[^"]*section-intro-copy[^"]*"[^>]*>(.*?)</div>', raw_html, re.S | re.I)
        fields["rich_html"] = sanitize_inline_rich_html(copy_m.group(1)) if copy_m else ""
        m_src = re.search(r'<img\b[^>]*src="([^"]*)"', raw_html, re.I)
        m_alt = re.search(r'<img\b[^>]*alt="([^"]*)"', raw_html, re.I)
        fields["image_src"] = m_src.group(1) if m_src else ""
        fields["image_alt"] = html_lib.unescape(m_alt.group(1)) if m_alt else ""

    elif block_type == "prose_slide_group":
        reader_m = re.search(r'class="[^"]*prose-reader-body[^"]*"[^>]*>(.*?)</div>', raw_html, re.S | re.I)
        reader_chunk = reader_m.group(1) if reader_m else raw_html
        paras = [_strip_tags(m.group(1)) for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", reader_chunk, re.S | re.I)]
        fields["reader_text"] = "\n\n".join(p for p in paras if p)
        fields["rich_html"] = sanitize_inline_rich_html(reader_chunk)
        fields["stage_title"] = _first_match_text(raw_html, r'class="[^"]*prose-stage-title[^"]*"[^>]*>(.*?)</')
        stage_m = re.search(r'class="[^"]*prose-stage-bullets[^"]*"[^>]*>(.*?)</ul>', raw_html, re.S | re.I)
        bullets = []
        if stage_m:
            bullets = [_strip_tags(m.group(1)) for m in re.finditer(r"<li\b[^>]*>(.*?)</li>", stage_m.group(1), re.S | re.I)]
        fields["stage_bullets"] = [b for b in bullets if b]

    elif block_type == "admonition":
        cls = attrs.get("class", "")
        variant = "note"
        for v in ("warning", "security", "tip", "note"):
            if re.search(rf"\b{v}\b", cls):
                variant = v
                break
        fields["variant"] = variant
        fields["title"] = _first_match_text(raw_html, r'class="[^"]*admonition-title[^"]*"[^>]*>(.*?)</') or variant.capitalize()
        paras = [_strip_tags(m.group(1)) for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", raw_html, re.S | re.I)]
        fields["body"] = "\n\n".join(p for p in paras if p)
        body_html = "".join(m.group(0) for m in re.finditer(r"<p\b[^>]*>.*?</p>", raw_html, re.S | re.I))
        fields["rich_html"] = sanitize_inline_rich_html(body_html)

    elif block_type == "faq":
        fields["question"] = _first_match_text(raw_html, r'class="[^"]*faq-q[^"]*"[^>]*>(.*?)</')
        ans_m = re.search(r'class="[^"]*faq-a[^"]*"[^>]*>(.*?)</div>', raw_html, re.S | re.I)
        fields["answer"] = _strip_tags(ans_m.group(1)) if ans_m else ""
        fields["rich_html"] = sanitize_inline_rich_html(ans_m.group(1)) if ans_m else ""

    elif block_type == "topic_breakdown":
        items = []
        for m in re.finditer(r'<div\b[^>]*class="[^"]*topic-breakdown-item[^"]*"[^>]*>(.*?)</div>\s*(?=<div\b[^>]*class="[^"]*topic-breakdown-item|</div|$)', raw_html, re.S | re.I):
            chunk = m.group(1)
            title = _first_match_text(chunk, r"<h4\b[^>]*>(.*?)</h4>")
            lead = _first_match_text(chunk, r'class="[^"]*topic-breakdown-lead[^"]*"[^>]*>(.*?)</p>')
            bullets = [_strip_tags(bm.group(1)) for bm in re.finditer(r"<li\b[^>]*>(.*?)</li>", chunk, re.S | re.I)]
            items.append({"title": title, "lead": lead, "bullets": [b for b in bullets if b]})
        fields["items"] = items

    elif block_type == "progressive_steps":
        fields["title"] = _first_match_text(raw_html, r"<h3\b[^>]*>(.*?)</h3>") or _first_match_text(raw_html, r"<h4\b[^>]*>(.*?)</h4>") or "Step-by-step sequence"
        steps = []
        for m in re.finditer(r'<li\b[^>]*class="[^"]*progressive-step[^"]*"[^>]*>(.*?)</li>', raw_html, re.S | re.I):
            chunk = m.group(1)
            title = _first_match_text(chunk, r"<h4\b[^>]*>(.*?)</h4>") or _first_match_text(chunk, r"<strong\b[^>]*>(.*?)</strong>")
            body = _first_match_text(chunk, r"<p\b[^>]*>(.*?)</p>") or _strip_tags(chunk)
            steps.append({"title": title, "detail": body})
        fields["items"] = steps

    elif block_type == "checklist":
        items = []
        for m in re.finditer(r"<li\b[^>]*>(.*?)</li>", raw_html, re.S | re.I):
            chunk = m.group(1)
            title = _first_match_text(chunk, r"<strong\b[^>]*>(.*?)</strong>")
            detail = _first_match_text(chunk, r'class="[^"]*checklist-bullet-detail[^"]*"[^>]*>(.*?)</p>') or _first_match_text(chunk, r"<p\b[^>]*>(.*?)</p>")
            if not title:
                title = _strip_tags(chunk)
            items.append({"title": title, "detail": detail})
        fields["items"] = items

    elif block_type == "tabs":
        labels = [_strip_tags(m.group(1)) for m in re.finditer(r'<button\b[^>]*role="tab"[^>]*>(.*?)</button>', raw_html, re.S | re.I)]
        panels = [_strip_tags(m.group(1)) for m in re.finditer(r'<div\b[^>]*role="tabpanel"[^>]*>(.*?)</div>', raw_html, re.S | re.I)]
        items = []
        for i, lbl in enumerate(labels):
            items.append({"title": lbl, "detail": panels[i] if i < len(panels) else ""})
        fields["items"] = items

    elif block_type == "table":
        headers = [_strip_tags(m.group(1)) for m in re.finditer(r"<th\b[^>]*>(.*?)</th>", raw_html, re.S | re.I)]
        rows = []
        tbody_m = re.search(r"<tbody\b[^>]*>(.*?)</tbody>", raw_html, re.S | re.I)
        body_src = tbody_m.group(1) if tbody_m else raw_html
        for tr_m in re.finditer(r"<tr\b[^>]*>(.*?)</tr>", body_src, re.S | re.I):
            cells = [_strip_tags(td.group(1)) for td in re.finditer(r"<td\b[^>]*>(.*?)</td>", tr_m.group(1), re.S | re.I)]
            if cells:
                rows.append(cells)
        fields["headers"] = headers
        fields["rows"] = rows

    elif block_type == "comparison_board":
        cols = [_strip_tags(m.group(1)) for m in re.finditer(r'class="[^"]*comparison-card-title[^"]*"[^>]*>(.*?)</', raw_html, re.S | re.I)]
        if not cols:
            cols = [_strip_tags(m.group(1)) for m in re.finditer(r"<h4\b[^>]*>(.*?)</h4>", raw_html, re.S | re.I)]
        fields["columns"] = cols
        fields["preview_note"] = f"{len(cols)} comparison column(s)"

    elif block_type == "code_block":
        fields["language"] = _first_match_text(raw_html, r'class="[^"]*code-lang-tag[^"]*"[^>]*>(.*?)</') or "python"
        m_pre = re.search(r"<pre\b[^>]*>(.*?)</pre>", raw_html, re.S | re.I)
        fields["code"] = html_lib.unescape(re.sub(r"<[^>]+>", "", m_pre.group(1))) if m_pre else ""

    elif block_type == "knowledge_check_mc":
        fields["question"] = _first_match_text(raw_html, r'class="[^"]*kc-question[^"]*"[^>]*>(.*?)</') or _first_match_text(raw_html, r"<h4\b[^>]*>(.*?)</h4>")
        opts = []
        for m in re.finditer(r'<button\b[^>]*class="[^"]*kc-option[^"]*"[^>]*>(.*?)</button>', raw_html, re.S | re.I):
            tag_open = m.group(0)
            is_correct = 'data-correct="true"' in tag_open
            fb_m = re.search(r'data-feedback="([^"]*)"', tag_open)
            opts.append(
                {
                    "text": _strip_tags(m.group(1)),
                    "correct": is_correct,
                    "feedback": html_lib.unescape(fb_m.group(1)) if fb_m else "",
                }
            )
        fields["options"] = opts

    elif block_type == "spot_illustration":
        m_src = re.search(r'<img\b[^>]*src="([^"]*)"', raw_html, re.I)
        m_alt = re.search(r'<img\b[^>]*alt="([^"]*)"', raw_html, re.I)
        fields["image_src"] = m_src.group(1) if m_src else ""
        fields["image_alt"] = html_lib.unescape(m_alt.group(1)) if m_alt else ""

    elif block_type == "summary_takeaways":
        fields["title"] = _first_match_text(raw_html, r"<h2\b[^>]*>(.*?)</h2>") or "Summary"
        items = []
        for m in re.finditer(r'class="[^"]*summary-pill-item[^"]*"[^>]*>(.*?)</li>', raw_html, re.S | re.I):
            chunk = m.group(1)
            title = _first_match_text(chunk, r"<strong\b[^>]*>(.*?)</strong>")
            detail = _strip_tags(chunk)
            if title and detail.startswith(title):
                detail = detail[len(title) :].lstrip(": ")
            items.append({"title": title, "detail": detail})
        fields["items"] = items

    return fields


def render_block_html(block_type: str, fields: dict[str, Any]) -> str:
    """Render canonical CLS HTML5 markup for a Rise block conforming to cls-course-ui-standards."""
    esc = html_lib.escape

    if block_type == "paragraph":
        rich = sanitize_inline_rich_html(str(fields.get("rich_html") or ""))
        if rich:
            if re.match(r"^<(?:p|ul|ol)\b", rich, re.I):
                return rich
            return f"<p>{rich}</p>"
        text = str(fields.get("text") or "Add clear, active-voice explanation here.").strip()
        paras = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
        return "\n".join(f"<p>{esc(p)}</p>" for p in paras)

    if block_type == "subheading":
        heading = str(fields.get("heading") or "New subsection heading").strip()
        return f'<h3 class="stage-subsection-header">{esc(heading)}</h3>'

    if block_type == "section_header":
        heading = str(fields.get("heading") or "New section heading").strip()
        img = str(fields.get("stage_image") or "").strip()
        img_attr = f' data-stage-image="{esc(img)}"' if img else ""
        return f'<div class="stage-section-header"{img_attr}>\n  <h2 class="section-title">{esc(heading)}</h2>\n</div>'

    if block_type == "intro_split":
        rich = sanitize_inline_rich_html(str(fields.get("rich_html") or ""))
        img_src = str(fields.get("image_src") or "reference-assets/illustrations/static-blueprint.webp").strip()
        img_alt = str(fields.get("image_alt") or "Architecture diagram showing components connected in sequence").strip()
        if rich:
            paras = rich if re.match(r"^<(?:p|ul|ol)\b", rich, re.I) else f"<p>{rich}</p>"
        else:
            text = str(fields.get("text") or "Introduce the core concept concisely beside the visual.").strip()
            paras = "\n    ".join(f"<p>{esc(p.strip())}</p>" for p in re.split(r"\n{2,}", text) if p.strip())
        return (
            '<div class="section-intro-split">\n'
            '  <div class="section-intro-copy">\n'
            f'    {paras}\n'
            '  </div>\n'
            '  <figure class="spot-illustration">\n'
            f'    <img src="{esc(img_src)}" alt="{esc(img_alt)}" loading="lazy" />\n'
            '  </figure>\n'
            '</div>'
        )

    if block_type == "prose_slide_group":
        rich = sanitize_inline_rich_html(str(fields.get("rich_html") or ""))
        stage_title = str(fields.get("stage_title") or "Key concept summary").strip()
        bullets = fields.get("stage_bullets") or ["Point 1: Summarize the core takeaway concisely.", "Point 2: Keep Stage slides under 45 words."]
        if rich:
            reader_paras = rich if re.match(r"^<(?:p|ul|ol)\b", rich, re.I) else f"<p>{rich}</p>"
        else:
            reader_text = str(fields.get("reader_text") or "Explain the concept clearly in active second-person prose.").strip()
            reader_paras = "\n    ".join(f"<p>{esc(p.strip())}</p>" for p in re.split(r"\n{2,}", reader_text) if p.strip())
        bullet_lis = "\n      ".join(f"<li>{esc(str(b).strip())}</li>" for b in bullets if str(b).strip())
        return (
            '<div class="prose-slide-group">\n'
            '  <div class="prose-reader-body">\n'
            f'    {reader_paras}\n'
            '  </div>\n'
            '  <div class="prose-stage-card">\n'
            f'    <h4 class="prose-stage-title">{esc(stage_title)}</h4>\n'
            '    <ul class="prose-stage-bullets">\n'
            f'      {bullet_lis}\n'
            '    </ul>\n'
            '  </div>\n'
            '</div>'
        )

    if block_type == "admonition":
        variant = str(fields.get("variant") or "note").lower()
        if variant not in {"note", "tip", "warning", "security"}:
            variant = "note"
        title = str(fields.get("title") or variant.capitalize()).strip()
        rich = sanitize_inline_rich_html(str(fields.get("rich_html") or ""))
        if rich:
            body_html = rich if re.match(r"^<(?:p|ul|ol)\b", rich, re.I) else f"<p>{rich}</p>"
        else:
            body = str(fields.get("body") or "Add a concise note or tip for learners.").strip()
            body_html = f'<p><span class="stage-excerpt">{esc(body)}</span></p>'
        return (
            f'<div class="admonition {variant}">\n'
            f'  <div class="admonition-title">{esc(title)}</div>\n'
            f'  {body_html}\n'
            '</div>'
        )

    if block_type == "faq":
        q = str(fields.get("question") or "When should you choose this pattern?").strip()
        rich = sanitize_inline_rich_html(str(fields.get("rich_html") or ""))
        if rich:
            ans_html = rich if re.match(r"^<(?:p|ul|ol)\b", rich, re.I) else f"<p>{rich}</p>"
        else:
            a = str(fields.get("answer") or "Use this pattern when you need deterministic execution and clear error handling.").strip()
            ans_html = f"<p>{esc(a)}</p>"
        return (
            '<div class="faq-card">\n'
            '  <details class="faq-disclosure">\n'
            '    <summary class="faq-disclosure-summary">\n'
            '      <svg class="collapsible-card-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">'
            '<path fill="currentColor" d="M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z"/></svg>\n'
            '      <span class="faq-badge"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">'
            '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-2.5-12.5a2.5 2.5 0 1 1 3.6 2.25c-.7.35-1.1.85-1.1 1.75v.5m0 3.5h.01"/></svg>FAQ</span>\n'
            f'      <span class="faq-q">{esc(q)}</span>\n'
            '    </summary>\n'
            f'    <div class="faq-a">{ans_html}</div>\n'
            '  </details>\n'
            '</div>'
        )

    if block_type == "topic_breakdown":
        items = fields.get("items") or [
            {"title": "First capability", "lead": "Summarize what this capability accomplishes.", "bullets": ["Scope: Define clear boundaries.", "Benefit: Reduce latency and prompt drift."]},
            {"title": "Second capability", "lead": "Explain how the second capability complements the first.", "bullets": ["Control: Enforce least-privilege IAM."]},
        ]
        blocks = []
        for idx, it in enumerate(items, 1):
            t = esc(str(it.get("title") or f"Topic {idx}").strip())
            lead = esc(str(it.get("lead") or it.get("detail") or "").strip())
            bullets = it.get("bullets") or []
            b_html = ""
            if bullets:
                lis = []
                for b in bullets:
                    s = str(b).strip()
                    if ":" in s:
                        head, rest = s.split(":", 1)
                        lis.append(f"      <li><strong>{esc(head.strip())}:</strong> {esc(rest.strip())}</li>")
                    else:
                        lis.append(f"      <li>{esc(s)}</li>")
                b_html = "    <ul class=\"topic-breakdown-bullets\">\n" + "\n".join(lis) + "\n    </ul>\n"
            lead_html = f'    <p class="topic-breakdown-lead">{lead}</p>\n' if lead else ""
            blocks.append(
                '  <div class="topic-breakdown-item">\n'
                f'    <div class="topic-breakdown-num">{idx}</div>\n'
                '    <div class="topic-breakdown-body">\n'
                f'      <h4 class="topic-breakdown-title">{t}</h4>\n'
                f'{lead_html}{b_html}'
                '    </div>\n'
                '  </div>'
            )
        return '<div class="topic-breakdown-list">\n' + "\n".join(blocks) + "\n</div>"

    if block_type == "progressive_steps":
        title = esc(str(fields.get("title") or "Execution sequence").strip())
        items = fields.get("items") or [
            {"title": "Validate input parameters", "detail": "Verify required identifiers before invoking any backend service."},
            {"title": "Execute backend request", "detail": "Call the authenticated endpoint with bounded timeouts."},
            {"title": "Return structured payload", "detail": "Return typed fields so the agent responds reliably."},
        ]
        step_id = _slugify_id(title, "steps")
        lis = []
        for idx, it in enumerate(items, 1):
            st = esc(str(it.get("title") or f"Step {idx}").strip())
            sd = esc(str(it.get("detail") or it.get("lead") or "").strip())
            active = " is-revealed" if idx == 1 else ""
            lis.append(
                f'    <li class="progressive-step{active}" data-step="{idx}">\n'
                f'      <span class="step-num">{idx}</span>\n'
                '      <div class="step-body">\n'
                f'        <h4>{st}</h4>\n'
                f'        <p>{sd}</p>\n'
                '      </div>\n'
                '    </li>'
            )
        return (
            f'<div class="progressive-steps-card" id="{step_id}" data-total-steps="{len(items)}">\n'
            '  <div class="progressive-steps-header">\n'
            f'    <h4 class="progressive-steps-title">{title}</h4>\n'
            f'    <span class="step-counter-badge">Step 1 of {len(items)}</span>\n'
            '  </div>\n'
            '  <ol class="progressive-steps-list">\n'
            + "\n".join(lis)
            + '\n  </ol>\n'
            '  <div class="progressive-steps-controls">\n'
            '    <button type="button" class="btn-step-next">Next step</button>\n'
            '    <button type="button" class="btn-step-all">Display all</button>\n'
            '    <button type="button" class="btn-step-reset">Start over</button>\n'
            '  </div>\n'
            '</div>'
        )

    if block_type == "checklist":
        items = fields.get("items") or [
            {"title": "Verify least-privilege IAM roles", "detail": "Grant only the specific permissions each tool service account requires."},
            {"title": "Validate input schemas", "detail": "Reject malformed arguments before calling external APIs."},
        ]
        lis = []
        for it in items:
            t = esc(str(it.get("title") or "Checklist action").strip())
            d = esc(str(it.get("detail") or it.get("lead") or "").strip())
            lis.append(
                '      <li>\n'
                f'        <strong>{t}</strong>\n'
                f'        <p class="checklist-bullet-detail">{d}</p>\n'
                '      </li>'
            )
        return (
            '<div class="checklist-card-stack">\n'
            '  <div class="audit-question-card checklist-card">\n'
            '    <ul class="checklist-mitigation-list">\n'
            + "\n".join(lis)
            + '\n    </ul>\n'
            '  </div>\n'
            '</div>'
        )

    if block_type == "ref_cards":
        items = fields.get("items") or [
            {"title": "Timeout budget", "detail": "Configure a 5-second per-hop limit for voice-facing tools."},
            {"title": "Error payload", "detail": "Return structured recovery hints rather than raw stack traces."},
        ]
        cards = []
        for it in items:
            t = esc(str(it.get("title") or "Property").strip())
            d = esc(str(it.get("detail") or it.get("lead") or "").strip())
            cards.append(
                '  <div class="gdoc-ref-card">\n'
                f'    <h4 class="gdoc-ref-title">{t}</h4>\n'
                f'    <p>{d}</p>\n'
                '  </div>'
            )
        return '<div class="gdoc-ref-stack">\n' + "\n".join(cards) + "\n</div>"

    if block_type == "tabs":
        items = fields.get("items") or [
            {"title": "Option 1", "detail": "Describe when to select Option 1 and its operational tradeoffs."},
            {"title": "Option 2", "detail": "Describe when to select Option 2 and its operational tradeoffs."},
        ]
        base_id = _slugify_id(str(fields.get("id") or items[0].get("title") or "tabs"), "tabs")
        btns = []
        panels = []
        for idx, it in enumerate(items):
            tid = f"{base_id}-tab-{idx + 1}"
            pid = f"{base_id}-panel-{idx + 1}"
            sel = "true" if idx == 0 else "false"
            active_cls = " active" if idx == 0 else ""
            hidden_attr = "" if idx == 0 else " hidden"
            btns.append(
                f'    <button type="button" class="lesson-tab-btn{active_cls}" role="tab" '
                f'id="{tid}" aria-selected="{sel}" aria-controls="{pid}">{esc(str(it.get("title") or f"Tab {idx + 1}"))}</button>'
            )
            panels.append(
                f'  <div class="lesson-tab-panel{active_cls}" role="tabpanel" id="{pid}" aria-labelledby="{tid}"{hidden_attr}>\n'
                f'    <p>{esc(str(it.get("detail") or it.get("lead") or ""))}</p>\n'
                '  </div>'
            )
        return (
            f'<div class="lesson-tabs-card" id="{base_id}">\n'
            '  <div class="lesson-tabs-list" role="tablist">\n'
            + "\n".join(btns)
            + '\n  </div>\n'
            + "\n".join(panels)
            + '\n</div>'
        )

    if block_type == "table":
        headers = fields.get("headers") or ["Dimension", "Option A", "Option B"]
        rows = fields.get("rows") or [
            ["Best use case", "Deterministic local logic", "Remote managed service"],
            ["Authentication", "Runtime identity", "IAM service agent"],
        ]
        ths = "".join(f"<th>{esc(str(h))}</th>" for h in headers)
        trs = []
        for r in rows:
            tds = "".join(f"<td>{esc(str(c))}</td>" for c in r)
            trs.append(f"        <tr>{tds}</tr>")
        return (
            '<div class="comparison-table-wrapper">\n'
            '  <table class="google-table">\n'
            f'    <thead><tr>{ths}</tr></thead>\n'
            '    <tbody>\n'
            + "\n".join(trs)
            + '\n    </tbody>\n'
            '  </table>\n'
            '</div>'
        )

    if block_type == "comparison_board":
        columns = fields.get("columns") or ["Direct tool call", "Controller facade"]
        rows = fields.get("rows") or [
            {"label": "Latency", "values": ["3 sequential LLM turns", "1 parallel backend hop"]},
            {"label": "Reliability", "values": ["Prompt-dependent retries", "Deterministic Python recovery"]},
        ]
        col_count = 3 if len(columns) >= 3 else 2
        grid_cls = "product-comparison-grid cols-3" if col_count == 3 else "product-comparison-grid cols-2"
        tones = ["card-blue", "card-green", "card-yellow"]
        header_cells = ['    <div class="comparison-corner-label">Dimension</div>']
        for i, col in enumerate(columns[:col_count]):
            header_cells.append(f'    <div class="comparison-card-header {tones[i]}"><h4 class="comparison-card-title">{esc(str(col))}</h4></div>')
        body_cells = []
        for row in rows:
            body_cells.append(f'    <div class="comparison-row-label">{esc(str(row.get("label") or "Criterion"))}</div>')
            vals = row.get("values") or []
            for i in range(col_count):
                val = vals[i] if i < len(vals) else ""
                body_cells.append(f'    <div class="comparison-cell">{esc(str(val))}</div>')
        return (
            '<div class="product-comparison-board">\n'
            f'  <div class="{grid_cls}">\n'
            + "\n".join(header_cells + body_cells)
            + '\n  </div>\n'
            '</div>'
        )

    if block_type == "code_block":
        lang = esc(str(fields.get("language") or "python").strip())
        code = str(fields.get("code") or 'def lookup_order(order_id: str) -> dict:\n    return {"order_id": order_id, "status": "shipped"}')
        return (
            '<div class="code-container">\n'
            '  <div class="code-header">\n'
            f'    <span class="code-lang-tag">{lang}</span>\n'
            '    <button type="button" class="copy-btn">Copy</button>\n'
            '  </div>\n'
            f'  <pre class="code-block"><code>{esc(code)}</code></pre>\n'
            '</div>'
        )

    if block_type == "knowledge_check_mc":
        q = esc(str(fields.get("question") or "Which pattern minimizes voice latency across 3 backend lookups?").strip())
        opts = fields.get("options") or [
            {"text": "Wrap all 3 lookups inside 1 asynchronous Python controller", "correct": True, "feedback": "Correct. Combining lookups into 1 controller eliminates extra model turns."},
            {"text": "Ask the model to call each endpoint across 3 separate turns", "correct": False, "feedback": "Not quite. Sequential model turns add seconds of silence."},
            {"text": "Embed raw credentials inside the system prompt", "correct": False, "feedback": "Not quite. Credentials must stay in managed runtime authentication."},
        ]
        qid = _slugify_id(q[:36], "kc")
        btns = []
        for idx, opt in enumerate(opts):
            correct = "true" if opt.get("correct") else "false"
            fb = esc(str(opt.get("feedback") or ("Correct." if opt.get("correct") else "Review the section above and try again.")))
            btns.append(
                f'    <button type="button" class="kc-option" data-option="{idx}" data-correct="{correct}" data-feedback="{fb}">'
                f'{esc(str(opt.get("text") or f"Option {idx + 1}"))}</button>'
            )
        return (
            f'<div class="kc-choice-card" id="{qid}">\n'
            '  <div class="kc-header">Knowledge check</div>\n'
            f'  <h4 class="kc-question">{q}</h4>\n'
            '  <div class="kc-options">\n'
            + "\n".join(btns)
            + '\n  </div>\n'
            '  <div class="kc-feedback" aria-live="polite"></div>\n'
            '</div>'
        )

    if block_type == "training_scenario":
        title = esc(str(fields.get("title") or "Brittle Prompt to Engineered Agent").strip())
        lead = esc(str(fields.get("lead") or "Compare what happens when a customer request runs without this control versus with it enabled.").strip())
        off_text = esc(str(fields.get("off_summary") or "Without the control, the agent chains unverified calls and exposes inconsistent state.").strip())
        on_text = esc(str(fields.get("on_summary") or "With the control enabled, deterministic validation enforces policy on every request.").strip())
        return (
            '<div class="scenario-card" id="scenario-with-without">\n'
            '  <div class="scenario-card-header">\n'
            f'    <h2 class="scenario-title">{title}</h2>\n'
            f'    <p class="scenario-lead">{lead}</p>\n'
            '  </div>\n'
            '  <div class="scenario-toggle-row">\n'
            '    <button type="button" class="scenario-toggle-btn is-active" data-state="off">Pattern off</button>\n'
            '    <button type="button" class="scenario-toggle-btn" data-state="on">Pattern on</button>\n'
            '  </div>\n'
            '  <div class="scenario-impact-box">\n'
            '    <ol class="scenario-impact-list">\n'
            f'      <li data-state="off">{off_text}</li>\n'
            f'      <li data-state="on">{on_text}</li>\n'
            '    </ol>\n'
            '  </div>\n'
            '</div>'
        )

    if block_type == "learning_objectives":
        title = esc(str(fields.get("title") or "Learning objectives").strip())
        items = fields.get("items") or ["Apply the core pattern to a production scenario."]
        lis = []
        for idx, txt in enumerate(items, 1):
            lis.append(
                '          <li class="objective-item">\n'
                f'            <span class="objective-num">{idx}</span>\n'
                f'            <span class="objective-text">{esc(str(txt).strip())}</span>\n'
                '          </li>'
            )
        return (
            '<section class="objectives-section collapsible-card-section" id="learning-objectives">\n'
            '  <details class="collapsible-card" open>\n'
            '    <summary class="collapsible-card-summary">\n'
            '      <span class="collapsible-card-icon"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">'
            '<path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z"/></svg></span>\n'
            f'      <h2 class="collapsible-card-title">{title}</h2>\n'
            f'      <span class="collapsible-card-count">{len(items)} objectives</span>\n'
            '    </summary>\n'
            '    <div class="collapsible-card-body">\n'
            '      <ol class="objectives-list">\n'
            + "\n".join(lis)
            + '\n      </ol>\n'
            '    </div>\n'
            '  </details>\n'
            '</section>'
        )

    if block_type == "before_you_begin":
        title = esc(str(fields.get("title") or "Before you begin").strip())
        items = fields.get("items") or [{"title": "Core prerequisite", "detail": "Baseline familiarity with Google Cloud IAM and HTTP APIs."}]
        lis = []
        for it in items:
            t = esc(str(it.get("title") or "Prerequisite").strip())
            d = esc(str(it.get("detail") or "").strip())
            lis.append(
                '        <li class="principle-item">\n'
                f'          <h3 class="principle-name">{t}</h3>\n'
                f'          <p class="principle-desc">{d}</p>\n'
                '        </li>'
            )
        return (
            '<section class="lesson-section first-principles-card collapsible-card-section" id="to-know-before-you-begin">\n'
            '  <details class="collapsible-card">\n'
            '    <summary class="collapsible-card-summary">\n'
            f'      <h2 class="collapsible-card-title">{title}</h2>\n'
            f'      <span class="collapsible-card-count">{len(items)} items</span>\n'
            '    </summary>\n'
            '    <div class="collapsible-card-body">\n'
            '      <ul class="principles-list">\n'
            + "\n".join(lis)
            + '\n      </ul>\n'
            '    </div>\n'
            '  </details>\n'
            '</section>'
        )

    # Fallback: raw HTML if supplied
    return str(fields.get("raw_html") or "<p>Custom HTML block</p>")


def swap_block_fields(source_type: str, target_type: str, source_fields: dict[str, Any]) -> dict[str, Any]:
    """Convert structured block fields cleanly between compatible CLS components."""
    # Normalize source items to [{title, detail, bullets}]
    items: list[dict[str, Any]] = []
    if source_fields.get("items"):
        for it in source_fields["items"]:
            if isinstance(it, dict):
                items.append(
                    {
                        "title": str(it.get("title") or "Item"),
                        "detail": str(it.get("detail") or it.get("lead") or ""),
                        "lead": str(it.get("lead") or it.get("detail") or ""),
                        "bullets": list(it.get("bullets") or []),
                    }
                )
            else:
                items.append({"title": str(it), "detail": "", "lead": "", "bullets": []})
    elif source_type == "table" and source_fields.get("rows"):
        headers = source_fields.get("headers") or []
        for r in source_fields["rows"]:
            title = r[0] if r else "Item"
            rest = [f"{headers[i] if i < len(headers) else f'Col {i + 1}'}: {r[i]}" for i in range(1, len(r))]
            items.append({"title": title, "detail": " ".join(rest), "lead": rest[0] if rest else "", "bullets": rest})
    elif source_type in {"paragraph", "prose_slide_group", "admonition"}:
        body = source_fields.get("text") or source_fields.get("reader_text") or source_fields.get("body") or ""
        title = source_fields.get("stage_title") or source_fields.get("title") or "Key note"
        items.append({"title": title, "detail": body, "lead": body, "bullets": list(source_fields.get("stage_bullets") or [])})

    if target_type == "table":
        return {
            "headers": ["Topic", "Details"],
            "rows": [[it["title"], it["detail"] or "; ".join(it["bullets"])] for it in items] or [["Item", "Details"]],
        }
    if target_type == "comparison_board":
        cols = [it["title"] for it in items[:3]] or ["Option A", "Option B"]
        return {
            "columns": cols,
            "rows": [{"label": "Summary", "values": [it["detail"] or it["lead"] for it in items[: len(cols)]]}],
        }
    if target_type == "prose_slide_group":
        text = "\n\n".join(it["detail"] or it["title"] for it in items)
        return {
            "reader_text": text,
            "stage_title": items[0]["title"] if items else "Key takeaway",
            "stage_bullets": [it["title"] for it in items[:4]],
        }
    if target_type == "paragraph":
        return {"text": "\n\n".join(it["detail"] or it["title"] for it in items)}
    if target_type == "admonition":
        return {
            "variant": "note",
            "title": items[0]["title"] if items else "Note",
            "body": items[0]["detail"] if items else "",
        }
    if target_type == "faq":
        return {
            "question": items[0]["title"] if items else "Frequently asked question",
            "answer": items[0]["detail"] if items else "",
        }
    return {
        "title": source_fields.get("title") or "Structured sequence",
        "items": items or [{"title": "Item 1", "detail": "Add detail here.", "lead": "Add detail here.", "bullets": []}],
    }


def parse_lesson_document(full_html: str, filename: str = "") -> dict[str, Any]:
    """Parse a Partner Enablement HTML5 file into Rise sections and nested blocks."""
    m_main = re.search(r"(<main\b[^>]*>)(.*?)(</main>)", full_html, re.S | re.I)
    if not m_main:
        raise ValueError("HTML file does not contain a <main> lesson container.")

    main_inner = m_main.group(2)
    top_children = parse_direct_children(main_inner)

    sections: list[dict[str, Any]] = []
    sec_index = 0
    for child in top_children:
        if child["tag"] == "hr":
            continue
        sec_type = detect_block_type(child["tag"], child["attrs"], child["html"])
        sec_id = child["attrs"].get("id") or f"sec-{sec_index + 1}"
        heading = (
            _first_match_text(child["html"], r"<h1\b[^>]*>(.*?)</h1>")
            or _first_match_text(child["html"], r"<h2\b[^>]*>(.*?)</h2>")
            or sec_id.replace("-", " ").capitalize()
        )

        # Parse inner content blocks for teaching sections; keep specialized cards editable as 1 rich block.
        blocks: list[dict[str, Any]] = []
        if sec_type == "lesson_section":
            inner_html = _inner_html(child["html"])
            inner_children = parse_direct_children(inner_html)
            for b_idx, b in enumerate(inner_children):
                btype = detect_block_type(b["tag"], b["attrs"], b["html"])
                bfields = extract_block_fields(btype, b["attrs"], b["html"])
                blocks.append(
                    {
                        "block_id": f"{sec_id}__b{b_idx}",
                        "index": b_idx,
                        "type": btype,
                        "tag": b["tag"],
                        "id": b["attrs"].get("id", ""),
                        "classes": b["attrs"].get("class", ""),
                        "preview": _strip_tags(b["html"])[:180],
                        "fields": bfields,
                        "raw_html": b["html"],
                    }
                )
        else:
            bfields = extract_block_fields(sec_type, child["attrs"], child["html"])
            blocks.append(
                {
                    "block_id": f"{sec_id}__b0",
                    "index": 0,
                    "type": sec_type,
                    "tag": child["tag"],
                    "id": sec_id,
                    "classes": child["attrs"].get("class", ""),
                    "preview": _strip_tags(child["html"])[:180],
                    "fields": bfields,
                    "raw_html": child["html"],
                }
            )

        sections.append(
            {
                "section_index": sec_index,
                "id": sec_id,
                "type": sec_type,
                "title": heading,
                "tag": child["tag"],
                "classes": child["attrs"].get("class", ""),
                "raw_html": child["html"],
                "blocks": blocks,
            }
        )
        sec_index += 1

    title_m = re.search(r"<title>(.*?)</title>", full_html, re.S | re.I)
    page_title = html_lib.unescape(title_m.group(1)).strip() if title_m else filename

    return {
        "filename": filename,
        "page_title": page_title,
        "section_count": len(sections),
        "sections": sections,
        "component_library": COMPONENT_LIBRARY,
    }


def _sync_sidebar_toc(full_html: str, sections: list[dict[str, Any]]) -> str:
    """Keep <ul class='toc-list'> links synchronized with section IDs and titles."""
    toc_m = re.search(r'(<ul\b[^>]*class="[^"]*toc-list[^"]*"[^>]*>)(.*?)(</ul>)', full_html, re.S | re.I)
    if not toc_m:
        return full_html

    items_html = []
    for sec in sections:
        sid = sec.get("id") or ""
        title = sec.get("title") or sid
        if not sid or not title:
            continue
        items_html.append(
            f'          <li><a href="#{html_lib.escape(sid)}" class="toc-link">{html_lib.escape(title)}</a></li>'
        )
    if not items_html:
        return full_html
    rebuilt = toc_m.group(1) + "\n" + "\n".join(items_html) + "\n        " + toc_m.group(3)
    return full_html[: toc_m.start()] + rebuilt + full_html[toc_m.end() :]


def rebuild_lesson_html(full_html: str, sections: list[dict[str, Any]], *, is_numbered_lesson: bool = True) -> str:
    """Serialize updated Rise sections & blocks cleanly back into <main> without touching shell CSS/JS."""
    m_main = re.search(r"(<main\b[^>]*>)(.*?)(</main>)", full_html, re.S | re.I)
    if not m_main:
        raise ValueError("HTML file does not contain a <main> lesson container.")

    rendered_sections: list[str] = []
    prev_was_teaching = False

    for sec in sections:
        sec_type = sec.get("type", "lesson_section")
        sec_id = sec.get("id") or _slugify_id(sec.get("title", "section"))
        sec_classes = sec.get("classes") or "lesson-section"
        blocks = sec.get("blocks") or []

        is_teaching = sec_type in {"lesson_section", "training_scenario"}
        if is_numbered_lesson and is_teaching and prev_was_teaching:
            rendered_sections.append('    <hr class="ln-hr" />')

        if sec_type == "lesson_section":
            inner_parts = []
            for blk in blocks:
                if blk.get("use_fields") and blk.get("fields"):
                    inner_parts.append(render_block_html(blk["type"], blk["fields"]))
                else:
                    inner_parts.append(str(blk.get("raw_html") or ""))
            sec_html = (
                f'    <section class="{html_lib.escape(sec_classes)}" id="{html_lib.escape(sec_id)}">\n'
                + "\n\n".join("      " + part.replace("\n", "\n      ") for part in inner_parts if part.strip())
                + "\n    </section>"
            )
            rendered_sections.append(sec_html)
        else:
            blk = blocks[0] if blocks else None
            if blk and blk.get("use_fields") and blk.get("fields"):
                rendered_sections.append("    " + render_block_html(sec_type, blk["fields"]).replace("\n", "\n    "))
            else:
                raw = (blk.get("raw_html") if blk else None) or sec.get("raw_html") or ""
                rendered_sections.append("    " + raw.strip())

        prev_was_teaching = is_teaching

    new_main = m_main.group(1) + "\n\n" + "\n\n".join(rendered_sections) + "\n\n  " + m_main.group(3)
    updated = full_html[: m_main.start()] + new_main + full_html[m_main.end() :]
    updated = _sync_sidebar_toc(updated, sections)
    return updated


def save_lesson_sections(
    desk_id: str,
    course_code: str,
    file_path: Path,
    sections: list[dict[str, Any]],
    *,
    summary: str = "Updated lesson blocks in Rise editor",
) -> dict[str, Any]:
    """Save edited Rise sections to disk with Desk 1 protection and automatic Undo snapshot."""
    safe_path = config.assert_writable_path(file_path)
    original_html = safe_path.read_text(encoding="utf-8")
    snap = db.save_undo_snapshot(
        desk_id=desk_id,
        course_code=course_code,
        filename=safe_path.name,
        file_path=safe_path,
        content=original_html,
        summary=summary,
    )

    is_numbered = bool(re.search(r"_\d+_", safe_path.name))
    updated_html = rebuild_lesson_html(original_html, sections, is_numbered_lesson=is_numbered)
    safe_path.write_text(updated_html, encoding="utf-8")
    db.log_activity("lesson_saved", f"Saved {safe_path.name}: {summary}", course_code=course_code)
    return {
        "saved": True,
        "filename": safe_path.name,
        "snapshot": snap,
        "parsed": parse_lesson_document(updated_html, safe_path.name),
    }


def save_main_inner_html(
    desk_id: str,
    course_code: str,
    file_path: Path,
    main_inner_html: str,
    *,
    summary: str = "Saved inline WYSIWYG edits",
) -> dict[str, Any]:
    """Save inline WYSIWYG <main> inner HTML directly while preserving LESSON SHELL CSS/JS untouched."""
    safe_path = config.assert_writable_path(file_path)
    original_html = safe_path.read_text(encoding="utf-8")
    m_main = re.search(r"(<main\b[^>]*>)(.*?)(</main>)", original_html, re.S | re.I)
    if not m_main:
        raise ValueError("HTML file does not contain a <main> lesson container.")

    snap = db.save_undo_snapshot(
        desk_id=desk_id,
        course_code=course_code,
        filename=safe_path.name,
        file_path=safe_path,
        content=original_html,
        summary=summary,
    )

    cleaned_inner = clean_main_editor_artifacts(main_inner_html)
    updated_html = original_html[: m_main.start(2)] + "\n" + cleaned_inner + "\n  " + original_html[m_main.end(2) :]
    parsed_doc = parse_lesson_document(updated_html, safe_path.name)
    updated_html = _sync_sidebar_toc(updated_html, parsed_doc["sections"])
    safe_path.write_text(updated_html, encoding="utf-8")

    db.log_activity("wysiwyg_saved", f"Saved inline WYSIWYG edits on {safe_path.name}", course_code=course_code)
    return {
        "saved": True,
        "filename": safe_path.name,
        "snapshot": snap,
        "parsed": parse_lesson_document(updated_html, safe_path.name),
    }


def restore_snapshot(snapshot_id: str) -> dict[str, Any]:
    snap = db.get_undo_snapshot(snapshot_id)
    if not snap:
        raise KeyError(f"Undo snapshot not found: {snapshot_id}")
    target = config.assert_writable_path(Path(snap["file_path"]))
    # Save current state before restoring so undo itself is reversible.
    if target.is_file():
        db.save_undo_snapshot(
            desk_id=snap["desk_id"],
            course_code=snap["course_code"],
            filename=snap["filename"],
            file_path=target,
            content=target.read_text(encoding="utf-8"),
            summary=f"Auto-backup before restoring {snapshot_id}",
        )
    target.write_text(snap["content"], encoding="utf-8")
    db.log_activity(
        "snapshot_restored",
        f"Restored {snap['filename']} from {snapshot_id} ({snap['summary']}).",
        course_code=snap["course_code"],
    )
    return {"restored": True, "snapshot_id": snapshot_id, "filename": snap["filename"]}
