#!/usr/bin/env python3
"""Deterministic HTML <-> Markdown wording sync patcher and persistent Review Queue store.

Keeps routine wording edits synchronized across rendered HTML previews, local
Markdown files, and Google Docs without stripping inline HTML tags, HTML
entities, or Markdown emphasis/links. Also persists course-wide structural and
visual review requests outside the GitHub repository.
"""

from __future__ import annotations

import datetime as dt
import difflib
import html
from html.parser import HTMLParser
import json
import os
import re
import threading
import uuid
from pathlib import Path
from typing import Any

APP_DIR = Path(__file__).resolve().parent
REVIEWS_DIR = APP_DIR / "reviews"

_REVIEW_LOCKS_GUARD = threading.Lock()
_REVIEW_LOCKS: dict[str, threading.Lock] = {}

HTML_ENTITY_RE = re.compile(r"&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);")
WORD_TOKEN_RE = re.compile(r"[A-Za-z0-9_’']+|\s+|[^\w\s’']+")
BLOCK_TAGS = {
    "address", "article", "aside", "blockquote", "br", "caption", "dd", "details",
    "div", "dl", "dt", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4",
    "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section",
    "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
}
SKIP_CONTENT_TAGS = {"script", "style", "svg", "noscript", "template"}
MD_SKIP_LINE_RE = re.compile(
    r"^\s*(?:\*\\?\[Component[^\]]*\\?\]\*|\\?\[(?:Image|Diagram|Video|Interactive):[^\]]+\\?\]|```|---+$)"
)
CITATION_RE = re.compile(r"\s*\\?\[\d+\\?\]")


def _get_review_lock(course_code: str) -> threading.Lock:
    with _REVIEW_LOCKS_GUARD:
        lock = _REVIEW_LOCKS.get(course_code)
        if lock is None:
            lock = threading.Lock()
            _REVIEW_LOCKS[course_code] = lock
        return lock


def _atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp-{os.getpid()}-{threading.get_ident()}"
    try:
        with tmp.open("w", encoding="utf-8", newline="") as fh:
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def normalize_char(ch: str) -> str:
    if ch in ("\u2018", "\u2019", "\u02bc"):
        return "'"
    if ch in ("\u201c", "\u201d"):
        return '"'
    if ch == "\u00a0":
        return " "
    return ch


def normalize_plain_text(text: str) -> str:
    out: list[str] = []
    prev_space = True
    for ch in text:
        c = normalize_char(ch)
        if c.isspace():
            if not prev_space:
                out.append(" ")
                prev_space = True
        else:
            out.append(c)
            prev_space = False
    if out and out[-1] == " ":
        out.pop()
    return "".join(out)


def find_lesson_content_span(html_text: str) -> tuple[int, int]:
    """Return the (start, end) character offsets of LESSON CONTENT in a course HTML page."""
    start_marker = html_text.find("LESSON CONTENT START")
    if start_marker != -1:
        end_of_comment = html_text.find("-->", start_marker)
        slice_start = end_of_comment + 3 if end_of_comment != -1 else start_marker
        end_marker = html_text.find("LESSON CONTENT END", slice_start)
        if end_marker != -1:
            comment_start = html_text.rfind("<!--", slice_start, end_marker)
            slice_end = comment_start if comment_start != -1 else end_marker
            return slice_start, slice_end

    m_main = re.search(r"<main\b[^>]*>", html_text, re.I)
    if m_main:
        m_main_end = re.search(r"</main\s*>", html_text[m_main.end() :], re.I)
        if m_main_end:
            return m_main.start(), m_main.end() + m_main_end.end()

    m_body = re.search(r"<body\b[^>]*>", html_text, re.I)
    if m_body:
        m_body_end = re.search(r"</body\s*>", html_text[m_body.end() :], re.I)
        if m_body_end:
            return m_body.end(), m_body.end() + m_body_end.start()

    return 0, len(html_text)


def project_html_visible(html_text: str, start: int = 0, end: int | None = None) -> tuple[str, list[tuple[int, int]]]:
    """Project visible text inside html_text[start:end] to (norm_text, raw_spans).

    Skips <script>, <style>, <svg>, HTML comments, and hidden .glossary-card tooltips.
    Decodes HTML entities and collapses whitespace while keeping exact (raw_start, raw_end)
    source offsets for every character in norm_text.
    """
    if end is None:
        end = len(html_text)
    n = end
    i = start
    chars: list[str] = []
    spans: list[tuple[int, int]] = []
    prev_space = True
    glossary_card_depth = 0

    def push_space(raw_s: int, raw_e: int) -> None:
        nonlocal prev_space
        if not prev_space and chars:
            chars.append(" ")
            spans.append((raw_s, raw_e))
            prev_space = True

    while i < n:
        ch = html_text[i]
        if ch == "<":
            # HTML comment
            if html_text.startswith("<!--", i):
                c_end = html_text.find("-->", i + 4, n)
                i = c_end + 3 if c_end != -1 else n
                continue

            # Tag scan respecting quoted attributes
            j = i + 1
            in_quote = ""
            while j < n:
                tc = html_text[j]
                if in_quote:
                    if tc == in_quote:
                        in_quote = ""
                else:
                    if tc in ('"', "'"):
                        in_quote = tc
                    elif tc == ">":
                        break
                j += 1
            tag_end = j + 1 if j < n else n
            tag_raw = html_text[i:tag_end]
            m_tag = re.match(r"^<\s*(/?)\s*([A-Za-z][A-Za-z0-9:-]*)", tag_raw)
            if m_tag:
                is_close = bool(m_tag.group(1))
                tag_name = m_tag.group(2).lower()
                is_self_closing = tag_raw.rstrip().endswith("/>")

                # Skip entire <script>/<style>/<svg> blocks
                if not is_close and not is_self_closing and tag_name in SKIP_CONTENT_TAGS:
                    close_re = re.compile(rf"</\s*{re.escape(tag_name)}\s*>", re.I)
                    m_close = close_re.search(html_text, tag_end, n)
                    i = m_close.end() if m_close else n
                    continue

                # Track hidden .glossary-card tooltip spans so they don't pollute paragraph text
                if tag_name == "span":
                    if not is_close and not is_self_closing:
                        if glossary_card_depth > 0:
                            glossary_card_depth += 1
                        elif re.search(r'\bclass\s*=\s*["\'][^"\']*\bglossary-card\b', tag_raw, re.I):
                            glossary_card_depth = 1
                    elif is_close and glossary_card_depth > 0:
                        glossary_card_depth -= 1

                if glossary_card_depth == 0 and tag_name in BLOCK_TAGS:
                    push_space(i, tag_end)

            i = tag_end
            continue

        if glossary_card_depth > 0:
            i += 1
            continue

        # HTML entity
        if ch == "&":
            m_ent = HTML_ENTITY_RE.match(html_text, i, n)
            if m_ent:
                decoded = html.unescape(m_ent.group(0))
                ent_start, ent_end = m_ent.start(), m_ent.end()
                for dch in decoded:
                    nc = normalize_char(dch)
                    if nc.isspace():
                        push_space(ent_start, ent_end)
                    else:
                        chars.append(nc)
                        spans.append((ent_start, ent_end))
                        prev_space = False
                i = ent_end
                continue

        # Regular text character
        nc = normalize_char(ch)
        if nc.isspace():
            ws_start = i
            while i < n and normalize_char(html_text[i]).isspace():
                i += 1
            if i == ws_start:
                i += 1
            push_space(ws_start, i)
            continue

        chars.append(nc)
        spans.append((i, i + 1))
        prev_space = False
        i += 1

    if chars and chars[-1] == " ":
        chars.pop()
        spans.pop()

    return "".join(chars), spans


def project_markdown_visible(md_text: str) -> tuple[str, list[tuple[int, int]]]:
    """Project visible text of a Markdown document to (norm_text, raw_spans).

    Skips Markdown structural syntax (# headings, bullets, **, *, `, [text](url),
    backslash escapes, table pipes) while preserving exact byte offsets of visible text.
    """
    n = len(md_text)
    i = 0
    chars: list[str] = []
    spans: list[tuple[int, int]] = []
    prev_space = True
    at_line_start = True
    in_fence = False
    in_inline_code = False

    def push_space(raw_s: int, raw_e: int) -> None:
        nonlocal prev_space
        if not prev_space and chars:
            chars.append(" ")
            spans.append((raw_s, raw_e))
            prev_space = True

    while i < n:
        ch = md_text[i]
        if ch == "\n":
            push_space(i, i + 1)
            at_line_start = True
            in_inline_code = False
            i += 1
            continue
        if ch == "\r":
            i += 1
            continue

        if at_line_start:
            at_line_start = False
            # Leading indentation
            ws_s = i
            while i < n and md_text[i] in (" ", "\t"):
                i += 1
            if i < n and md_text.startswith("```", i):
                in_fence = not in_fence
                nl = md_text.find("\n", i)
                i = nl if nl != -1 else n
                continue
            if not in_fence:
                # Heading prefix
                m_h = re.match(r"#{1,6}[ \t]+", md_text[i:])
                if m_h:
                    i += m_h.end()
                    push_space(ws_s, i)
                else:
                    # Blockquote prefix
                    m_bq = re.match(r">(?:[ \t]*>[ \t]*)*[ \t]?", md_text[i:])
                    if m_bq:
                        i += m_bq.end()
                        push_space(ws_s, i)
                    # List prefix (- , * , 1. )
                    m_li = re.match(r"(?:[-*]|\d+\.)[ \t]+", md_text[i:])
                    if m_li:
                        i += m_li.end()
                        push_space(ws_s, i)
            continue

        if in_fence:
            nc = normalize_char(ch)
            if nc.isspace():
                ws_s = i
                while i < n and md_text[i] not in ("\n", "\r") and normalize_char(md_text[i]).isspace():
                    i += 1
                if i == ws_s:
                    i += 1
                push_space(ws_s, i)
            else:
                chars.append(nc)
                spans.append((i, i + 1))
                prev_space = False
                i += 1
            continue

        # Backslash escape: \[ \] \_ \* etc.
        if ch == "\\" and i + 1 < n and md_text[i + 1] in "\\`*_{}[]()#+-.!|":
            esc_ch = normalize_char(md_text[i + 1])
            chars.append(esc_ch)
            spans.append((i, i + 2))
            prev_space = False
            i += 2
            continue

        # Markdown link: [label](url) -> project only label characters
        if ch == "[":
            # Find matching ] before newline
            nl_idx = md_text.find("\n", i)
            line_limit = nl_idx if nl_idx != -1 else n
            close_br = md_text.find("]", i + 1, line_limit)
            if close_br != -1 and close_br + 1 < line_limit and md_text[close_br + 1] == "(":
                # Find matching )
                depth = 1
                k = close_br + 2
                while k < line_limit and depth > 0:
                    if md_text[k] == "(":
                        depth += 1
                    elif md_text[k] == ")":
                        depth -= 1
                    k += 1
                if depth == 0:
                    # Project inner label text (stripping inline **/*/` inside link label)
                    inner_i = i + 1
                    while inner_i < close_br:
                        ic = md_text[inner_i]
                        if ic in ("*", "`"):
                            inner_i += 1
                            continue
                        if ic == "\\" and inner_i + 1 < close_br:
                            chars.append(normalize_char(md_text[inner_i + 1]))
                            spans.append((inner_i, inner_i + 2))
                            prev_space = False
                            inner_i += 2
                            continue
                        nc = normalize_char(ic)
                        if nc.isspace():
                            ws_s = inner_i
                            while inner_i < close_br and normalize_char(md_text[inner_i]).isspace():
                                inner_i += 1
                            if inner_i == ws_s:
                                inner_i += 1
                            push_space(ws_s, inner_i)
                        else:
                            chars.append(nc)
                            spans.append((inner_i, inner_i + 1))
                            prev_space = False
                            inner_i += 1
                    i = k
                    continue

        # Inline emphasis / code markers
        if ch == "`":
            in_inline_code = not in_inline_code
            i += 1
            continue
        if not in_inline_code:
            if md_text.startswith("***", i):
                i += 3
                continue
            if md_text.startswith("**", i) or md_text.startswith("__", i):
                i += 2
                continue
            if ch == "*":
                i += 1
                continue

        # Table cell delimiter
        if ch == "|":
            push_space(i, i + 1)
            i += 1
            continue

        nc = normalize_char(ch)
        if nc.isspace():
            ws_s = i
            while i < n and md_text[i] not in ("\n", "\r") and normalize_char(md_text[i]).isspace():
                i += 1
            if i == ws_s:
                i += 1
            push_space(ws_s, i)
            continue

        chars.append(nc)
        spans.append((i, i + 1))
        prev_space = False
        i += 1

    if chars and chars[-1] == " ":
        chars.pop()
        spans.pop()

    return "".join(chars), spans


def _find_all_occurrences(haystack: str, needle: str) -> list[int]:
    if not needle:
        return []
    out: list[int] = []
    pos = 0
    while True:
        idx = haystack.find(needle, pos)
        if idx == -1:
            break
        out.append(idx)
        pos = idx + 1
        if len(out) > 5:
            break
    return out


def _apply_smart_typography_html(text: str, surrounding_html: str) -> str:
    """Apply typographic HTML entities matching the surrounding HTML file's convention."""
    out = text
    if "&rsquo;" in surrounding_html:
        out = out.replace("\u2019", "&rsquo;")
        # Convert straight apostrophes inside words and trailing possessives (e.g. dealer's, Jetskis')
        out = re.sub(r"(?<=[A-Za-z0-9])'(?=[A-Za-z])", "&rsquo;", out)
        out = re.sub(r"(?<=[A-Za-z]s)'(?=$|[\s.,;:!?)\]])", "&rsquo;", out)
    if "&lsquo;" in surrounding_html:
        out = out.replace("\u2018", "&lsquo;")
    if "&ldquo;" in surrounding_html:
        out = out.replace("\u201c", "&ldquo;")
    if "&rdquo;" in surrounding_html:
        out = out.replace("\u201d", "&rdquo;")
    if "&ldquo;" in surrounding_html and "&rdquo;" in surrounding_html:
        out = re.sub(r'"(?=\S)([^"\n]*?\S)"', r"&ldquo;\1&rdquo;", out)
    if "&mdash;" in surrounding_html:
        out = out.replace("\u2014", "&mdash;")
    if "&ndash;" in surrounding_html:
        out = out.replace("\u2013", "&ndash;")
    return out


def _format_replacement_for_html(text: str, surrounding_html: str) -> str:
    escaped = html.escape(text, quote=False)
    return _apply_smart_typography_html(escaped, surrounding_html)


def _compute_token_edit_ops(old_text: str, new_text: str) -> list[tuple[int, int, str, str]]:
    """Compute minimal word/token-aligned character edit spans: (old_start, old_end, old_sub, new_sub)."""
    old_tokens = list(WORD_TOKEN_RE.finditer(old_text))
    new_tokens = list(WORD_TOKEN_RE.finditer(new_text))
    old_strs = [m.group(0) for m in old_tokens]
    new_strs = [m.group(0) for m in new_tokens]
    old_norm_strs = [normalize_plain_text(s) if s.strip() else " " for s in old_strs]
    new_norm_strs = [normalize_plain_text(s) if s.strip() else " " for s in new_strs]

    sm = difflib.SequenceMatcher(a=old_norm_strs, b=new_norm_strs, autojunk=False)
    ops: list[tuple[int, int, str, str]] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        old_s = old_tokens[i1].start() if i1 < len(old_tokens) else len(old_text)
        old_e = old_tokens[i2 - 1].end() if i2 > i1 else old_s
        old_sub = old_text[old_s:old_e]
        new_s = new_tokens[j1].start() if j1 < len(new_tokens) else len(new_text)
        new_e = new_tokens[j2 - 1].end() if j2 > j1 else new_s
        new_sub = new_text[new_s:new_e]
        ops.append((old_s, old_e, old_sub, new_sub))
    return ops


def _line_number_at(text: str, offset: int) -> int:
    return text.count("\n", 0, max(0, offset)) + 1


def _strip_citations(text: str) -> str:
    return normalize_plain_text(CITATION_RE.sub("", text))


def _locate_pinned_block(
    norm_source: str,
    old_norm: str,
) -> tuple[int | None, str]:
    """Find old_norm uniquely inside norm_source. Returns (start_index, error_reason)."""
    hits = _find_all_occurrences(norm_source, old_norm)
    if len(hits) == 1:
        return hits[0], ""
    if len(hits) > 1:
        return None, "Matched multiple places — edit in source view to pick the exact occurrence"
    return None, "Exact wording not found in companion file"


def _apply_single_edit_to_source(
    source_text: str,
    old_text: str,
    new_text: str,
    *,
    kind: str,
) -> tuple[str, bool, int | None, str]:
    """Apply one logical wording edit to HTML or Markdown source, preserving markup.

    Returns (updated_source, ok, line_number, reason_if_failed).
    """
    old_clean = normalize_plain_text(old_text)
    new_clean = normalize_plain_text(new_text)
    if not old_clean or old_clean == new_clean:
        return source_text, False, None, "No wording change detected"

    if kind == "html":
        win_start, win_end = find_lesson_content_span(source_text)
        norm_src, spans = project_html_visible(source_text, win_start, win_end)
    else:
        win_start, win_end = 0, len(source_text)
        norm_src, spans = project_markdown_visible(source_text)

    # Preserve user's exact casing/punctuation in new_text while collapsing whitespace
    old_vis_raw = re.sub(r"\s+", " ", old_text).strip()
    new_vis_raw = re.sub(r"\s+", " ", new_text).strip()
    token_ops = _compute_token_edit_ops(old_vis_raw, new_vis_raw)
    if not token_ops:
        return source_text, False, None, "No wording change detected"

    active_spans = spans
    block_start, block_err = _locate_pinned_block(norm_src, old_clean)
    if block_start is None and ("[" in old_vis_raw or "[" in norm_src):
        old_nc_raw = re.sub(r"\s+", " ", CITATION_RE.sub("", old_vis_raw)).strip()
        new_nc_raw = re.sub(r"\s+", " ", CITATION_RE.sub("", new_vis_raw)).strip()
        old_nc_clean = normalize_plain_text(old_nc_raw)
        new_nc_clean = normalize_plain_text(new_nc_raw)
        if old_nc_clean and old_nc_clean != new_nc_clean:
            nc_src, nc_spans = _strip_citations_with_spans(norm_src, spans)
            nc_block_start, _ = _locate_pinned_block(nc_src, old_nc_clean)
            if nc_block_start is not None:
                nc_ops = _compute_token_edit_ops(old_nc_raw, new_nc_raw)
                if nc_ops:
                    block_start = nc_block_start
                    block_err = ""
                    active_spans = nc_spans
                    token_ops = nc_ops

    # Build raw byte replacement tuples: (raw_start, raw_end, replacement_str)
    raw_replacements: list[tuple[int, int, str]] = []

    if block_start is not None:
        # Map each character index in old_vis_raw -> normalized offset inside old_clean
        # Since both have single-space collapsed whitespace, lengths align 1:1 with normalize_char!
        for old_s, old_e, old_sub, new_sub in token_ops:
            src_idx_start = block_start + old_s
            src_idx_end = block_start + old_e
            if src_idx_start > len(active_spans) or src_idx_end > len(active_spans):
                return source_text, False, None, "Changed text extends past matched block"

            if src_idx_start == src_idx_end:
                # Pure insertion
                if src_idx_start < len(active_spans):
                    raw_pos = active_spans[src_idx_start][0]
                elif active_spans:
                    raw_pos = active_spans[-1][1]
                else:
                    return source_text, False, None, "Could not locate insertion point"
                raw_s, raw_e = raw_pos, raw_pos
            else:
                raw_s = active_spans[src_idx_start][0]
                raw_e = active_spans[src_idx_end - 1][1]

            # Safety guard: never break across HTML tags or Markdown link targets
            if kind == "html" and ("<" in source_text[raw_s:raw_e] or ">" in source_text[raw_s:raw_e]):
                return (
                    source_text,
                    False,
                    _line_number_at(source_text, raw_s),
                    "Edit crosses inline HTML tags — edit in the HTML source editor",
                )
            if kind == "markdown" and "](" in source_text[raw_s:raw_e]:
                return (
                    source_text,
                    False,
                    _line_number_at(source_text, raw_s),
                    "Edit crosses a Markdown link — edit in the Markdown editor",
                )

            rep = (
                _format_replacement_for_html(new_sub, source_text[win_start:win_end])
                if kind == "html"
                else new_sub
            )
            raw_replacements.append((raw_s, raw_e, rep))
    else:
        # Fallback: locate each changed token hunk via a unique surrounding context window
        for old_s, old_e, old_sub, new_sub in token_ops:
            prefix = normalize_plain_text(old_vis_raw[max(0, old_s - 48) : old_s])
            suffix = normalize_plain_text(old_vis_raw[old_e : min(len(old_vis_raw), old_e + 48)])
            mid = normalize_plain_text(old_sub)

            # Trim prefix/suffix to word boundaries if sliced mid-word
            if old_s > 48 and " " in prefix:
                prefix = prefix.split(" ", 1)[1]
            if old_e + 48 < len(old_vis_raw) and " " in suffix:
                suffix = suffix.rsplit(" ", 1)[0]

            # Preserve exact joining spaces around mid
            left_space = " " if (old_s > 0 and old_vis_raw[old_s - 1].isspace() and prefix) else ""
            right_space = " " if (old_e < len(old_vis_raw) and old_vis_raw[old_e].isspace() and suffix) else ""
            query = f"{prefix}{left_space}{mid}{right_space}{suffix}".strip()
            if len(query) < 8:
                return source_text, False, None, block_err

            hits = _find_all_occurrences(norm_src, query)
            if len(hits) != 1:
                # Try citation-stripped query
                c_query = _strip_citations(query)
                if c_query and c_query != query:
                    hits = _find_all_occurrences(norm_src, c_query)
                if len(hits) != 1:
                    return source_text, False, None, block_err

            ctx_start = hits[0]
            mid_offset_in_query = len(f"{prefix}{left_space}")
            src_idx_start = ctx_start + mid_offset_in_query
            src_idx_end = src_idx_start + len(mid)
            if src_idx_end > len(spans):
                return source_text, False, None, block_err

            if src_idx_start == src_idx_end:
                raw_pos = spans[src_idx_start][0] if src_idx_start < len(spans) else spans[-1][1]
                raw_s, raw_e = raw_pos, raw_pos
            else:
                raw_s = spans[src_idx_start][0]
                raw_e = spans[src_idx_end - 1][1]

            if kind == "html" and ("<" in source_text[raw_s:raw_e] or ">" in source_text[raw_s:raw_e]):
                return (
                    source_text,
                    False,
                    _line_number_at(source_text, raw_s),
                    "Edit crosses inline HTML tags — edit in the HTML source editor",
                )
            if kind == "markdown" and "](" in source_text[raw_s:raw_e]:
                return (
                    source_text,
                    False,
                    _line_number_at(source_text, raw_s),
                    "Edit crosses a Markdown link — edit in the Markdown editor",
                )

            rep = (
                _format_replacement_for_html(new_sub, source_text[win_start:win_end])
                if kind == "html"
                else new_sub
            )
            raw_replacements.append((raw_s, raw_e, rep))

    if not raw_replacements:
        return source_text, False, None, "No wording change detected"

    # Sort descending so earlier replacements don't shift later offsets
    raw_replacements.sort(key=lambda item: (item[0], item[1]), reverse=True)
    # Reject overlapping spans
    for idx in range(len(raw_replacements) - 1):
        later_s, _, _ = raw_replacements[idx]
        _, earlier_e, _ = raw_replacements[idx + 1]
        if earlier_e > later_s:
            return source_text, False, None, "Overlapping edits inside the same phrase"

    first_line = _line_number_at(source_text, raw_replacements[-1][0])
    updated = source_text
    for raw_s, raw_e, rep in raw_replacements:
        updated = updated[:raw_s] + rep + updated[raw_e:]

    return updated, True, first_line, ""


def _extract_existing_sup_map(existing_inner_html: str) -> dict[str, str]:
    """Extract existing <sup ...>[N]</sup> citation elements keyed by citation number."""
    if not existing_inner_html or "<sup" not in existing_inner_html.lower():
        return {}
    sup_map: dict[str, str] = {}
    for m in re.finditer(r"<sup\b[^>]*>[\s\S]*?</sup\s*>", existing_inner_html, re.I):
        sup_html = m.group(0)
        num_m = re.search(r"\[(\d+)\]", sup_html)
        if num_m and num_m.group(1) not in sup_map:
            sup_map[num_m.group(1)] = sup_html
    return sup_map


def _format_md_inline_fragment(fragment: str, surrounding_html: str) -> str:
    """Escape, apply smart typography, and convert bold/italic Markdown in a non-URL text fragment."""
    text = re.sub(r"\\([\[\]\*_`])", r"\1", fragment)
    text = html.escape(text, quote=False)
    text = _apply_smart_typography_html(text, surrounding_html)
    # Bold + italic, bold, italic
    text = re.sub(r"\*\*\*([^*\n]+)\*\*\*", r"<strong><em>\1</em></strong>", text)
    text = re.sub(r"\*\*([^*\n]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(^|[\s(>\[“\"';&])\*([^*\n]+)\*(?=$|[\s.,;:!?)\]\”\"'&<])", r"\1<em>\2</em>", text)
    return text


def _markdown_inline_to_html(
    md_inline: str,
    surrounding_html: str,
    existing_inner_html: str = "",
) -> str:
    """Convert inline Markdown formatting (**bold**, *italic*, `code`, [links](url)) to HTML.

    Preserves existing <sup ...>[N]</sup> citation elements when existing_inner_html is provided.
    """
    raw = str(md_inline or "").strip()
    code_spans: list[str] = []
    sup_spans: list[str] = []
    link_spans: list[str] = []
    existing_sups = _extract_existing_sup_map(existing_inner_html)
    use_noreferrer = 'rel="noopener noreferrer"' in surrounding_html

    def _hold_code(m: re.Match[str]) -> str:
        idx = len(code_spans)
        code_spans.append(f"<code>{html.escape(m.group(1), quote=False)}</code>")
        return f"\x00CODE{idx}\x00"

    text = re.sub(r"`([^`]+)`", _hold_code, raw)

    # Preserve existing HTML <sup> citations cleanly before link/escape processing
    if existing_sups:
        def _hold_sup(m: re.Match[str]) -> str:
            num = m.group(1)
            if num in existing_sups:
                idx = len(sup_spans)
                sup_spans.append(existing_sups[num])
                return f"\x00SUP{idx}\x00"
            return m.group(0)

        text = re.sub(r"\s*\\?\[(\d+)\\?\](?!\()", _hold_sup, text)

    # Hold Markdown links [label](url) so URLs are never touched by typography or italic regexes
    def _hold_link(m: re.Match[str]) -> str:
        raw_label = m.group(1)
        url = m.group(2).replace("&amp;", "&")
        formatted_label = _format_md_inline_fragment(raw_label, surrounding_html)
        if not re.match(r"^(https?://|/|#)", url, re.I):
            return formatted_label
        if re.match(r"^https?://", url, re.I):
            rel = "noopener noreferrer" if use_noreferrer else "noopener"
            attrs = f' target="_blank" rel="{rel}"'
        else:
            attrs = ""
        idx = len(link_spans)
        link_spans.append(f'<a href="{html.escape(url, quote=True)}"{attrs}>{formatted_label}</a>')
        return f"\x00LINK{idx}\x00"

    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", _hold_link, text)
    text = _format_md_inline_fragment(text, surrounding_html)

    def _restore_link(m: re.Match[str]) -> str:
        idx = int(m.group(1))
        return link_spans[idx] if 0 <= idx < len(link_spans) else ""

    def _restore_code(m: re.Match[str]) -> str:
        idx = int(m.group(1))
        return code_spans[idx] if 0 <= idx < len(code_spans) else ""

    def _restore_sup(m: re.Match[str]) -> str:
        idx = int(m.group(1))
        return sup_spans[idx] if 0 <= idx < len(sup_spans) else ""

    text = re.sub(r"\x00LINK(\d+)\x00", _restore_link, text)
    text = re.sub(r"\x00CODE(\d+)\x00", _restore_code, text)
    text = re.sub(r"\x00SUP(\d+)\x00", _restore_sup, text)
    return text


SAFE_INLINE_HTML_TAGS = {
    "a", "strong", "b", "em", "i", "code", "sup", "sub", "br",
    "mark", "del", "ins", "u", "small", "abbr", "kbd", "cite", "q",
}

QUICK_EDIT_BLOCK_TAGS = (
    "h1", "h2", "h3", "h4", "p", "li", "td", "th", "figcaption", "blockquote",
)
QUICK_EDIT_ALLOWED_TAGS = SAFE_INLINE_HTML_TAGS | {"span", "wbr"}
QUICK_EDIT_VOID_TAGS = {"br", "wbr"}
QUICK_EDIT_DROP_CONTENT_TAGS = {"script", "style", "iframe", "object", "embed"}
QUICK_EDIT_STRIP_ATTRS = {"contenteditable", "spellcheck"}


def _sanitize_quick_edit_href(raw_href: str) -> str:
    """Validate and normalize a hyperlink href from Quick Edit."""
    href = html.unescape(str(raw_href or "")).strip()
    if not href:
        return ""
    if re.match(r"^(?:https?://|/|#|mailto:)", href, re.I):
        return href
    return ""


class _QuickEditHtmlSanitizer(HTMLParser):
    """Sanitize contenteditable innerHTML into clean semantic HTML preserving existing inline components."""

    def __init__(self, surrounding_html: str) -> None:
        super().__init__(convert_charrefs=False)
        self.surrounding_html = surrounding_html
        self.out: list[str] = []
        self.stack: list[tuple[str | None, bool]] = []
        self.skip_depth = 0
        self.code_depth = 0

    def _clean_attr_pairs(self, attrs: list[tuple[str, str | None]]) -> list[tuple[str, str]]:
        cleaned: list[tuple[str, str]] = []
        for k, v in attrs:
            key = (k or "").strip().lower()
            if not key or key in QUICK_EDIT_STRIP_ATTRS:
                continue
            if key.startswith("on") or key.startswith("data-crh-"):
                continue
            cleaned.append((key, "" if v is None else str(v)))
        return cleaned

    def _format_attrs(self, pairs: list[tuple[str, str]]) -> str:
        if not pairs:
            return ""
        parts = []
        for k, v in pairs:
            if v == "" and k in ("hidden", "disabled"):
                parts.append(k)
            else:
                parts.append(f'{k}="{html.escape(v, quote=True)}"')
        return " " + " ".join(parts)

    def _emit_start(self, tag: str, attrs: list[tuple[str, str | None]], self_closing: bool = False) -> None:
        t = (tag or "").strip().lower()
        if t in QUICK_EDIT_DROP_CONTENT_TAGS:
            if not self_closing:
                self.skip_depth += 1
            return
        if self.skip_depth > 0:
            return
        if t not in QUICK_EDIT_ALLOWED_TAGS:
            if not self_closing:
                self.stack.append((None, False))
            return

        cleaned = self._clean_attr_pairs(attrs)
        attr_map = dict(cleaned)

        if t == "b":
            t = "strong"
        elif t == "i":
            t = "em"

        if t == "span":
            has_semantic = any(
                k in ("class", "id", "role", "tabindex", "title", "lang")
                or k.startswith("aria-")
                or k.startswith("data-")
                for k, _ in cleaned
            )
            if not has_semantic:
                style_val = attr_map.get("style", "")
                if re.search(r"font-weight\s*:\s*(?:bold|[6-9]00)\b", style_val, re.I):
                    t = "strong"
                    cleaned = []
                else:
                    if not self_closing:
                        self.stack.append((None, False))
                    return
            else:
                cleaned = [(k, v) for k, v in cleaned if k != "style" or v.strip()]

        if t in ("strong", "em"):
            cleaned = [(k, v) for k, v in cleaned if k != "style"]

        if t == "a":
            safe_href = _sanitize_quick_edit_href(attr_map.get("href", ""))
            if not safe_href:
                if not self_closing:
                    self.stack.append((None, False))
                return
            preserved = [
                (k, v)
                for k, v in cleaned
                if k not in ("href", "target", "rel", "style")
            ]
            ordered: list[tuple[str, str]] = []
            # Keep class/id before href for existing citation links, otherwise href first
            class_id = [(k, v) for k, v in preserved if k in ("class", "id")]
            other_attrs = [(k, v) for k, v in preserved if k not in ("class", "id")]
            if class_id:
                ordered.extend(class_id)
            ordered.append(("href", safe_href))
            if re.match(r"^https?://", safe_href, re.I):
                ordered.append(("target", "_blank"))
                ordered.append(("rel", "noopener noreferrer"))
            ordered.extend(other_attrs)
            cleaned = ordered

        if t in QUICK_EDIT_VOID_TAGS:
            self.out.append(f"<{t} />")
            return

        is_code = t in ("code", "kbd")
        self.out.append(f"<{t}{self._format_attrs(cleaned)}>")
        if not self_closing:
            self.stack.append((t, is_code))
            if is_code:
                self.code_depth += 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._emit_start(tag, attrs, self_closing=False)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._emit_start(tag, attrs, self_closing=True)

    def handle_endtag(self, tag: str) -> None:
        t = (tag or "").strip().lower()
        if t in QUICK_EDIT_DROP_CONTENT_TAGS:
            if self.skip_depth > 0:
                self.skip_depth -= 1
            return
        if self.skip_depth > 0 or t in QUICK_EDIT_VOID_TAGS:
            return
        if not self.stack:
            return
        emitted, is_code = self.stack.pop()
        if is_code and self.code_depth > 0:
            self.code_depth -= 1
        if emitted:
            self.out.append(f"</{emitted}>")

    def handle_data(self, data: str) -> None:
        if self.skip_depth > 0 or not data:
            return
        if self.code_depth > 0:
            self.out.append(html.escape(data, quote=False))
            return
        clean = data.replace("\u00a0", " ")
        escaped = html.escape(clean, quote=False)
        self.out.append(_apply_smart_typography_html(escaped, self.surrounding_html))

    def handle_entityref(self, name: str) -> None:
        if self.skip_depth > 0:
            return
        if name == "nbsp" and self.code_depth == 0:
            self.out.append(" ")
            return
        if name in ("amp", "lt", "gt", "quot", "rsquo", "lsquo", "ldquo", "rdquo", "ndash", "mdash", "bull", "times", "rarr", "larr"):
            self.out.append(f"&{name};")
            return
        decoded = html.unescape(f"&{name};")
        self.handle_data(decoded)

    def handle_charref(self, name: str) -> None:
        if self.skip_depth > 0:
            return
        decoded = html.unescape(f"&#{name};")
        if decoded == "\u00a0" and self.code_depth == 0:
            self.out.append(" ")
            return
        self.handle_data(decoded)

    def get_html(self) -> str:
        while self.stack:
            emitted, _ = self.stack.pop()
            if emitted:
                self.out.append(f"</{emitted}>")
        raw = "".join(self.out).strip()
        raw = re.sub(r"</strong><strong>", "", raw)
        raw = re.sub(r"</em><em>", "", raw)
        raw = re.sub(r"<strong>\s*</strong>", "", raw)
        raw = re.sub(r"<em>\s*</em>", "", raw)
        return raw.strip()


def _sanitize_quick_edit_html(new_html: str, surrounding_html: str) -> str:
    """Convert raw contenteditable innerHTML into clean, CLS-compliant inline HTML."""
    parser = _QuickEditHtmlSanitizer(surrounding_html)
    parser.feed(str(new_html or ""))
    parser.close()
    return parser.get_html()


class _InlineHtmlToMarkdown(HTMLParser):
    """Convert sanitized inline HTML (strong, em, code, a, sup) into clean inline Markdown."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip_tooltip_depth = 0
        self.sup_depth = 0
        self.link_stack: list[tuple[str, int]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if t == "span":
            cls = attr_map.get("class", "")
            if self.skip_tooltip_depth > 0:
                self.skip_tooltip_depth += 1
                return
            if re.search(r"\b(?:glossary-card|cite-popover|sr-only)\b", cls):
                self.skip_tooltip_depth = 1
                return
        if self.skip_tooltip_depth > 0:
            return
        if t == "sup":
            self.sup_depth += 1
        elif t in ("strong", "b"):
            self.parts.append("**")
        elif t in ("em", "i"):
            self.parts.append("*")
        elif t in ("code", "kbd"):
            self.parts.append("`")
        elif t == "a" and self.sup_depth == 0:
            href = _sanitize_quick_edit_href(attr_map.get("href", ""))
            if href:
                self.link_stack.append((href, len(self.parts)))
                self.parts.append("[")
        elif t == "br":
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "span" and self.skip_tooltip_depth > 0:
            self.skip_tooltip_depth -= 1
            return
        if self.skip_tooltip_depth > 0:
            return
        if t == "sup":
            if self.sup_depth > 0:
                self.sup_depth -= 1
        elif t in ("strong", "b"):
            self.parts.append("**")
        elif t in ("em", "i"):
            self.parts.append("*")
        elif t in ("code", "kbd"):
            self.parts.append("`")
        elif t == "a" and self.sup_depth == 0 and self.link_stack:
            href, _ = self.link_stack.pop()
            self.parts.append(f"]({href})")

    def handle_data(self, data: str) -> None:
        if self.skip_tooltip_depth > 0 or not data:
            return
        self.parts.append(data.replace("\u00a0", " "))

    def get_markdown(self) -> str:
        text = "".join(self.parts)
        text = re.sub(r"[ \t\r\n]+", " ", text).strip()
        # Move accidental leading/trailing spaces outside **...** markers
        text = re.sub(r"\*\*(\s+)([^*]+?)\*\*", r"\1**\2**", text)
        text = re.sub(r"\*\*([^*]+?)(\s+)\*\*", r"**\1**\2", text)
        return text.strip()


def _inline_html_to_markdown(clean_html: str) -> str:
    parser = _InlineHtmlToMarkdown()
    parser.feed(str(clean_html or ""))
    parser.close()
    return parser.get_markdown()


def _apply_quick_edit_html_to_source(
    source_text: str,
    old_text: str,
    new_html: str,
    tag_name: str,
    *,
    kind: str,
) -> tuple[str, bool, int | None, str]:
    """Apply an inline formatting edit (bold/link/text) from Quick Edit to HTML or Markdown."""
    if not str(new_html or "").strip():
        return source_text, False, None, "Edited HTML content is empty"

    if kind == "html":
        t = (tag_name or "").strip().lower()
        tag_names = (t,) if t in QUICK_EDIT_BLOCK_TAGS else QUICK_EDIT_BLOCK_TAGS
        block, err = _find_html_enclosing_block(source_text, old_text, tag_names)
        if block is None and tag_names != QUICK_EDIT_BLOCK_TAGS:
            block, err = _find_html_enclosing_block(source_text, old_text, QUICK_EDIT_BLOCK_TAGS)
        if block is None:
            return source_text, False, None, err or "Could not locate edited HTML block"

        old_clean = normalize_plain_text(old_text)
        inner_clean = normalize_plain_text(block["inner_vis"])
        if _strip_citations(inner_clean) != _strip_citations(old_clean) and inner_clean != old_clean:
            return (
                source_text,
                False,
                block["line_num"],
                "HTML element contains additional text: edit in the HTML source editor to stay safe",
            )

        surrounding = source_text[block["win_start"] : block["win_end"]]
        clean_inner = _sanitize_quick_edit_html(new_html, surrounding)
        if not clean_inner:
            return source_text, False, block["line_num"], "Sanitized HTML content is empty"

        # Preserve original opening tag (including any id/class/style) verbatim from source_text
        raw_open_end = source_text.find(">", block["elem_start"]) + 1
        orig_open_tag = source_text[block["elem_start"] : raw_open_end]
        indent = block["indent"]

        if block["is_multiline"]:
            inner_indent = indent + "  "
            for ln in block["inner_raw"].splitlines():
                if ln.strip():
                    m_ind = re.match(r"^([ \t]*)", ln)
                    if m_ind and m_ind.group(1):
                        inner_indent = m_ind.group(1)
                    break
            replacement = f"{orig_open_tag}\n{inner_indent}{clean_inner}\n{indent}{block['close_tag']}"
        else:
            replacement = f"{orig_open_tag}{clean_inner}{block['close_tag']}"

        updated = source_text[: block["elem_start"]] + replacement + source_text[block["elem_end"] :]
        if updated == source_text:
            return source_text, False, block["line_num"], "No HTML formatting change detected"
        return updated, True, block["line_num"], ""

    # Markdown mirroring for Quick Edit bold/link changes
    clean_inner = _sanitize_quick_edit_html(new_html, "")
    md_inline = _inline_html_to_markdown(clean_inner)
    if not md_inline:
        return source_text, False, None, "Could not convert inline formatting to Markdown"

    old_clean = normalize_plain_text(old_text)
    old_nc = _strip_citations(old_clean)
    lines = source_text.replace("\r\n", "\n").split("\n")

    def _matches_line(ln: str) -> bool:
        if not ln.strip() or MD_SKIP_LINE_RE.match(ln):
            return False
        plain = normalize_plain_text(_md_line_to_plain(ln))
        if plain == old_clean:
            return True
        if old_nc and len(old_nc) >= 6 and _strip_citations(plain) == old_nc:
            return True
        return False

    hits = [idx for idx, ln in enumerate(lines) if _matches_line(ln)]
    if len(hits) == 1:
        pos = hits[0]
        orig_line = lines[pos]
        m_prefix = re.match(
            r"^([ \t]*(?:(?:#{1,6}|(?:>[ \t]*)+|(?:[-*]|\d+\.))[ \t]+)?)",
            orig_line,
        )
        prefix = m_prefix.group(1) if m_prefix else ""
        updated_line = f"{prefix}{md_inline}"
        if updated_line == orig_line:
            return source_text, False, pos + 1, "No Markdown formatting change detected"
        lines[pos] = updated_line
        return "\n".join(lines), True, pos + 1, ""

    # Also support matching a unique Markdown table cell (for <td> / <th> Quick Edits)
    cell_hits: list[tuple[int, int]] = []
    for idx, ln in enumerate(lines):
        stripped = ln.strip()
        if not (stripped.startswith("|") and stripped.endswith("|")):
            continue
        if re.fullmatch(r"[\|\s:\-]+", stripped):
            continue
        cells = _split_md_table_cells(ln)
        for c_idx, cell in enumerate(cells):
            c_plain = normalize_plain_text(_md_line_to_plain(cell))
            if c_plain == old_clean or (old_nc and len(old_nc) >= 6 and _strip_citations(c_plain) == old_nc):
                cell_hits.append((idx, c_idx))
    if len(cell_hits) == 1:
        row_idx, col_idx = cell_hits[0]
        orig_line = lines[row_idx]
        m_indent = re.match(r"^([ \t]*)", orig_line)
        indent = m_indent.group(1) if m_indent else ""
        cells = _split_md_table_cells(orig_line)
        cells[col_idx] = md_inline.replace("|", "\\|")
        updated_line = f"{indent}| " + " | ".join(cells) + " |"
        if updated_line == orig_line:
            return source_text, False, row_idx + 1, "No Markdown formatting change detected"
        lines[row_idx] = updated_line
        return "\n".join(lines), True, row_idx + 1, ""

    return (
        source_text,
        False,
        None,
        "Formatting change could not be matched uniquely in Markdown: update in the Markdown editor",
    )


def _html_inner_is_safe_inline(inner_html: str) -> bool:
    """Return True if inner_html contains only simple inline formatting tags (no widgets/spans/blocks)."""
    stripped = re.sub(r"<sup\b[^>]*>[\s\S]*?</sup\s*>", "", inner_html, flags=re.I)
    for m in re.finditer(r"<\s*/?\s*([A-Za-z][A-Za-z0-9:-]*)\b([^>]*)>", stripped):
        tname = m.group(1).lower()
        attrs = m.group(2) or ""
        if tname not in SAFE_INLINE_HTML_TAGS:
            return False
        if re.search(r"\b(?:onclick|data-|class\s*=|style\s*=)", attrs, re.I):
            return False
    return True


def _strip_md_list_marker(md_line: str) -> str:
    return re.sub(r"^\s*(?:[-*]|\d+\.)\s+", "", str(md_line or "").strip())


def _inline_markup_signature(rendered_html: str) -> tuple[tuple[str, int], ...]:
    """Return a stable signature of inline formatting tags and link URLs in rendered_html."""
    counts: dict[str, int] = {}
    for m in re.finditer(r"<(strong|em|code)\b", rendered_html, re.I):
        key = m.group(1).lower()
        counts[key] = counts.get(key, 0) + 1
    for m in re.finditer(r'<a\s+href="([^"]+)"', rendered_html, re.I):
        key = f"a:{m.group(1)}"
        counts[key] = counts.get(key, 0) + 1
    return tuple(sorted(counts.items()))


def _has_inline_formatting_change(old_md: str, new_md: str) -> bool:
    """Detect whether inline Markdown bold/italic/code/link formatting changed between two lines."""
    sentinel = "&rsquo;&lsquo;&ldquo;&rdquo;&mdash;&ndash;"
    old_h = _markdown_inline_to_html(_strip_md_list_marker(old_md), sentinel)
    new_h = _markdown_inline_to_html(_strip_md_list_marker(new_md), sentinel)
    if _md_line_to_plain(old_md) == _md_line_to_plain(new_md):
        return old_h != new_h
    return _inline_markup_signature(old_h) != _inline_markup_signature(new_h)


def _strip_citations_with_spans(
    norm_src: str,
    spans: list[tuple[int, int]],
) -> tuple[str, list[tuple[int, int]]]:
    """Strip inline [N] citation markers from norm_src while preserving raw source span mapping."""
    if "[" not in norm_src:
        return norm_src, spans
    skip_mask = [False] * len(norm_src)
    for m in re.finditer(r"\s*\[\d+\]", norm_src):
        for k in range(m.start(), m.end()):
            skip_mask[k] = True
    out_chars: list[str] = []
    out_spans: list[tuple[int, int]] = []
    prev_space = True
    for ch, sp, skipped in zip(norm_src, spans, skip_mask):
        if skipped:
            continue
        if ch == " ":
            if not prev_space and out_chars:
                out_chars.append(" ")
                out_spans.append(sp)
                prev_space = True
        else:
            out_chars.append(ch)
            out_spans.append(sp)
            prev_space = False
    if out_chars and out_chars[-1] == " ":
        out_chars.pop()
        out_spans.pop()
    return "".join(out_chars), out_spans


def _find_html_enclosing_block(
    source_text: str,
    anchor_text: str,
    tag_names: tuple[str, ...],
) -> tuple[dict[str, Any] | None, str]:
    """Locate the unique enclosing HTML element (<p>, <li>, etc.) matching anchor_text."""
    anchor_clean = normalize_plain_text(anchor_text)
    if not anchor_clean or len(anchor_clean) < 4:
        return None, "Anchor paragraph is too short to match safely"

    win_start, win_end = find_lesson_content_span(source_text)
    norm_src, spans = project_html_visible(source_text, win_start, win_end)
    active_spans = spans
    block_start, block_err = _locate_pinned_block(norm_src, anchor_clean)
    matched_len = len(anchor_clean)
    if block_start is None:
        stripped = _strip_citations(anchor_clean)
        if stripped and len(stripped) >= 6:
            nc_src, nc_spans = _strip_citations_with_spans(norm_src, spans)
            block_start, block_err = _locate_pinned_block(nc_src, stripped)
            matched_len = len(stripped)
            active_spans = nc_spans
    if block_start is None or block_start + matched_len > len(active_spans):
        return None, block_err or "Anchor text not found in HTML"

    raw_s = active_spans[block_start][0]
    raw_e = active_spans[block_start + matched_len - 1][1]

    # Walk backward inside the content window to find the nearest enclosing opening tag in tag_names
    tag_alt = "|".join(re.escape(t) for t in tag_names)
    open_re = re.compile(rf"<({tag_alt})(?:\s[^>]*)?>", re.I)

    chosen: dict[str, Any] | None = None
    search_lo = max(win_start, raw_s - 4000)
    candidates = list(open_re.finditer(source_text, search_lo, raw_s + 1))
    for m in reversed(candidates):
        tname = m.group(1).lower()
        open_start = m.start()
        open_end = m.end()
        close_re = re.compile(rf"</{re.escape(tname)}\s*>", re.I)
        close_m = close_re.search(source_text, open_end, min(win_end, raw_e + 4000))
        if not close_m:
            continue
        if close_m.start() < raw_e:
            continue
        # Ensure there is no nested opening tag of the same kind between open_end and close_m.start()
        nested_re = re.compile(rf"<{re.escape(tname)}(?:\s|>)", re.I)
        if nested_re.search(source_text, open_end, close_m.start()):
            continue

        line_start = source_text.rfind("\n", 0, open_start) + 1
        indent_str = source_text[line_start:open_start]
        if not indent_str.isspace() and indent_str != "":
            indent_str = ""

        # Clone opening tag cleanly (strip any id="..." attribute so we never create duplicate IDs)
        open_tag = re.sub(r'\s+id\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', "", m.group(0), flags=re.I)
        inner_raw = source_text[open_end : close_m.start()]
        is_multiline = "\n" in inner_raw
        elem_vis, _ = project_html_visible(source_text, open_end, close_m.start())
        chosen = {
            "tag": tname,
            "elem_start": open_start,
            "elem_end": close_m.end(),
            "line_start": line_start,
            "indent": indent_str,
            "open_tag": open_tag,
            "close_tag": close_m.group(0),
            "inner_raw": inner_raw,
            "is_multiline": is_multiline,
            "inner_vis": elem_vis,
            "win_start": win_start,
            "win_end": win_end,
            "line_num": _line_number_at(source_text, open_start),
        }
        break

    if chosen is None:
        return None, f"Could not find enclosing <{'/'.join(tag_names)}> element for anchor text"
    return chosen, ""


def _apply_structural_edit_to_source(
    source_text: str,
    ed: dict[str, Any],
    *,
    kind: str,
) -> tuple[str, bool, int | None, str]:
    """Apply an insert_after, insert_before, delete, or replace_block op to HTML or Markdown."""
    op = str(ed.get("op") or "replace")
    block_kind = str(ed.get("block_kind") or "paragraph")
    anchor_text = str(ed.get("anchor_text") or "")
    new_md = str(ed.get("new_md") or ed.get("new_text") or "").strip()
    raw_new_mds = ed.get("new_mds")
    new_mds = (
        [str(x).strip() for x in raw_new_mds if str(x).strip()]
        if isinstance(raw_new_mds, list)
        else ([new_md] if new_md else [])
    )
    old_text = str(ed.get("old_text") or "")

    if kind == "markdown":
        lines = source_text.replace("\r\n", "\n").split("\n")
        if op == "replace_block":
            if not new_mds:
                return source_text, False, None, "Replacement block is empty"
            old_clean = normalize_plain_text(old_text)
            hits = [
                idx
                for idx, ln in enumerate(lines)
                if ln.strip() and normalize_plain_text(_md_line_to_plain(ln)) == old_clean
            ]
            if len(hits) != 1:
                return source_text, False, None, "Could not uniquely locate Markdown line to replace"
            pos = hits[0]
            if block_kind == "list_item":
                rep_lines = new_mds
            else:
                rep_lines = []
                for idx_m, m_line in enumerate(new_mds):
                    if idx_m > 0:
                        rep_lines.append("")
                    rep_lines.append(m_line)
            updated_lines = lines[:pos] + rep_lines + lines[pos + 1 :]
            return "\n".join(updated_lines), True, pos + 1, ""
        if op in ("insert_after", "insert_before"):
            anchor_clean = normalize_plain_text(anchor_text)
            hits = [
                idx
                for idx, ln in enumerate(lines)
                if ln.strip() and normalize_plain_text(_md_line_to_plain(ln)) == anchor_clean
            ]
            if len(hits) != 1:
                return source_text, False, None, "Could not uniquely locate Markdown anchor line"
            pos = hits[0]
            insert_block = [new_md] if block_kind == "list_item" else (["", new_md] if op == "insert_after" else [new_md, ""])
            if op == "insert_after":
                updated_lines = lines[: pos + 1] + insert_block + lines[pos + 1 :]
                return "\n".join(updated_lines), True, pos + 2, ""
            updated_lines = lines[:pos] + insert_block + lines[pos:]
            return "\n".join(updated_lines), True, pos + 1, ""
        if op == "delete":
            old_clean = normalize_plain_text(old_text)
            hits = [
                idx
                for idx, ln in enumerate(lines)
                if ln.strip() and normalize_plain_text(_md_line_to_plain(ln)) == old_clean
            ]
            if len(hits) != 1:
                return source_text, False, None, "Could not uniquely locate Markdown line to delete"
            pos = hits[0]
            end_pos = pos + 1
            if end_pos < len(lines) and not lines[end_pos].strip() and (pos == 0 or not lines[pos - 1].strip()):
                end_pos += 1
            updated_lines = lines[:pos] + lines[end_pos:]
            return "\n".join(updated_lines), True, pos + 1, ""
        return source_text, False, None, f"Unsupported edit operation: {op}"

    # HTML structural mirroring
    tag_names = ("li",) if block_kind == "list_item" else ("p",)

    if op == "replace_block":
        if not new_mds:
            return source_text, False, None, "Replacement text is empty"
        block, err = _find_html_enclosing_block(source_text, old_text, tag_names)
        if block is None:
            return source_text, False, None, err
        old_clean = normalize_plain_text(old_text)
        inner_clean = normalize_plain_text(block["inner_vis"])
        if _strip_citations(inner_clean) != _strip_citations(old_clean) and inner_clean != old_clean:
            return (
                source_text,
                False,
                block["line_num"],
                "HTML element contains additional text — edit in HTML source editor to stay safe",
            )
        inner_raw = block.get("inner_raw") or ""
        if not _html_inner_is_safe_inline(inner_raw):
            return (
                source_text,
                False,
                block["line_num"],
                "HTML element contains complex inline components — edit in HTML source editor",
            )
        surrounding = source_text[block["win_start"] : block["win_end"]]
        indent = block["indent"]
        rendered_elems: list[str] = []
        for idx_m, item_md in enumerate(new_mds):
            inline_md = _strip_md_list_marker(item_md) if block_kind == "list_item" else item_md
            body_html = _markdown_inline_to_html(
                inline_md,
                surrounding,
                existing_inner_html=inner_raw,
            )
            open_tag = block["open_tag"]
            if block["is_multiline"]:
                rendered_elems.append(f"{indent}{open_tag}\n{indent}  {body_html}\n{indent}{block['close_tag']}")
            else:
                rendered_elems.append(f"{indent}{open_tag}{body_html}{block['close_tag']}")
        replacement = "\n".join(rendered_elems)
        updated = source_text[: block["line_start"]] + replacement + source_text[block["elem_end"] :]
        if updated == source_text:
            return source_text, False, block["line_num"], "No HTML change needed"
        return updated, True, block["line_num"], ""

    if op in ("insert_after", "insert_before"):
        if not new_md:
            return source_text, False, None, "Inserted text is empty"
        block, err = _find_html_enclosing_block(source_text, anchor_text, tag_names)
        if block is None:
            return source_text, False, None, err

        # Strip Markdown list marker if inserting an <li>
        inline_md = new_md
        if block_kind == "list_item":
            inline_md = _strip_md_list_marker(inline_md)
        body_html = _markdown_inline_to_html(
            inline_md,
            source_text[block["win_start"] : block["win_end"]],
        )
        indent = block["indent"]
        if block["is_multiline"]:
            new_elem = f"{indent}{block['open_tag']}\n{indent}  {body_html}\n{indent}{block['close_tag']}"
        else:
            new_elem = f"{indent}{block['open_tag']}{body_html}{block['close_tag']}"

        if op == "insert_after":
            ins_at = block["elem_end"]
            updated = source_text[:ins_at] + "\n" + new_elem + source_text[ins_at:]
            return updated, True, block["line_num"] + 1, ""
        ins_at = block["line_start"]
        updated = source_text[:ins_at] + new_elem + "\n" + source_text[ins_at:]
        return updated, True, block["line_num"], ""

    if op == "delete":
        block, err = _find_html_enclosing_block(source_text, old_text, tag_names)
        if block is None:
            return source_text, False, None, err
        old_clean = normalize_plain_text(old_text)
        inner_clean = normalize_plain_text(block["inner_vis"])
        if _strip_citations(inner_clean) != _strip_citations(old_clean) and inner_clean != old_clean:
            return (
                source_text,
                False,
                block["line_num"],
                "HTML element contains additional text — delete in HTML editor to stay safe",
            )
        del_start = block["line_start"]
        del_end = block["elem_end"]
        if del_end < len(source_text) and source_text[del_end : del_end + 1] == "\n":
            del_end += 1
        updated = source_text[:del_start] + source_text[del_end:]
        return updated, True, block["line_num"], ""

    return source_text, False, None, f"Unsupported edit operation: {op}"


def apply_visible_text_edits(
    source_text: str,
    edits: list[dict[str, Any]],
    *,
    kind: str,
) -> dict[str, Any]:
    """Apply a batch of visible-text edits (replace, replace_block, insert, delete) to HTML or Markdown source."""
    current = source_text
    matched: list[dict[str, Any]] = []
    unmatched: list[dict[str, Any]] = []
    failed_ids: set[str] = set()

    for idx, ed in enumerate(edits):
        op = str(ed.get("op") or "replace")
        old_text = str(ed.get("old_text") or "")
        new_text = str(ed.get("new_text") or "")
        edit_id = str(ed.get("id") or f"edit-{idx + 1}")
        label = str(ed.get("section_heading") or ed.get("label") or f"Edit {idx + 1}")
        depends_on = str(ed.get("depends_on") or "")

        if depends_on and depends_on in failed_ids:
            failed_ids.add(edit_id)
            unmatched.append(
                {
                    "id": edit_id,
                    "op": op,
                    "label": label,
                    "line": None,
                    "reason": "Skipped because the preceding edit to its anchor paragraph could not be applied",
                    "old_preview": old_text[:120],
                    "new_preview": new_text[:120],
                }
            )
            continue

        if op in ("insert_after", "insert_before", "delete", "replace_block"):
            updated, ok, line_num, reason = _apply_structural_edit_to_source(
                current, ed, kind=kind
            )
        else:
            block_kind = str(ed.get("block_kind") or "")
            new_md = str(ed.get("new_md") or "").strip()
            new_html = str(ed.get("new_html") or "").strip()
            tag_name = str(ed.get("tag_name") or "").strip().lower()
            fmt_changed = bool(ed.get("formatting_changed"))
            # If Quick Edit inline HTML formatting changed (bold/link), patch the enclosing block
            # in HTML and mirror **bold** / [text](url) into companion Markdown.
            if fmt_changed and new_html:
                updated, ok, line_num, reason = _apply_quick_edit_html_to_source(
                    current, old_text, new_html, tag_name, kind=kind
                )
                if not ok and normalize_plain_text(old_text) != normalize_plain_text(new_text):
                    updated, ok, line_num, reason = _apply_single_edit_to_source(
                        current, old_text, new_text, kind=kind
                    )
            # If inline Markdown formatting changed (bold/italic/link) on a simple HTML block,
            # replace the enclosing block so formatting updates mirror cleanly too.
            elif kind == "html" and fmt_changed and new_md and block_kind in ("paragraph", "list_item"):
                block_ed = {**ed, "op": "replace_block", "new_mds": [new_md]}
                updated, ok, line_num, reason = _apply_structural_edit_to_source(
                    current, block_ed, kind=kind
                )
                if not ok:
                    updated, ok, line_num, reason = _apply_single_edit_to_source(
                        current, old_text, new_text, kind=kind
                    )
            else:
                updated, ok, line_num, reason = _apply_single_edit_to_source(
                    current, old_text, new_text, kind=kind
                )
                # Fallback: if a wording edit crossed inline HTML tags (links, bold, italics),
                # cleanly replace the enclosing simple block while preserving citations and attributes.
                if not ok and kind == "html" and "crosses inline HTML tags" in (reason or ""):
                    if new_html:
                        h_updated, h_ok, h_line, h_reason = _apply_quick_edit_html_to_source(
                            current, old_text, new_html, tag_name, kind=kind
                        )
                        if h_ok:
                            updated, ok, line_num, reason = h_updated, h_ok, h_line, h_reason
                    elif new_md and block_kind in ("paragraph", "list_item"):
                        block_ed = {**ed, "op": "replace_block", "new_mds": [new_md]}
                        b_updated, b_ok, b_line, b_reason = _apply_structural_edit_to_source(
                            current, block_ed, kind=kind
                        )
                        if b_ok:
                            updated, ok, line_num, reason = b_updated, b_ok, b_line, b_reason

        if ok:
            current = updated
            matched.append(
                {
                    "id": edit_id,
                    "op": op,
                    "label": label,
                    "line": line_num,
                    "old_preview": old_text[:120],
                    "new_preview": new_text[:120],
                }
            )
        else:
            failed_ids.add(edit_id)
            unmatched.append(
                {
                    "id": edit_id,
                    "op": op,
                    "label": label,
                    "line": line_num,
                    "reason": reason or "Could not match wording safely",
                    "old_preview": old_text[:120],
                    "new_preview": new_text[:120],
                }
            )

    return {
        "original": source_text,
        "proposed": current,
        "changed": current != source_text,
        "matched": matched,
        "unmatched": unmatched,
    }


def _md_line_to_plain(line: str) -> str:
    vis, _ = project_markdown_visible(line)
    return vis


def _split_md_table_cells(line: str) -> list[str]:
    trimmed = line.strip()
    if trimmed.startswith("|"):
        trimmed = trimmed[1:]
    if trimmed.endswith("|"):
        trimmed = trimmed[:-1]
    cells: list[str] = []
    cur: list[str] = []
    i = 0
    while i < len(trimmed):
        if trimmed[i] == "\\" and i + 1 < len(trimmed) and trimmed[i + 1] == "|":
            cur.append("|")
            i += 2
        elif trimmed[i] == "|":
            cells.append("".join(cur).strip())
            cur = []
            i += 1
        else:
            cur.append(trimmed[i])
            i += 1
    cells.append("".join(cur).strip())
    return cells


def _classify_md_line(line: str) -> str:
    stripped = line.strip()
    if not stripped:
        return "blank"
    if MD_SKIP_LINE_RE.match(line):
        return "skip"
    if stripped.startswith("|") and "|" in stripped[1:]:
        return "table"
    if re.match(r"^#{1,6}\s+", stripped):
        return "heading"
    if re.match(r"^\s*(?:[-*]|\d+\.)\s+", line):
        return "list_item"
    if stripped.startswith(">"):
        return "blockquote"
    if stripped.startswith("```"):
        return "code"
    return "paragraph"


def _find_md_anchor(
    old_lines: list[str],
    start_idx: int,
    direction: int,
    target_kind: str,
) -> tuple[str, str] | None:
    """Scan backward (-1) or forward (+1) in old_lines to find a matching-kind anchor line."""
    idx = start_idx
    steps = 0
    while 0 <= idx < len(old_lines) and steps < 20:
        kind = _classify_md_line(old_lines[idx])
        if kind in ("blank", "skip"):
            idx += direction
            steps += 1
            continue
        if kind == target_kind:
            plain = _md_line_to_plain(old_lines[idx])
            if plain and len(plain) >= 8:
                return plain, old_lines[idx]
        # Stop scanning past a heading or structural boundary so we don't insert into the wrong section
        break
    return None


def extract_markdown_text_edits(old_md: str, new_md: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract mirrorable wording, paragraph, and list-item edits between old_md and new_md.

    Returns (edits, skipped_notes).
    """
    old_lines = old_md.replace("\r\n", "\n").split("\n")
    new_lines = new_md.replace("\r\n", "\n").split("\n")
    sm = difflib.SequenceMatcher(a=old_lines, b=new_lines, autojunk=False)

    edits: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    edit_idx = 0

    def _emit_insertions(added_lines: list[str], before_idx: int, after_idx: int) -> None:
        nonlocal edit_idx
        last_anchor_by_kind: dict[str, str] = {}
        for nl in added_lines:
            lkind = _classify_md_line(nl)
            plain = _md_line_to_plain(nl)
            if lkind not in ("paragraph", "list_item") or not plain:
                skipped.append(
                    {
                        "label": f"Inserted near line {before_idx + 1}",
                        "reason": "Added structural block (heading, table, or code) — update HTML separately",
                    }
                )
                continue

            if lkind in last_anchor_by_kind:
                edit_idx += 1
                edits.append(
                    {
                        "id": f"md-edit-{edit_idx}",
                        "op": "insert_after",
                        "block_kind": lkind,
                        "label": f"Inserted {lkind.replace('_', ' ')} near line {before_idx + 1}",
                        "anchor_text": last_anchor_by_kind[lkind],
                        "old_text": "",
                        "new_text": plain,
                        "new_md": nl.strip(),
                    }
                )
                last_anchor_by_kind[lkind] = plain
                continue

            prev_anchor = _find_md_anchor(old_lines, before_idx - 1, -1, lkind)
            if prev_anchor is not None:
                edit_idx += 1
                edits.append(
                    {
                        "id": f"md-edit-{edit_idx}",
                        "op": "insert_after",
                        "block_kind": lkind,
                        "label": f"Inserted {lkind.replace('_', ' ')} after line {before_idx}",
                        "anchor_text": prev_anchor[0],
                        "old_text": "",
                        "new_text": plain,
                        "new_md": nl.strip(),
                    }
                )
                last_anchor_by_kind[lkind] = plain
                continue

            next_anchor = _find_md_anchor(old_lines, after_idx, +1, lkind)
            if next_anchor is not None:
                edit_idx += 1
                edits.append(
                    {
                        "id": f"md-edit-{edit_idx}",
                        "op": "insert_before",
                        "block_kind": lkind,
                        "label": f"Inserted {lkind.replace('_', ' ')} before line {after_idx + 1}",
                        "anchor_text": next_anchor[0],
                        "old_text": "",
                        "new_text": plain,
                        "new_md": nl.strip(),
                    }
                )
                last_anchor_by_kind[lkind] = plain
                continue

            skipped.append(
                {
                    "label": f"Inserted near line {before_idx + 1}",
                    "reason": "Could not find a neighboring paragraph or list item to anchor this insertion in HTML",
                }
            )

    def _emit_deletions(removed_lines: list[str], start_line: int) -> None:
        nonlocal edit_idx
        for off, ol in enumerate(removed_lines):
            lkind = _classify_md_line(ol)
            plain = _md_line_to_plain(ol)
            if lkind in ("paragraph", "list_item") and plain and len(plain) >= 8:
                edit_idx += 1
                edits.append(
                    {
                        "id": f"md-edit-{edit_idx}",
                        "op": "delete",
                        "block_kind": lkind,
                        "label": f"Deleted {lkind.replace('_', ' ')} at line {start_line + off + 1}",
                        "old_text": plain,
                        "new_text": "",
                    }
                )
            else:
                skipped.append(
                    {
                        "label": f"Deleted line {start_line + off + 1}",
                        "reason": "Removed structural block — update HTML separately",
                    }
                )

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue

        if tag == "replace" and (i2 - i1) == (j2 - j1):
            for offset in range(i2 - i1):
                ol = old_lines[i1 + offset]
                nl = new_lines[j1 + offset]
                if ol == nl:
                    continue
                if MD_SKIP_LINE_RE.match(ol) or MD_SKIP_LINE_RE.match(nl):
                    skipped.append(
                        {
                            "label": f"Line {i1 + offset + 1}",
                            "reason": "Component or media annotation marker (not learner-facing HTML text)",
                        }
                    )
                    continue

                # Handle Markdown table rows cell by cell
                if "|" in ol and "|" in nl and ol.strip().startswith("|") and nl.strip().startswith("|"):
                    o_cells = _split_md_table_cells(ol)
                    n_cells = _split_md_table_cells(nl)
                    if len(o_cells) == len(n_cells):
                        for c_idx, (oc, nc) in enumerate(zip(o_cells, n_cells)):
                            if oc == nc:
                                continue
                            op = _md_line_to_plain(oc)
                            np = _md_line_to_plain(nc)
                            if op and np and op != np:
                                edit_idx += 1
                                edits.append(
                                    {
                                        "id": f"md-edit-{edit_idx}",
                                        "op": "replace",
                                        "label": f"Table row line {i1 + offset + 1}, col {c_idx + 1}",
                                        "old_text": op,
                                        "new_text": np,
                                    }
                                )
                        continue

                op = _md_line_to_plain(ol)
                np = _md_line_to_plain(nl)
                lkind = _classify_md_line(nl)
                fmt_changed = lkind in ("paragraph", "list_item") and _has_inline_formatting_change(ol, nl)
                if op and np and op != np:
                    edit_idx += 1
                    edits.append(
                        {
                            "id": f"md-edit-{edit_idx}",
                            "op": "replace",
                            "block_kind": lkind,
                            "label": f"Line {i1 + offset + 1}",
                            "old_text": op,
                            "new_text": np,
                            "old_md": ol.strip(),
                            "new_md": nl.strip(),
                            "formatting_changed": fmt_changed,
                        }
                    )
                elif op and np and op == np and fmt_changed:
                    edit_idx += 1
                    edits.append(
                        {
                            "id": f"md-edit-{edit_idx}",
                            "op": "replace_block",
                            "block_kind": lkind,
                            "label": f"Formatting update at line {i1 + offset + 1}",
                            "old_text": op,
                            "new_text": np,
                            "old_md": ol.strip(),
                            "new_md": nl.strip(),
                            "new_mds": [nl.strip()],
                        }
                    )
                elif op and not np:
                    _emit_deletions([ol], i1 + offset)
                elif not op and np:
                    _emit_insertions([nl], i1 + offset, i1 + offset + 1)
                elif op != np:
                    skipped.append(
                        {
                            "label": f"Line {i1 + offset + 1}",
                            "reason": "Blank or formatting-only change not auto-mirrored to HTML",
                        }
                    )
        else:
            old_nonempty = [l for l in old_lines[i1:i2] if l.strip() and not MD_SKIP_LINE_RE.match(l)]
            new_nonempty = [l for l in new_lines[j1:j2] if l.strip() and not MD_SKIP_LINE_RE.match(l)]
            if not old_nonempty and not new_nonempty:
                continue

            if not old_nonempty and new_nonempty:
                _emit_insertions(new_nonempty, i1, i2)
                continue

            if old_nonempty and not new_nonempty:
                _emit_deletions(old_nonempty, i1)
                continue

            # Uneven replace (e.g., 1 paragraph split into 2, or 1 paragraph edited + new paragraph added)
            all_simple = all(
                _classify_md_line(l) in ("paragraph", "list_item")
                for l in (old_nonempty + new_nonempty)
            )
            if all_simple:
                # Atomic 1-to-N block replacement (paragraph split or edit + follow-up paragraph(s)):
                # replaces the enclosing HTML element in one step so a failed trim can never duplicate text.
                if (
                    len(old_nonempty) == 1
                    and len(new_nonempty) >= 2
                    and all(_classify_md_line(nl) == _classify_md_line(old_nonempty[0]) for nl in new_nonempty)
                ):
                    ol0 = old_nonempty[0]
                    okind0 = _classify_md_line(ol0)
                    op0 = _md_line_to_plain(ol0)
                    np_joined = " ".join(_md_line_to_plain(nl) for nl in new_nonempty if _md_line_to_plain(nl))
                    if op0 and np_joined:
                        edit_idx += 1
                        edits.append(
                            {
                                "id": f"md-edit-{edit_idx}",
                                "op": "replace_block",
                                "block_kind": okind0,
                                "label": f"Updated {okind0.replace('_', ' ')} at line {i1 + 1}",
                                "old_text": op0,
                                "old_md": ol0.strip(),
                                "new_text": np_joined,
                                "new_mds": [nl.strip() for nl in new_nonempty],
                            }
                        )
                        continue

                used_new: set[int] = set()
                matched_pairs: list[tuple[int, int]] = []
                for oi, ol in enumerate(old_nonempty):
                    o_plain = _md_line_to_plain(ol)
                    o_kind = _classify_md_line(ol)
                    best_ni = -1
                    best_score = 0.0
                    for ni, nl in enumerate(new_nonempty):
                        if ni in used_new or _classify_md_line(nl) != o_kind:
                            continue
                        n_plain = _md_line_to_plain(nl)
                        ratio = difflib.SequenceMatcher(a=o_plain, b=n_plain, autojunk=False).ratio()
                        if ratio > best_score:
                            best_score = ratio
                            best_ni = ni
                    if best_ni != -1 and best_score >= 0.45:
                        used_new.add(best_ni)
                        matched_pairs.append((oi, best_ni))

                matched_old = {oi for oi, _ in matched_pairs}
                # 1. Apply in-place wording replacements for matched pairs
                last_anchor_by_kind: dict[str, str] = {}
                last_edit_id_by_kind: dict[str, str] = {}
                for oi, ni in matched_pairs:
                    ol = old_nonempty[oi]
                    nl = new_nonempty[ni]
                    op = _md_line_to_plain(ol)
                    np = _md_line_to_plain(nl)
                    lkind = _classify_md_line(nl)
                    fmt_changed = _has_inline_formatting_change(ol, nl)
                    if op and np and op != np:
                        edit_idx += 1
                        eid = f"md-edit-{edit_idx}"
                        edits.append(
                            {
                                "id": eid,
                                "op": "replace",
                                "block_kind": lkind,
                                "label": f"Line {i1 + oi + 1}",
                                "old_text": op,
                                "new_text": np,
                                "old_md": ol.strip(),
                                "new_md": nl.strip(),
                                "formatting_changed": fmt_changed,
                            }
                        )
                        last_edit_id_by_kind[lkind] = eid
                    elif op and np and op == np and fmt_changed:
                        edit_idx += 1
                        eid = f"md-edit-{edit_idx}"
                        edits.append(
                            {
                                "id": eid,
                                "op": "replace_block",
                                "block_kind": lkind,
                                "label": f"Formatting update at line {i1 + oi + 1}",
                                "old_text": op,
                                "new_text": np,
                                "old_md": ol.strip(),
                                "new_md": nl.strip(),
                                "new_mds": [nl.strip()],
                            }
                        )
                        last_edit_id_by_kind[lkind] = eid
                    if np:
                        last_anchor_by_kind[lkind] = np

                # 2. Emit deletions for unmatched old lines (dependent on paired edit if merging)
                unmatched_old = [ol for oi, ol in enumerate(old_nonempty) if oi not in matched_old]
                if unmatched_old:
                    prev_len = len(edits)
                    _emit_deletions(unmatched_old, i1)
                    for new_ed in edits[prev_len:]:
                        dep = last_edit_id_by_kind.get(str(new_ed.get("block_kind") or ""))
                        if dep:
                            new_ed["depends_on"] = dep

                # 3. Emit insertions for unmatched new lines (anchored to matched sibling if present)
                unmatched_new = [nl for ni, nl in enumerate(new_nonempty) if ni not in used_new]
                if unmatched_new:
                    remaining_for_fallback: list[str] = []
                    for nl in unmatched_new:
                        lkind = _classify_md_line(nl)
                        plain = _md_line_to_plain(nl)
                        if lkind in last_anchor_by_kind and plain:
                            edit_idx += 1
                            eid = f"md-edit-{edit_idx}"
                            ins_ed: dict[str, Any] = {
                                "id": eid,
                                "op": "insert_after",
                                "block_kind": lkind,
                                "label": f"Inserted {lkind.replace('_', ' ')} near line {i1 + 1}",
                                "anchor_text": last_anchor_by_kind[lkind],
                                "old_text": "",
                                "new_text": plain,
                                "new_md": nl.strip(),
                            }
                            dep = last_edit_id_by_kind.get(lkind)
                            if dep:
                                ins_ed["depends_on"] = dep
                            edits.append(ins_ed)
                            last_anchor_by_kind[lkind] = plain
                            last_edit_id_by_kind[lkind] = eid
                        else:
                            remaining_for_fallback.append(nl)
                    if remaining_for_fallback:
                        _emit_insertions(remaining_for_fallback, i1, i2)
            else:
                skipped.append(
                    {
                        "label": f"Lines {i1 + 1}–{max(i1 + 1, i2)}",
                        "reason": "Added, deleted, or restructured lines — update HTML separately or add a Review Queue item",
                    }
                )

    return edits, skipped


def locate_html_line_hint(html_text: str, quoted_text: str = "", section_heading: str = "") -> str:
    """Locate a quoted phrase or section heading inside LESSON CONTENT and return e.g. 'L16323'."""
    win_start, win_end = find_lesson_content_span(html_text)
    norm_src, spans = project_html_visible(html_text, win_start, win_end)
    if not spans:
        return ""

    for candidate in (quoted_text, section_heading):
        q = normalize_plain_text(candidate or "")
        if len(q) < 4:
            continue
        idx = norm_src.find(q)
        if idx == -1 and len(q) > 80:
            idx = norm_src.find(q[:80])
            q_len = 80
        else:
            q_len = len(q)
        if idx != -1 and idx + q_len <= len(spans):
            raw_s = spans[idx][0]
            raw_e = spans[idx + q_len - 1][1]
            ln_s = _line_number_at(html_text, raw_s)
            ln_e = _line_number_at(html_text, raw_e)
            return f"L{ln_s}" if ln_s == ln_e else f"L{ln_s}–L{ln_e}"
    return ""


# =========================================================================
# PERSISTENT COURSE-WIDE REVIEW QUEUE (OUTSIDE GITHUB REPO)
# =========================================================================
def review_file_path(course_code: str) -> Path:
    safe_code = re.sub(r"[^A-Za-z0-9._-]+", "_", course_code.strip()) or "course"
    return (REVIEWS_DIR / f"{safe_code}.json").resolve()


def load_course_reviews(course_code: str) -> list[dict[str, Any]]:
    path = review_file_path(course_code)
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        items = data.get("items", []) if isinstance(data, dict) else []
        return [it for it in items if isinstance(it, dict)]
    except Exception:
        return []


def save_course_reviews(course_code: str, items: list[dict[str, Any]]) -> Path:
    path = review_file_path(course_code)
    payload = {
        "course_code": course_code,
        "updated_at": dt.datetime.now(tz=dt.timezone.utc).isoformat(),
        "items": items,
    }
    _atomic_write_json(path, payload)
    return path


def review_counts(items: list[dict[str, Any]]) -> tuple[int, int]:
    open_count = sum(1 for it in items if it.get("status", "open") != "resolved")
    resolved_count = len(items) - open_count
    return open_count, resolved_count


def add_course_review(
    course_code: str,
    *,
    page_filename: str,
    page_label: str,
    markdown_file: str,
    section_heading: str,
    quoted_text: str,
    target_summary: str,
    category: str,
    note: str,
    line_hint: str = "",
) -> tuple[dict[str, Any], list[dict[str, Any]], Path]:
    now = dt.datetime.now(tz=dt.timezone.utc).isoformat()
    valid_cat = category if category in ("structural", "visual", "content", "other") else "structural"
    item = {
        "id": f"rev-{uuid.uuid4().hex[:8]}",
        "page_filename": page_filename,
        "page_label": page_label or page_filename,
        "markdown_file": markdown_file,
        "section_heading": section_heading.strip(),
        "quoted_text": quoted_text.strip()[:400],
        "target_summary": target_summary.strip()[:200],
        "line_hint": line_hint,
        "category": valid_cat,
        "note": note.strip(),
        "status": "open",
        "created_at": now,
        "updated_at": now,
    }
    with _get_review_lock(course_code):
        items = load_course_reviews(course_code)
        items.insert(0, item)
        path = save_course_reviews(course_code, items)
    return item, items, path


def update_course_review(
    course_code: str,
    review_id: str,
    updates: dict[str, Any],
) -> tuple[dict[str, Any] | None, list[dict[str, Any]], Path]:
    now = dt.datetime.now(tz=dt.timezone.utc).isoformat()
    with _get_review_lock(course_code):
        items = load_course_reviews(course_code)
        found: dict[str, Any] | None = None
        for it in items:
            if it.get("id") == review_id:
                if "status" in updates and updates["status"] in ("open", "resolved"):
                    it["status"] = updates["status"]
                if "note" in updates and isinstance(updates["note"], str) and updates["note"].strip():
                    it["note"] = updates["note"].strip()
                if "category" in updates and updates["category"] in ("structural", "visual", "content", "other"):
                    it["category"] = updates["category"]
                if "section_heading" in updates and isinstance(updates["section_heading"], str):
                    it["section_heading"] = updates["section_heading"].strip()
                it["updated_at"] = now
                found = it
                break
        path = save_course_reviews(course_code, items) if found is not None else review_file_path(course_code)
    return found, items, path


def delete_course_review(
    course_code: str,
    review_id: str,
) -> tuple[bool, list[dict[str, Any]], Path]:
    with _get_review_lock(course_code):
        items = load_course_reviews(course_code)
        next_items = [it for it in items if it.get("id") != review_id]
        deleted = len(next_items) != len(items)
        path = save_course_reviews(course_code, next_items) if deleted else review_file_path(course_code)
    return deleted, next_items, path
