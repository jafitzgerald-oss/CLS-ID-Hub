#!/usr/bin/env python3
"""Partner Enablement Component Swap Preview & Source Transformer.

Extracts structured content from standard lesson HTML components (tables,
comparison boards, horizontal tabs, topic breakdowns, progressive steppers,
reference card stacks, callouts, FAQs, checklists, lists, and paragraphs) and
renders canonical Partner Enablement HTML for live in-place preview and safe
diff-reviewed saving, plus catalog metadata for bespoke diagrams and widgets.
"""

from __future__ import annotations

import html
import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import sync_engine

LIVE_COMPONENTS: list[dict[str, Any]] = [
    {
        "id": "table_5e",
        "code": "5E",
        "name": "Structured reference table",
        "short_desc": "Multi-column table with sticky headers for scanning dimensions side by side.",
        "md_marker": "Component 5E: .comparison-table-wrapper > table.google-table (structured reference table)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "comparison_2col_5c",
        "code": "5C",
        "name": "2-column comparison board",
        "short_desc": "Side-by-side Blue and Green feature cards contrasting two options.",
        "md_marker": "Component 5C: .product-comparison-board (2-column side-by-side comparison cards)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "comparison_3col_5d",
        "code": "5D",
        "name": "3-column comparison board",
        "short_desc": "Three color-coded cards (Blue, Green, Yellow) contrasting three models.",
        "md_marker": "Component 5D: .product-comparison-board (3-column side-by-side comparison cards)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "tabs_5h",
        "code": "5H",
        "name": "Horizontal tabbed switcher",
        "short_desc": "Compact interactive tabs for switching between 2-5 sibling modes or items.",
        "md_marker": "Component 5H: .lesson-tabs-card (horizontal tabbed content switcher)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "topic_breakdown_3",
        "code": "3",
        "name": "Topic breakdown list",
        "short_desc": "Numbered concept cards with clear subheadings, lead sentence, and bullets.",
        "md_marker": "Component 3: .topic-breakdown-list (structured numbered topic breakdown)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "progressive_steps_4f",
        "code": "4F",
        "name": "Progressive step-through",
        "short_desc": "Reveals sequential steps one at a time with Next step and Show all controls.",
        "md_marker": "Component 4F: .progressive-steps-card (progressive step-through list)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "ref_cards_5a",
        "code": "5A",
        "name": "Reference card stack",
        "short_desc": "Developer-docs style bordered card with grouped property rows.",
        "md_marker": "Component 5A: .gdoc-ref-stack (developer reference card stack)",
        "mode": "live",
        "group": "layout",
    },
    {
        "id": "checklist_5f",
        "code": "5F",
        "name": "Checklist cards",
        "short_desc": "Interactive checkable cards for actionable review or readiness steps.",
        "md_marker": "Component 5F: .checklist-card-stack (interactive checklist cards)",
        "mode": "live",
        "group": "callout",
    },
    {
        "id": "faq_5g",
        "code": "5G",
        "name": "Collapsible FAQ card",
        "short_desc": "Question-first disclosure card that hides the answer until clicked.",
        "md_marker": "Component 5G: .faq-card (question-first collapsible FAQ card)",
        "mode": "live",
        "group": "callout",
    },
    {
        "id": "admonition_note",
        "code": "4A",
        "name": "Note callout box",
        "short_desc": "Clean blue architectural context callout for key takeaways.",
        "md_marker": "Component 4A: .admonition.note (blue note callout box)",
        "mode": "live",
        "group": "callout",
    },
    {
        "id": "admonition_security",
        "code": "4A",
        "name": "Security guardrail callout",
        "short_desc": "Shield-icon callout highlighting defense-in-depth rules or trust boundaries.",
        "md_marker": "Component 4A: .admonition.security (security guardrail callout box)",
        "mode": "live",
        "group": "callout",
    },
    {
        "id": "admonition_warning",
        "code": "4A",
        "name": "Warning callout box",
        "short_desc": "High-attention caution callout for production pitfalls and failure modes.",
        "md_marker": "Component 4A: .admonition.warning (warning callout box)",
        "mode": "live",
        "group": "callout",
    },
]

CATALOG_WIDGETS: list[dict[str, Any]] = [
    {
        "id": "diagram_4a",
        "code": "4A",
        "name": "Interactive Architecture Flowchart",
        "short_desc": "4-quadrant spatial actor flowchart with step dots, Prev/Next, and Step Inspector.",
        "catalog_anchor": "oauth-flow-demo",
        "catalog_marker": "COMPONENT: 4A.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "diagram_4b",
        "code": "4B",
        "name": "Scroll-Synchronized Sequence Diagram",
        "short_desc": "Multi-hop lifeline sequence diagram that animates steps as the learner scrolls.",
        "catalog_anchor": "sequence-diagram-demo",
        "catalog_marker": "COMPONENT: 4B.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "diagram_4c",
        "code": "4C",
        "name": "Horizontal Span Waterfall Chart",
        "short_desc": "Cloud Trace style parent-child execution timeline for inspecting agent latency and hops.",
        "catalog_anchor": "waterfall-demo",
        "catalog_marker": "COMPONENT: 4C.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "diagram_4d",
        "code": "4D",
        "name": "Step-Through Process / Decision Diagram",
        "short_desc": "Interactive multi-stage walkthrough diagram pairing stages with focused explanations.",
        "catalog_anchor": "process-walkthrough-demo",
        "catalog_marker": "COMPONENT: 4D.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "diagram_4e",
        "code": "4E",
        "name": "Interactive State Machine Explorer",
        "short_desc": "Click through lifecycle states and transitions to inspect allowed vs. blocked paths.",
        "catalog_anchor": "state-machine-demo",
        "catalog_marker": "COMPONENT: 4E.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "diagram_4g",
        "code": "4G",
        "name": "Interactive Agent Architecture Grid",
        "short_desc": "Clickable multi-agent pipeline grid showing how roles and boundaries connect.",
        "catalog_anchor": "agent-pipeline-demo",
        "catalog_marker": "COMPONENT: 4G.",
        "mode": "queue",
        "group": "diagram",
    },
    {
        "id": "widget_5i",
        "code": "5I",
        "name": "Interactive Parameter / Threshold Simulator",
        "short_desc": "Live sliders or toggles that let learners test how policy settings change outcomes.",
        "catalog_anchor": "param-simulator-demo",
        "catalog_marker": "COMPONENT: 5I.",
        "mode": "queue",
        "group": "widget",
    },
    {
        "id": "kc_6a",
        "code": "6A",
        "name": "Multiple-Choice Knowledge Check",
        "short_desc": "Interactive scenario question with hidden answer reveal and per-option rationales.",
        "catalog_anchor": "kc-choice-demo",
        "catalog_marker": "COMPONENT: 6A.",
        "mode": "queue",
        "group": "assessment",
    },
    {
        "id": "kc_7a",
        "code": "7A",
        "name": "Category Sorting Knowledge Check",
        "short_desc": "Interactive classification check where learners assign scenarios to categories.",
        "catalog_anchor": "kc-classify-demo",
        "catalog_marker": "COMPONENT: 7A.",
        "mode": "queue",
        "group": "assessment",
    },
    {
        "id": "kc_7b",
        "code": "7B",
        "name": "Sequence Ordering Knowledge Check",
        "short_desc": "Interactive ordering exercise where learners put defense or execution steps in order.",
        "catalog_anchor": "kc-order-demo",
        "catalog_marker": "COMPONENT: 7B.",
        "mode": "queue",
        "group": "assessment",
    },
]

LIVE_COMPONENT_MAP = {c["id"]: c for c in LIVE_COMPONENTS}
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}


def get_catalog_path(repo_dir: Path) -> Path | None:
    cand = (
        repo_dir
        / "skills"
        / "pls_course_skills"
        / "lesson-html-writer"
        / "references"
        / "component_catalog.html"
    )
    return cand if cand.is_file() else None


def resolve_catalog_anchors(repo_dir: Path) -> list[dict[str, Any]]:
    """Enrich catalog widget metadata with real element IDs from component_catalog.html."""
    catalog_path = get_catalog_path(repo_dir)
    text = ""
    if catalog_path:
        try:
            text = catalog_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            text = ""

    enriched: list[dict[str, Any]] = []
    for widget in CATALOG_WIDGETS:
        item = dict(widget)
        anchor = ""
        if text:
            marker_pos = text.find(widget["catalog_marker"])
            if marker_pos != -1:
                window = text[marker_pos : marker_pos + 1800]
                m_id = re.search(r'\bid="([^"]+)"', window)
                if m_id:
                    anchor = m_id.group(1)
        item["catalog_anchor"] = anchor
        item["catalog_url"] = (
            f"/api/component-catalog#{anchor}" if anchor else "/api/component-catalog"
        )
        enriched.append(item)
    return enriched


def get_component_registry(repo_dir: Path) -> dict[str, Any]:
    return {
        "catalog_available": get_catalog_path(repo_dir) is not None,
        "catalog_url": "/api/component-catalog",
        "live_components": LIVE_COMPONENTS,
        "catalog_widgets": resolve_catalog_anchors(repo_dir),
    }


def _slugify(text: str, fallback: str = "section") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return (slug[:42] or fallback).strip("-")


def _strip_tags(raw_html: str) -> str:
    no_scripts = re.sub(r"<(script|style|svg)\b[^>]*>.*?</\1>", " ", raw_html, flags=re.I | re.S)
    no_tips = re.sub(r'<span\b[^>]*\bglossary-card\b[^>]*>.*?</span>\s*</span>', " ", no_scripts, flags=re.I | re.S)
    plain = re.sub(r"<[^>]+>", " ", no_tips)
    return re.sub(r"\s+", " ", html.unescape(plain)).strip()


def _clean_inline_html(raw_html: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_html or "")).strip()
    return cleaned


def detect_component_type(block_html: str) -> str:
    low = block_html[:600].lower()
    if "product-comparison-board" in low:
        return "comparison_3col_5d" if "card-col-3" in block_html.lower() else "comparison_2col_5c"
    if "lesson-tabs-card" in low:
        return "tabs_5h"
    if "progressive-steps-card" in low:
        return "progressive_steps_4f"
    if "topic-breakdown-list" in low:
        return "topic_breakdown_3"
    if "gdoc-ref-stack" in low or "gdoc-ref-card" in low:
        return "ref_cards_5a"
    if "checklist-card-stack" in low or "checklist-card" in low:
        return "checklist_5f"
    if "faq-card" in low or "faq-disclosure" in low:
        return "faq_5g"
    if "admonition" in low:
        if "warning" in low:
            return "admonition_warning"
        if "security" in low:
            return "admonition_security"
        return "admonition_note"
    if "google-table" in low or "<table" in low:
        return "table_5e"
    return "generic"


class _SimpleDOMNode:
    def __init__(self, tag: str, attrs: dict[str, str]):
        self.tag = tag
        self.attrs = attrs
        self.children: list[_SimpleDOMNode | str] = []

    @property
    def classes(self) -> set[str]:
        return set((self.attrs.get("class") or "").split())

    def inner_html(self) -> str:
        parts: list[str] = []
        for ch in self.children:
            if isinstance(ch, str):
                parts.append(ch)
            else:
                parts.append(ch.outer_html())
        return "".join(parts)

    def outer_html(self) -> str:
        attr_str = "".join(
            f' {k}="{html.escape(v, quote=True)}"' if v is not None else f" {k}"
            for k, v in self.attrs.items()
        )
        if self.tag in VOID_TAGS:
            return f"<{self.tag}{attr_str}>"
        return f"<{self.tag}{attr_str}>{self.inner_html()}</{self.tag}>"

    def text(self) -> str:
        return _strip_tags(self.inner_html())

    def find_all(self, *, tag: str | None = None, cls: str | None = None) -> list[_SimpleDOMNode]:
        out: list[_SimpleDOMNode] = []
        for ch in self.children:
            if isinstance(ch, _SimpleDOMNode):
                if (tag is None or ch.tag == tag) and (cls is None or cls in ch.classes):
                    out.append(ch)
                out.extend(ch.find_all(tag=tag, cls=cls))
        return out

    def find_first(self, *, tag: str | None = None, cls: str | None = None) -> _SimpleDOMNode | None:
        hits = self.find_all(tag=tag, cls=cls)
        return hits[0] if hits else None


class _TreeBuilder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.root = _SimpleDOMNode("root", {})
        self.stack: list[_SimpleDOMNode] = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k: ("" if v is None else v) for k, v in attrs}
        node = _SimpleDOMNode(tag.lower(), attr_map)
        self.stack[-1].children.append(node)
        if tag.lower() not in VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k: ("" if v is None else v) for k, v in attrs}
        node = _SimpleDOMNode(tag.lower(), attr_map)
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        for idx in range(len(self.stack) - 1, 0, -1):
            if self.stack[idx].tag == t:
                del self.stack[idx:]
                break

    def handle_data(self, data: str) -> None:
        self.stack[-1].children.append(data)

    def handle_entityref(self, name: str) -> None:
        self.stack[-1].children.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        self.stack[-1].children.append(f"&#{name};")


def _parse_dom(snippet: str) -> _SimpleDOMNode:
    parser = _TreeBuilder()
    parser.feed(snippet)
    parser.close()
    return parser.root


def extract_structured_block(block_html: str, section_heading: str = "") -> dict[str, Any]:
    """Parse an existing lesson component HTML snippet into a universal structured model."""
    detected = detect_component_type(block_html)
    dom = _parse_dom(block_html)
    title = section_heading.strip()
    lead = ""
    items: list[dict[str, Any]] = []
    columns: list[str] = []
    rows: list[list[str]] = []

    if detected in ("comparison_2col_5c", "comparison_3col_5d"):
        labels_col = dom.find_first(cls="product-comparison-labels-col")
        corner = labels_col.find_first(cls="product-comp-corner-label") if labels_col else None
        dim_nodes = labels_col.find_all(cls="product-comp-dim-label") if labels_col else []
        dims = [_clean_inline_html(n.inner_html()) for n in dim_nodes]
        cards = dom.find_all(cls="product-comparison-card")
        corner_label = _clean_inline_html(corner.inner_html()) if corner else "Dimension"
        columns = [corner_label] + [
            _clean_inline_html((c.find_first(cls="product-comp-title") or c).inner_html())
            for c in cards
        ]
        card_cells: list[list[str]] = []
        for c in cards:
            cells = [_clean_inline_html(cell.inner_html()) for cell in c.find_all(cls="product-comp-card-cell")]
            card_cells.append(cells)
            ctitle = c.find_first(cls="product-comp-title")
            heading = _clean_inline_html(ctitle.inner_html()) if ctitle else "Option"
            bullets = []
            for d_idx, cell_html in enumerate(cells):
                d_label = _strip_tags(dims[d_idx]) if d_idx < len(dims) else f"Point {d_idx + 1}"
                bullets.append(f"<strong>{html.escape(d_label)}:</strong> {cell_html}")
            items.append({"heading": heading, "body": "", "bullets": bullets})
        num_rows = max([len(dims)] + [len(cc) for cc in card_cells] + [0])
        for r_idx in range(num_rows):
            row = [dims[r_idx] if r_idx < len(dims) else f"Dimension {r_idx + 1}"]
            for cc in card_cells:
                row.append(cc[r_idx] if r_idx < len(cc) else "")
            rows.append(row)

    elif detected == "table_5e":
        table = dom.find_first(tag="table")
        if table:
            thead = table.find_first(tag="thead")
            if thead:
                columns = [_clean_inline_html(th.inner_html()) for th in thead.find_all(tag="th")]
            tbody = table.find_first(tag="tbody") or table
            for tr in tbody.find_all(tag="tr"):
                tds = tr.find_all(tag="td")
                if not tds:
                    continue
                row = [_clean_inline_html(td.inner_html()) for td in tds]
                rows.append(row)
                heading = row[0] if row else "Item"
                if len(row) == 2:
                    items.append({"heading": heading, "body": row[1], "bullets": []})
                elif len(row) > 2:
                    bullets = []
                    for c_idx in range(1, len(row)):
                        col_name = _strip_tags(columns[c_idx]) if c_idx < len(columns) else f"Column {c_idx + 1}"
                        bullets.append(f"<strong>{html.escape(col_name)}:</strong> {row[c_idx]}")
                    items.append({"heading": heading, "body": "", "bullets": bullets})

    elif detected == "topic_breakdown_3":
        for blk in dom.find_all(cls="topic-breakdown-item"):
            h = blk.find_first(cls="topic-breakdown-title") or blk.find_first(tag="h4")
            p = blk.find_first(cls="topic-breakdown-lead") or blk.find_first(tag="p")
            lis = blk.find_all(tag="li")
            heading = re.sub(r"^\d+\.\s*", "", _clean_inline_html(h.inner_html())) if h else "Topic"
            body = _clean_inline_html(p.inner_html()) if p else ""
            bullets = [_clean_inline_html(li.inner_html()) for li in lis if _strip_tags(li.inner_html())]
            items.append({"heading": heading, "body": body, "bullets": bullets})

    elif detected == "progressive_steps_4f":
        t_node = dom.find_first(cls="interactive-widget-title")
        if t_node and not title:
            title = t_node.text()
        inst = dom.find_first(cls="interactive-widget-instruction")
        if inst:
            lead = _clean_inline_html(inst.inner_html())
        for step in dom.find_all(cls="progressive-step-item"):
            h = step.find_first(cls="progressive-step-title") or step.find_first(tag="h5")
            p = step.find_first(cls="progressive-step-text") or step.find_first(tag="p")
            items.append(
                {
                    "heading": _clean_inline_html(h.inner_html()) if h else "Step",
                    "body": _clean_inline_html(p.inner_html()) if p else "",
                    "bullets": [],
                }
            )

    elif detected == "tabs_5h":
        t_node = dom.find_first(cls="interactive-widget-title")
        if t_node and not title:
            title = t_node.text()
        btns = dom.find_all(cls="lesson-tab-btn")
        panels = dom.find_all(cls="lesson-tab-panel")
        for idx, panel in enumerate(panels):
            heading = _clean_inline_html(btns[idx].inner_html()) if idx < len(btns) else f"Tab {idx + 1}"
            ps = [_clean_inline_html(p.inner_html()) for p in panel.find_all(tag="p") if _strip_tags(p.inner_html())]
            lis = [_clean_inline_html(li.inner_html()) for li in panel.find_all(tag="li") if _strip_tags(li.inner_html())]
            items.append({"heading": heading, "body": " ".join(ps), "bullets": lis})

    elif detected == "ref_cards_5a":
        card = dom.find_first(cls="gdoc-ref-card") or dom
        t_node = card.find_first(cls="gdoc-ref-title")
        if t_node:
            title = t_node.text()
        d_node = card.find_first(cls="gdoc-ref-desc")
        if d_node:
            lead = _clean_inline_html(d_node.inner_html())
        sub_titles = card.find_all(cls="gdoc-ref-subitem-title")
        sub_bodies = card.find_all(cls="gdoc-ref-subitem-body")
        if sub_titles:
            for idx, st in enumerate(sub_titles):
                sb = _clean_inline_html(sub_bodies[idx].inner_html()) if idx < len(sub_bodies) else ""
                items.append({"heading": _clean_inline_html(st.inner_html()), "body": sb, "bullets": []})
        else:
            for tr in card.find_all(tag="tr"):
                prop = tr.find_first(cls="gdoc-ref-prop-label")
                val = tr.find_first(cls="gdoc-ref-val-grid")
                if prop and val:
                    items.append({"heading": prop.text(), "body": _clean_inline_html(val.inner_html()), "bullets": []})

    elif detected == "checklist_5f":
        for card in dom.find_all(cls="checklist-card"):
            h = card.find_first(cls="audit-q-title") or card.find_first(tag="h4")
            lis = []
            for li in card.find_all(tag="li"):
                st = li.find_first(tag="strong")
                p = li.find_first(tag="p")
                if st and p:
                    lis.append(f"<strong>{_clean_inline_html(st.inner_html())}:</strong> {_clean_inline_html(p.inner_html())}")
                else:
                    lis.append(_clean_inline_html(li.inner_html()))
            items.append(
                {
                    "heading": _clean_inline_html(h.inner_html()) if h else "Check item",
                    "body": "",
                    "bullets": lis,
                }
            )

    elif detected == "faq_5g":
        q_node = dom.find_first(cls="faq-q")
        a_node = dom.find_first(cls="faq-a")
        q_html = re.sub(r"^\s*<strong>\s*Q:\s*</strong>\s*", "", _clean_inline_html(q_node.inner_html()), flags=re.I) if q_node else title
        a_html = re.sub(r"^\s*<strong>\s*A:\s*</strong>\s*", "", _clean_inline_html(a_node.inner_html()), flags=re.I) if a_node else ""
        if q_html:
            title = _strip_tags(q_html)
            items.append({"heading": q_html, "body": a_html, "bullets": []})

    elif detected.startswith("admonition_"):
        t_node = dom.find_first(cls="admonition-title")
        c_node = dom.find_first(cls="admonition-content")
        heading = _clean_inline_html(t_node.inner_html()) if t_node else (title or "Key takeaway")
        body_html = ""
        if c_node:
            raw_c = c_node.inner_html()
            if t_node:
                raw_c = raw_c.replace(t_node.outer_html(), "", 1)
            body_html = _clean_inline_html(raw_c)
        title = _strip_tags(heading)
        items.append({"heading": heading, "body": body_html, "bullets": []})

    else:
        # Generic fallback: list items or paragraphs
        lis = dom.find_all(tag="li")
        if lis:
            for idx, li in enumerate(lis):
                raw_li = _clean_inline_html(li.inner_html())
                m_lead = re.match(r"^<strong>([^<]+?):?</strong>\s*(.*)$", raw_li, flags=re.I | re.S)
                if m_lead:
                    items.append({"heading": m_lead.group(1).rstrip(":"), "body": m_lead.group(2).strip(), "bullets": []})
                else:
                    items.append({"heading": f"Point {idx + 1}", "body": raw_li, "bullets": []})
        else:
            ps = [p for p in dom.find_all(tag="p") if _strip_tags(p.inner_html())]
            h = dom.find_first(tag="h2") or dom.find_first(tag="h3") or dom.find_first(tag="h4")
            if h and not title:
                title = h.text()
            if ps:
                for idx, p in enumerate(ps):
                    items.append(
                        {
                            "heading": title if idx == 0 and title else f"Key point {idx + 1}",
                            "body": _clean_inline_html(p.inner_html()),
                            "bullets": [],
                        }
                    )
            else:
                txt = _clean_inline_html(dom.inner_html())
                if txt:
                    items.append({"heading": title or "Section highlight", "body": txt, "bullets": []})

    if not title and items:
        title = _strip_tags(items[0]["heading"]) or "Section overview"

    return {
        "detected_component": detected,
        "title": title,
        "lead": lead,
        "items": items,
        "columns": columns,
        "rows": rows,
    }


def _indent_block(html_str: str, indent: str) -> str:
    if not indent:
        return html_str
    return "\n".join((indent + ln if ln.strip() else ln) for ln in html_str.splitlines())


def _item_summary_html(item: dict[str, Any]) -> str:
    parts: list[str] = []
    if item.get("body"):
        parts.append(item["body"])
    if item.get("bullets"):
        if not parts:
            return " ".join(item["bullets"])
        parts.append(" ".join(item["bullets"]))
    return " ".join(parts).strip()


def render_target_component(
    structured: dict[str, Any],
    target_id: str,
    *,
    preserve_id: str = "",
) -> str:
    """Render StructuredBlock into canonical Partner Enablement HTML for target_id."""
    title = structured.get("title") or "Section overview"
    lead = structured.get("lead") or ""
    items: list[dict[str, Any]] = structured.get("items") or []
    columns: list[str] = structured.get("columns") or []
    rows: list[list[str]] = structured.get("rows") or []
    base_id = preserve_id or f"crh-{_slugify(title, 'component')}"

    if not items and rows:
        for r in rows:
            items.append({"heading": r[0] if r else "Item", "body": " ".join(r[1:]), "bullets": []})
    if not items:
        items = [{"heading": title, "body": lead or title, "bullets": []}]

    if target_id == "table_5e":
        if columns and rows:
            hdrs = columns
            body_rows = rows
        else:
            hdrs = ["Topic", "Details"]
            body_rows = [[it["heading"], _item_summary_html(it)] for it in items]
        th_lines = "\n".join(f'          <th scope="col">{h}</th>' for h in hdrs)
        tr_blocks = []
        for r in body_rows:
            cells = "\n".join(f"          <td>{c}</td>" for c in r)
            tr_blocks.append(f"        <tr>\n{cells}\n        </tr>")
        return (
            f'<div class="comparison-table-wrapper" id="{html.escape(base_id)}">\n'
            f'  <table class="google-table">\n'
            f'    <thead>\n      <tr>\n{th_lines}\n      </tr>\n    </thead>\n'
            f'    <tbody>\n' + "\n".join(tr_blocks) + "\n"
            f'    </tbody>\n'
            f'  </table>\n'
            f'</div>'
        )

    if target_id in ("comparison_2col_5c", "comparison_3col_5d"):
        col_count = 3 if target_id == "comparison_3col_5d" else 2
        themes = ["theme-blue", "theme-green", "theme-yellow"]

        if columns and rows and len(columns) >= col_count + 1:
            corner = columns[0]
            opt_titles = columns[1 : 1 + col_count]
            dims = [r[0] for r in rows]
            opt_cells = [[r[c_i + 1] if c_i + 1 < len(r) else "" for r in rows] for c_i in range(col_count)]
        else:
            selected = items[:col_count]
            while len(selected) < col_count:
                selected.append({"heading": f"Option {len(selected) + 1}", "body": "Add details here.", "bullets": []})
            corner = "Dimension"
            opt_titles = [it["heading"] for it in selected]
            max_bullets = max((len(it.get("bullets") or []) for it in selected), default=0)
            if max_bullets >= 2:
                dims = [f"Key point {i + 1}" for i in range(max_bullets)]
                opt_cells = []
                for it in selected:
                    bs = it.get("bullets") or ([it["body"]] if it.get("body") else [])
                    opt_cells.append([bs[i] if i < len(bs) else "&mdash;" for i in range(max_bullets)])
            else:
                dims = ["Summary", "Key detail"]
                opt_cells = []
                for it in selected:
                    bs = it.get("bullets") or []
                    opt_cells.append([it.get("body") or (bs[0] if bs else "&mdash;"), " ".join(bs[1:]) if len(bs) > 1 else (bs[0] if bs and it.get("body") else "&mdash;")])

        dim_lines = "\n".join(f'      <div class="product-comp-dim-label">{d}</div>' for d in dims)
        cards_html = []
        for c_i in range(col_count):
            cell_lines = []
            for d_i, val in enumerate(opt_cells[c_i]):
                dim_plain = html.escape(_strip_tags(dims[d_i]) if d_i < len(dims) else f"Dimension {d_i + 1}", quote=True)
                cell_lines.append(
                    f'      <div class="product-comp-card-cell" data-dimension="{dim_plain}">\n'
                    f'        <span>{val}</span>\n'
                    f'      </div>'
                )
            cards_html.append(
                f'    <div class="product-comparison-card card-col-{c_i + 1} {themes[c_i]}">\n'
                f'      <div class="product-comp-card-header">\n'
                f'        <h3 class="product-comp-title">{opt_titles[c_i]}</h3>\n'
                f'      </div>\n' + "\n".join(cell_lines) + "\n"
                f'    </div>'
            )

        aria = html.escape(f"Comparison: {title}", quote=True)
        return (
            f'<div class="comparison-table-wrapper product-comparison-board" id="{html.escape(base_id)}" role="region" aria-label="{aria}">\n'
            f'  <div class="product-comparison-grid">\n'
            f'    <div class="product-comparison-labels-col">\n'
            f'      <div class="product-comp-corner-label">{corner}</div>\n'
            f'{dim_lines}\n'
            f'    </div>\n' + "\n".join(cards_html) + "\n"
            f'  </div>\n'
            f'</div>'
        )

    if target_id == "tabs_5h":
        tab_items = items
        # If sourced from a comparison table with 2-3 option columns, build 1 tab per column
        if columns and rows and 2 <= len(columns) - 1 <= 4 and structured.get("detected_component") == "table_5e":
            tab_items = []
            for c_i in range(1, len(columns)):
                bullets = [
                    f"<strong>{html.escape(_strip_tags(r[0]))}:</strong> {r[c_i]}"
                    for r in rows
                    if c_i < len(r) and r[c_i]
                ]
                tab_items.append({"heading": columns[c_i], "body": "", "bullets": bullets})

        tab_btns = []
        tab_panels = []
        for idx, it in enumerate(tab_items):
            t_slug = f"{base_id}-t{idx + 1}"
            p_slug = f"{base_id}-p{idx + 1}"
            sel = "true" if idx == 0 else "false"
            tabindex = "" if idx == 0 else ' tabindex="-1"'
            hidden = "" if idx == 0 else " hidden"
            tab_btns.append(
                f'    <button type="button" class="lesson-tab-btn" role="tab" id="{t_slug}" aria-selected="{sel}" aria-controls="{p_slug}"{tabindex}>{_strip_tags(it["heading"])}</button>'
            )
            panel_parts = []
            if it.get("body"):
                panel_parts.append(f'    <p>{it["body"]}</p>')
            if it.get("bullets"):
                lis = "\n".join(f"      <li>{b}</li>" for b in it["bullets"])
                panel_parts.append(f'    <ul class="topic-breakdown-bullets">\n{lis}\n    </ul>')
            if not panel_parts:
                panel_parts.append(f'    <p>{it["heading"]}</p>')
            tab_panels.append(
                f'  <div class="lesson-tab-panel" role="tabpanel" id="{p_slug}" aria-labelledby="{t_slug}"{hidden}>\n'
                + "\n".join(panel_parts)
                + "\n  </div>"
            )

        return (
            f'<div class="interactive-widget-card lesson-tabs-card" id="{html.escape(base_id)}">\n'
            f'  <div class="interactive-widget-header">\n'
            f'    <div>\n'
            f'      <p class="interactive-widget-eyebrow">\n'
            f'        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="3" y1="10" x2="21" y2="10"></line><line x1="9" y1="4" x2="9" y2="10"></line><line x1="15" y1="4" x2="15" y2="10"></line></svg>\n'
            f'        <span>Tabs</span>\n'
            f'      </p>\n'
            f'      <h4 class="interactive-widget-title">{html.escape(title)}</h4>\n'
            f'      <p class="interactive-widget-instruction">Select each tab to compare details.</p>\n'
            f'    </div>\n'
            f'  </div>\n'
            f'  <div class="lesson-tabs-bar" role="tablist" aria-label="{html.escape(title, quote=True)}">\n'
            + "\n".join(tab_btns) + "\n"
            f'  </div>\n'
            + "\n".join(tab_panels) + "\n"
            f'</div>'
        )

    if target_id == "topic_breakdown_3":
        blocks = []
        for idx, it in enumerate(items, start=1):
            heading_clean = re.sub(r"^\d+\.\s*", "", _strip_tags(it["heading"]))
            parts = [f'    <h4 class="topic-breakdown-title">{idx}. {html.escape(heading_clean)}</h4>']
            if it.get("body"):
                parts.append(f'    <p class="topic-breakdown-lead">{it["body"]}</p>')
            if it.get("bullets"):
                lis = "\n".join(f"      <li>{b}</li>" for b in it["bullets"])
                parts.append(f'    <ul class="topic-breakdown-bullets">\n{lis}\n    </ul>')
            blocks.append('  <div class="topic-breakdown-item">\n' + "\n".join(parts) + "\n  </div>")
        return f'<div class="topic-breakdown-list" id="{html.escape(base_id)}">\n' + "\n".join(blocks) + "\n</div>"

    if target_id == "progressive_steps_4f":
        step_lis = []
        for idx, it in enumerate(items, start=1):
            body = _item_summary_html(it)
            step_lis.append(
                f'    <li class="progressive-step-item">\n'
                f'      <span class="progressive-step-num" aria-hidden="true">{idx}</span>\n'
                f'      <div class="progressive-step-body">\n'
                f'        <h5 class="progressive-step-title">{it["heading"]}</h5>\n'
                f'        <p class="progressive-step-text">{body}</p>\n'
                f'      </div>\n'
                f'    </li>'
            )
        total = len(step_lis)
        return (
            f'<div class="interactive-widget-card progressive-steps-card" id="{html.escape(base_id)}">\n'
            f'  <div class="interactive-widget-header">\n'
            f'    <div>\n'
            f'      <p class="interactive-widget-eyebrow">\n'
            f'        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>\n'
            f'        <span>Guided steps</span>\n'
            f'      </p>\n'
            f'      <h4 class="interactive-widget-title">{html.escape(title)}</h4>\n'
            f'      <p class="interactive-widget-instruction">Select Next step or Show all to walk through each point in order.</p>\n'
            f'    </div>\n'
            f'  </div>\n'
            f'  <ol class="progressive-steps-list">\n' + "\n".join(step_lis) + "\n"
            f'  </ol>\n'
            f'  <div class="progressive-steps-controls">\n'
            f'    <button type="button" class="iw-btn iw-btn-primary" data-ps-next>&darr; Next step</button>\n'
            f'    <button type="button" class="iw-btn iw-btn-ghost" data-ps-toggle-all>Show all</button>\n'
            f'    <button type="button" class="iw-btn iw-btn-ghost" data-ps-reset style="display:none;">Start over</button>\n'
            f'    <span class="progressive-steps-counter">Step 1 of {total}</span>\n'
            f'  </div>\n'
            f'</div>'
        )

    if target_id == "ref_cards_5a":
        sub_blocks = []
        for it in items:
            sub_blocks.append(
                f'              <div>\n'
                f'                <p class="gdoc-ref-subitem-title">{it["heading"]}</p>\n'
                f'                <p class="gdoc-ref-subitem-body">{_item_summary_html(it)}</p>\n'
                f'              </div>'
            )
        desc_line = f'      <p class="gdoc-ref-desc">{lead}</p>\n' if lead else ""
        return (
            f'<div class="gdoc-ref-stack" id="{html.escape(base_id)}">\n'
            f'  <div class="gdoc-ref-card accent-blue">\n'
            f'    <div class="gdoc-ref-card-top">\n'
            f'      <div class="gdoc-ref-title-row">\n'
            f'        <h3 class="gdoc-ref-title">{html.escape(title)}</h3>\n'
            f'      </div>\n'
            f'{desc_line}'
            f'    </div>\n'
            f'    <table class="gdoc-ref-table">\n'
            f'      <tbody>\n'
            f'        <tr>\n'
            f'          <td class="gdoc-ref-prop-cell">\n'
            f'            <span class="gdoc-ref-prop-label">Key details</span>\n'
            f'          </td>\n'
            f'          <td class="gdoc-ref-val-grid">\n'
            + "\n".join(sub_blocks) + "\n"
            f'          </td>\n'
            f'        </tr>\n'
            f'      </tbody>\n'
            f'    </table>\n'
            f'  </div>\n'
            f'</div>'
        )

    if target_id == "checklist_5f":
        cards = []
        for idx, it in enumerate(items, start=1):
            bullets = it.get("bullets") or ([it["body"]] if it.get("body") else [])
            li_lines = []
            for b in bullets:
                m_b = re.match(r"^<strong>([^<]+?):?</strong>\s*(.*)$", b, flags=re.I | re.S)
                if m_b:
                    li_lines.append(
                        f'        <li>\n'
                        f'          <strong>{m_b.group(1).rstrip(":")}</strong>\n'
                        f'          <p class="checklist-bullet-detail">{m_b.group(2).strip()}</p>\n'
                        f'        </li>'
                    )
                else:
                    li_lines.append(f'        <li><p class="checklist-bullet-detail">{b}</p></li>')
            short_sum = html.escape(_strip_tags(it["heading"])[:110], quote=True)
            cards.append(
                f'  <div class="audit-question-card checklist-card q{idx}" id="{html.escape(base_id)}-card-{idx}">\n'
                f'    <div class="checklist-card-topbar">\n'
                f'      <div class="checklist-card-topbar-left">\n'
                f'        <button type="button" class="checklist-square-box" onclick="toggleChecklistCard(this)" aria-pressed="false" aria-label="Mark checklist item {idx} complete">\n'
                f'          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>\n'
                f'        </button>\n'
                f'        <h4 class="audit-q-title" data-short-summary="{short_sum}">{it["heading"]}</h4>\n'
                f'      </div>\n'
                f'    </div>\n'
                f'    <ul class="checklist-mitigation-list checklist-verify-list">\n'
                + "\n".join(li_lines) + "\n"
                f'    </ul>\n'
                f'  </div>'
            )
        return f'<div class="audit-two-col-grid checklist-card-stack" id="{html.escape(base_id)}">\n' + "\n".join(cards) + "\n</div>"

    if target_id == "faq_5g":
        q_text = title if title.endswith("?") else f"{title}?"
        ans_parts = []
        for it in items:
            s = _item_summary_html(it)
            if len(items) > 1:
                ans_parts.append(f"<p><strong>{_strip_tags(it['heading'])}:</strong> {s}</p>")
            else:
                ans_parts.append(s or it["heading"])
        ans_html = " ".join(ans_parts)
        return (
            f'<div class="sidebar-card faq-card" id="{html.escape(base_id)}">\n'
            f'  <details class="faq-disclosure">\n'
            f'    <summary class="faq-disclosure-summary">\n'
            f'      <div class="faq-badge">\n'
            f'        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 16h-2v-2h2v2zm1.07-7.75l-.9.92C12.45 11.9 12 12.5 12 14h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H7c0-2.76 2.24-5 5-5s5 2.24 5 5c0 1.04-.42 1.99-1.07 2.75z"/></svg>\n'
            f'        FAQ\n'
            f'      </div>\n'
            f'      <p class="faq-q"><strong>Q:</strong> {html.escape(q_text)}</p>\n'
            f'      <span class="faq-reveal-pill">\n'
            f'        <span class="faq-label-show">Show the answer</span>\n'
            f'        <span class="faq-label-hide">Hide answer</span>\n'
            f'        <svg class="faq-reveal-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>\n'
            f'      </span>\n'
            f'    </summary>\n'
            f'    <div class="faq-a"><strong>A:</strong> {ans_html}</div>\n'
            f'  </details>\n'
            f'</div>'
        )

    # Admonition variants: note / security / warning
    variant = "note"
    icon_svg = '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>'
    if target_id == "admonition_warning":
        variant = "warning"
        icon_svg = '<svg viewBox="0 0 24 24"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>'
    elif target_id == "admonition_security":
        variant = "security"
        icon_svg = '<svg viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z"/></svg>'

    body_parts = []
    if len(items) == 1:
        body_parts.append(_item_summary_html(items[0]) or items[0]["heading"])
    else:
        lis = "".join(f"<li><strong>{_strip_tags(it['heading'])}:</strong> {_item_summary_html(it)}</li>" for it in items)
        body_parts.append(f"<ul>{lis}</ul>")
    return (
        f'<div class="admonition {variant}" id="{html.escape(base_id)}">\n'
        f'  <div class="admonition-icon">{icon_svg}</div>\n'
        f'  <div class="admonition-content">\n'
        f'    <div class="admonition-title">{html.escape(title)}</div>\n'
        f'    {" ".join(body_parts)}\n'
        f'  </div>\n'
        f'</div>'
    )


def _find_balanced_element_span(html_text: str, start_pos: int, tag_name: str, limit: int) -> tuple[int, int] | None:
    """Find the exact (start, end) of the balanced HTML element beginning at start_pos."""
    tag_re = re.compile(rf"<(/?){re.escape(tag_name)}\b[^>]*>", re.I)
    depth = 0
    for m in tag_re.finditer(html_text, start_pos, limit):
        if m.start() == start_pos and m.group(1):
            return None
        is_close = bool(m.group(1))
        is_self = m.group(0).rstrip().endswith("/>") or tag_name.lower() in VOID_TAGS
        if is_close:
            depth -= 1
            if depth == 0:
                return start_pos, m.end()
        elif not is_self:
            depth += 1
        elif depth == 0:
            return start_pos, m.end()
    return None


def locate_component_span_in_html(
    html_text: str,
    *,
    element_id: str = "",
    tag_name: str = "",
    visible_text: str = "",
) -> tuple[int, int, str] | None:
    """Locate the exact balanced (start, end, indent) of a target block inside LESSON CONTENT."""
    win_start, win_end = sync_engine.find_lesson_content_span(html_text)

    # 1. Exact element ID match inside LESSON CONTENT
    if element_id:
        id_re = re.compile(
            rf'<([A-Za-z][A-Za-z0-9:-]*)\b[^>]*\bid=["\']{re.escape(element_id)}["\'][^>]*>',
            re.I,
        )
        m = id_re.search(html_text, win_start, win_end)
        if m:
            span = _find_balanced_element_span(html_text, m.start(), m.group(1), win_end)
            if span:
                line_start = html_text.rfind("\n", 0, span[0]) + 1
                indent = html_text[line_start : span[0]]
                if indent.strip():
                    indent = ""
                return span[0], span[1], indent

    # 2. Match by tag name + unique visible text inside LESSON CONTENT (handles innerText whitespace/entity diffs)
    norm_target = sync_engine.normalize_plain_text(visible_text)
    compact_target = re.sub(r"\W+", "", norm_target.lower())
    if tag_name and len(compact_target) >= 12:
        open_re = re.compile(rf"<{re.escape(tag_name)}\b[^>]*>", re.I)
        candidates: list[tuple[int, int]] = []
        for m in open_re.finditer(html_text, win_start, win_end):
            span = _find_balanced_element_span(html_text, m.start(), tag_name, win_end)
            if not span:
                continue
            vis = sync_engine.normalize_plain_text(_strip_tags(html_text[span[0] : span[1]]))
            compact_vis = re.sub(r"\W+", "", vis.lower())
            if compact_vis == compact_target or (
                len(compact_target) >= 36
                and compact_vis.startswith(compact_target[:36])
                and abs(len(compact_vis) - len(compact_target)) <= max(24, int(len(compact_target) * 0.08))
            ):
                candidates.append(span)
        # If nested same-tag wrappers contain the exact same text, pick the innermost match
        if len(candidates) > 1:
            innermost = [
                c for c in candidates
                if not any(other != c and c[0] <= other[0] and other[1] <= c[1] for other in candidates)
            ]
            if len(innermost) == 1:
                candidates = innermost
        if len(candidates) == 1:
            s, e = candidates[0]
            line_start = html_text.rfind("\n", 0, s) + 1
            indent = html_text[line_start:s]
            if indent.strip():
                indent = ""
            return s, e, indent

    return None


def update_markdown_component_marker(
    md_text: str,
    *,
    section_heading: str,
    visible_text: str,
    new_marker_body: str,
    element_id: str = "",
) -> tuple[str, bool, str]:
    """Update the closest *[Component ...]* annotation line for a swapped block in Markdown."""
    lines = md_text.splitlines(keepends=True)
    marker_re = re.compile(r"^(\s*\*\\?\[)Component[^\]]*(\\?\]\*\s*)$")

    def _format_marker_line(existing_line: str) -> str:
        eol = "\r\n" if existing_line.endswith("\r\n") else ("\n" if existing_line.endswith("\n") else "")
        use_backslash = r"\[" in existing_line
        if use_backslash:
            escaped = (
                new_marker_body.replace("\\", "\\\\")
                .replace("[", r"\[")
                .replace("]", r"\]")
                .replace("#", r"\#")
                .replace("_", r"\_")
            )
            return f"*\\[{escaped}\\]*{eol}"
        return f"*[{new_marker_body}]*{eol}"

    # 1. Direct match by element_id inside an existing *[Component ...]* line
    if element_id:
        el_low = element_id.strip().lower()
        for i, ln in enumerate(lines):
            raw_stripped = ln.rstrip("\r\n")
            if marker_re.match(raw_stripped):
                unescaped = raw_stripped.replace("\\", "").lower()
                if f"#{el_low}" in unescaped:
                    lines[i] = _format_marker_line(ln)
                    return "".join(lines), True, ""

    # 2. Find anchor line index by visible content snippet (most accurate since marker sits right above content)
    norm_heading = sync_engine.normalize_plain_text(section_heading).lower()
    norm_vis = sync_engine.normalize_plain_text(visible_text).lower()
    anchor_idx = -1
    anchor_from_heading = False

    # Try meaningful phrases from visible_text (first 55 chars, or words 3..12)
    vis_probes: list[str] = []
    if len(norm_vis) >= 14:
        vis_probes.append(norm_vis[:40])
        words = norm_vis.split()
        if len(words) >= 6:
            vis_probes.append(" ".join(words[2:8])[:40])
        if len(words) >= 10:
            vis_probes.append(" ".join(words[5:12])[:40])

    for probe in vis_probes:
        if len(probe) < 12:
            continue
        for i, ln in enumerate(lines):
            plain = sync_engine.normalize_plain_text(sync_engine._md_line_to_plain(ln)).lower()
            if plain and probe in plain:
                anchor_idx = i
                break
        if anchor_idx != -1:
            break

    # 3. Fallback to section heading
    if anchor_idx == -1 and norm_heading and len(norm_heading) >= 4:
        for i, ln in enumerate(lines):
            plain = sync_engine.normalize_plain_text(sync_engine._md_line_to_plain(ln)).lower()
            if plain and (plain == norm_heading or norm_heading in plain):
                anchor_idx = i
                anchor_from_heading = True
                break

    if anchor_idx == -1:
        return md_text, False, "Matching section not found in Markdown"

    # Search up to 12 lines above anchor_idx for an existing *[Component ...]* line.
    # If we cross a ## section heading, also peek up to 3 lines immediately above that heading
    # (since authors often place *[Component ...]* right above ## Heading).
    for back in range(0, min(13, anchor_idx + 1)):
        idx = anchor_idx - back
        if marker_re.match(lines[idx].rstrip("\r\n")):
            lines[idx] = _format_marker_line(lines[idx])
            return "".join(lines), True, ""
        if back > 0 and re.match(r"^\s*#{1,2}\s+", lines[idx]):
            for extra in range(1, min(4, idx + 1)):
                p_idx = idx - extra
                if marker_re.match(lines[p_idx].rstrip("\r\n")):
                    lines[p_idx] = _format_marker_line(lines[p_idx])
                    return "".join(lines), True, ""
                if lines[p_idx].strip():
                    break
            break

    # If anchored on a section heading, also look up to 10 lines below (before next ## heading)
    if anchor_from_heading:
        for fwd in range(1, min(11, len(lines) - anchor_idx)):
            idx = anchor_idx + fwd
            if re.match(r"^\s*#{1,2}\s+", lines[idx]):
                break
            if marker_re.match(lines[idx].rstrip("\r\n")):
                lines[idx] = _format_marker_line(lines[idx])
                return "".join(lines), True, ""

    return md_text, False, "No *[Component ...]* annotation found near this section in Markdown"


def propose_component_swap(
    *,
    html_text: str,
    md_text: str | None,
    target_component_id: str,
    block_html: str,
    element_id: str = "",
    tag_name: str = "",
    section_heading: str = "",
    visible_text: str = "",
) -> dict[str, Any]:
    """Build a live preview snippet + exact proposed HTML and Markdown diffs for a component swap."""
    comp = LIVE_COMPONENT_MAP.get(target_component_id)
    if not comp:
        return {"ok": False, "error": f"Unknown live component '{target_component_id}'"}

    structured = extract_structured_block(block_html, section_heading=section_heading)
    rendered_html = render_target_component(
        structured,
        target_component_id,
        preserve_id=element_id,
    )

    # Locate block inside real HTML source so user can Save directly with Review Diff
    loc = locate_component_span_in_html(
        html_text,
        element_id=element_id,
        tag_name=tag_name,
        visible_text=visible_text or _strip_tags(block_html),
    )

    html_can_save = False
    html_proposed = html_text
    html_reason = ""
    if loc is not None:
        s, e, indent = loc
        indented = _indent_block(rendered_html, indent)
        # Keep leading indentation of the first line aligned with the slice start
        if indent and indented.startswith(indent):
            indented = indented[len(indent) :]
        html_proposed = html_text[:s] + indented + html_text[e:]
        html_can_save = html_proposed != html_text
    else:
        html_reason = "Could not pinpoint this block uniquely in the HTML source — you can still preview live and queue it for Jetski."

    md_changed = False
    md_proposed = md_text or ""
    md_reason = ""
    if md_text:
        md_proposed, md_changed, md_reason = update_markdown_component_marker(
            md_text,
            section_heading=section_heading or structured["title"],
            visible_text=visible_text or _strip_tags(block_html),
            new_marker_body=comp["md_marker"],
            element_id=element_id,
        )

    return {
        "ok": True,
        "target_component": comp,
        "detected_component": structured["detected_component"],
        "extracted_title": structured["title"],
        "preview_html": rendered_html,
        "html_can_save": html_can_save,
        "html_proposed": html_proposed,
        "html_reason": html_reason,
        "md_changed": md_changed,
        "md_proposed": md_proposed,
        "md_reason": md_reason,
    }
