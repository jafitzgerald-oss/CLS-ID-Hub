#!/usr/bin/env python3
"""Google Sheets 2-tab Peer Review exporter and importer for CLS ID Hub.

Matches the exact structure, live formulas, styling, colored dropdown pills,
Basic Filter, and clickable official doc hyperlinks of the reference Sheet:
- Tab 1: `ID review` (A:I — Lesson, Priority, Category, Sub-category, Location,
  Issue, Suggested solution, Status, Author notes)
- Tab 2: `TA check` (A:H — Lesson, Priority, Location, Issue, Suggested solution,
  Official doc source, TA status, TA notes)
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any

GSHEETS_BIN = os.environ.get(
    "COURSE_REVIEW_GSHEETS_BIN",
    "/google/bin/releases/gemini-agents-gsheets/gsheets",
)

ID_CATEGORIES = ("Writing", "Images", "Component")
ID_SUBCATEGORIES = (
    "localization",
    "accessibility",
    "pedagogy",
    "style & clarity",
    "visual",
    "alt text",
    "text",
    "UI",
    "graphics",
)
ID_STATUSES = ("Open", "In progress", "Resolved", "Won't fix")
TA_PRIORITIES = ("P0", "Check")
TA_STATUSES = ("Needs TA check", "Confirmed", "Not an issue", "Fixed")

MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\)]+)\)")


BANNED_GREYS = {
    "#f8f9fc", "#eff2f7", "#e6eaf0", "#f1f3f4", "#f8f9fa",
    "#5f6368", "#80868b", "#9aa0a6", "#dadce0", "#bdc1c6",
}

# CLS ID Hub WCAG AAA Palette (exact Rule 10 / rebuild_aaa_sheet.py colors, >= 8.0:1 AAA)
C_WHITE = "#ffffff"
C_INK = "#1f1f24"
C_INK_BLUE = "#162d6b"
C_BLUE_HEADER = "#1a43b8"
C_TEAL_TAB = "#0b5225"
C_BORDER_CELL = "#b8cce8"
C_BORDER_LESSON = "#1a43b8"

PILL_RED = ("#fde8e8", "#8c1414")
PILL_AMBER = ("#fef3c7", "#6b3400")
PILL_BLUE = ("#dbeafe", "#122c7a")
PILL_WRITING = ("#e8f0fe", "#173da6")
PILL_IMAGES = ("#dcfce7", "#0b5225")
PILL_COMPONENT = ("#f3e8ff", "#4c1d95")
PILL_OPEN = ("#fff3e0", "#7c2d12")
PILL_CLOSED = ("#e0e7ff", "#1e1b4b")
PILL_KPI = ("#e8f0fe", "#122c7a")


def _rel_lum(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    vals = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in vals]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast_ratio(fg: str, bg: str) -> float:
    l1, l2 = _rel_lum(fg), _rel_lum(bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def verify_wcag_aaa_palette() -> list[tuple[str, float]]:
    pairs = [
        ("Primary ink on white", C_INK, C_WHITE),
        ("Navy meta/location on white", C_INK_BLUE, C_WHITE),
        ("White header on deep blue", C_WHITE, C_BLUE_HEADER),
        ("Hyperlink blue on white", C_BLUE_HEADER, C_WHITE),
        ("P0 / Confirmed pill", PILL_RED[1], PILL_RED[0]),
        ("P1 / Needs TA check pill", PILL_AMBER[1], PILL_AMBER[0]),
        ("P2 / In progress / Check pill", PILL_BLUE[1], PILL_BLUE[0]),
        ("Writing pill", PILL_WRITING[1], PILL_WRITING[0]),
        ("Images / Resolved / Fixed pill", PILL_IMAGES[1], PILL_IMAGES[0]),
        ("Component pill", PILL_COMPONENT[1], PILL_COMPONENT[0]),
        ("Open pill", PILL_OPEN[1], PILL_OPEN[0]),
        ("Won't fix / Not an issue pill", PILL_CLOSED[1], PILL_CLOSED[0]),
        ("Summary KPI chip", PILL_KPI[1], PILL_KPI[0]),
    ]
    out: list[tuple[str, float]] = []
    for name, fg, bg in pairs:
        assert fg.lower() not in BANNED_GREYS, f"Banned grey fg: {fg}"
        assert bg.lower() not in BANNED_GREYS, f"Banned grey bg: {bg}"
        ratio = contrast_ratio(fg, bg)
        assert ratio >= 7.0, f"Contrast below WCAG AAA (7.0:1) for {name}: {ratio:.2f}:1"
        out.append((name, round(ratio, 2)))
    return out


def _rgb(hex_color: str) -> dict[str, float]:
    h = hex_color.lstrip("#")
    return {
        "red": round(int(h[0:2], 16) / 255.0, 6),
        "green": round(int(h[2:4], 16) / 255.0, 6),
        "blue": round(int(h[4:6], 16) / 255.0, 6),
    }


def _border(hex_color: str = C_BORDER_CELL, style: str = "SOLID") -> dict[str, Any]:
    return {"style": style, "color": _rgb(hex_color)}


def _run_gsheets(args: list[str], timeout: int = 90) -> str:
    if not Path(GSHEETS_BIN).is_file():
        raise RuntimeError(f"gsheets CLI not found at {GSHEETS_BIN}")
    proc = subprocess.run(
        [GSHEETS_BIN, *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"gsheets {' '.join(args[:2])} failed: {err}")
    return proc.stdout or ""


def infer_sheet_category_and_sub(finding: dict[str, Any]) -> tuple[str, str]:
    """Map any finding into the exact ID review Sheet Category and Sub-category."""
    cat = str(finding.get("category") or "Writing").strip()
    sub = str(finding.get("sub_category") or "").strip()
    text = (str(finding.get("location") or "") + " " + str(finding.get("issue") or "")).lower()

    if cat == "Graphics":
        if any(k in text for k in ("alt text", "alternative text", "illustration", "image", "artwork", "graphic", "hero")):
            cat = "Images"
        else:
            cat = "Component"
    elif cat not in ID_CATEGORIES:
        cat = "Writing"

    if sub not in ID_SUBCATEGORIES:
        if cat == "Writing":
            if any(k in text for k in ("visual verb", "screen-reader", "sight", "show the answer", "accessibility", "bold")):
                sub = "accessibility"
            elif any(k in text for k in ("global english", "localization", "idiom", "via", "once", "rather than", "concierge")):
                sub = "localization"
            elif any(k in text for k in ("learning objective", "knowledge check", "bloom", "prerequisite", "standalone", "reusability")):
                sub = "pedagogy"
            else:
                sub = "style & clarity"
        elif cat == "Images":
            if any(k in text for k in ("alt text", "alternative text", "125 char", "screen-reader")):
                sub = "alt text"
            else:
                sub = "visual"
        else:
            if any(k in text for k in ("diagram", "svg", "arrow", "marker", "overlap", "blank", "collapsed")):
                sub = "graphics"
            elif any(k in text for k in ("title case", "all caps", "sentence case", "label", "heading", "jargon")):
                sub = "text"
            else:
                sub = "UI"

    return cat, sub


def _finding_sig(lesson: str, location: str, issue: str) -> tuple[str, str, str]:
    return (
        re.sub(r"\s+", " ", (lesson or "").strip().lower()),
        re.sub(r"\s+", " ", (location or "").strip().lower()),
        re.sub(r"\s+", " ", (issue or "").strip().lower())[:120],
    )


def _read_existing_sheet_notes(spreadsheet_id: str) -> tuple[dict[tuple[str, str, str], tuple[str, str]], dict[tuple[str, str, str], tuple[str, str]], dict[str, int]]:
    """Read existing Status/Author notes and TA status/TA notes before updating a linked Sheet."""
    id_preserved: dict[tuple[str, str, str], tuple[str, str]] = {}
    ta_preserved: dict[tuple[str, str, str], tuple[str, str]] = {}
    prev_rows: dict[str, int] = {"ID review": 0, "TA check": 0}
    try:
        raw = _run_gsheets(["readonly", "read-all", spreadsheet_id, "--json"])
        payload = json.loads(raw)
    except Exception:
        return id_preserved, ta_preserved, prev_rows

    tabs_dict: dict[str, list[list[Any]]] = {}
    if isinstance(payload, dict):
        for k, v in payload.items():
            if isinstance(v, list):
                tabs_dict[k] = v
            elif isinstance(v, dict) and isinstance(v.get("values"), list):
                tabs_dict[k] = v["values"]
        if isinstance(payload.get("sheets"), list):
            for sh in payload["sheets"]:
                if isinstance(sh, dict):
                    t = str(sh.get("title") or sh.get("name") or "")
                    vals = sh.get("values") or sh.get("rows") or []
                    if t and isinstance(vals, list):
                        tabs_dict[t] = vals

    for row in tabs_dict.get("ID review") or []:
        if not isinstance(row, list) or len(row) < 8:
            continue
        prio = str(row[1] or "").strip()
        if prio in ("P0", "P1", "P2"):
            prev_rows["ID review"] += 1
            sig = _finding_sig(str(row[0] or ""), str(row[4] or ""), str(row[5] or ""))
            st = str(row[7] or "").strip()
            note = str(row[8] or "").strip() if len(row) > 8 else ""
            id_preserved[sig] = (st, note)

    for row in tabs_dict.get("TA check") or []:
        if not isinstance(row, list) or len(row) < 7:
            continue
        prio = str(row[1] or "").strip()
        if prio in ("P0", "Check"):
            prev_rows["TA check"] += 1
            sig = _finding_sig(str(row[0] or ""), str(row[2] or ""), str(row[3] or ""))
            st = str(row[6] or "").strip()
            note = str(row[7] or "").strip() if len(row) > 7 else ""
            ta_preserved[sig] = (st, note)

    return id_preserved, ta_preserved, prev_rows


def _build_link_cell(links: list[dict[str, str]]) -> dict[str, Any]:
    """Build a Sheets API CellData with 1 or more clickable rich-text links in Official doc source."""
    valid = [lk for lk in links if isinstance(lk, dict) and str(lk.get("url") or "").strip()]
    if not valid:
        return {
            "userEnteredValue": {"stringValue": ""},
            "userEnteredFormat": {
                "hyperlinkDisplayType": "PLAIN_TEXT",
                "textFormat": {"fontFamily": "Google Sans Text", "fontSize": 10, "foregroundColor": _rgb("#1f1f24")},
            },
        }
    if len(valid) == 1:
        lbl = str(valid[0].get("label") or valid[0]["url"]).strip()
        url = str(valid[0]["url"]).strip()
        return {
            "userEnteredValue": {"stringValue": lbl},
            "userEnteredFormat": {
                "hyperlinkDisplayType": "LINKED",
                "textFormat": {
                    "fontFamily": "Google Sans Text",
                    "fontSize": 10,
                    "foregroundColor": _rgb(C_BLUE_HEADER),
                    "underline": True,
                    "link": {"uri": url},
                },
            },
        }

    # Multi-link cell via ascending textFormatRuns (startIndex: 0 + {} reset run on newlines)
    parts: list[str] = []
    runs: list[dict[str, Any]] = []
    pos = 0
    for idx, lk in enumerate(valid):
        if idx > 0:
            parts.append("\n")
            runs.append({"startIndex": pos, "format": {}})
            pos += 1
        lbl = str(lk.get("label") or lk["url"]).strip()
        url = str(lk["url"]).strip()
        runs.append(
            {
                "startIndex": pos,
                "format": {
                    "fontFamily": "Google Sans Text",
                    "fontSize": 10,
                    "foregroundColor": _rgb(C_BLUE_HEADER),
                    "underline": True,
                    "link": {"uri": url},
                },
            }
        )
        parts.append(lbl)
        pos += len(lbl)

    return {
        "userEnteredValue": {"stringValue": "".join(parts)},
        "textFormatRuns": runs,
        "userEnteredFormat": {
            "hyperlinkDisplayType": "LINKED",
        },
    }


def _cf_rule(sheet_id: int, start_row: int, end_row: int, col_idx: int, value: str, bg_hex: str, fg_hex: str) -> dict[str, Any]:
    return {
        "addConditionalFormatRule": {
            "rule": {
                "ranges": [
                    {
                        "sheetId": sheet_id,
                        "startRowIndex": start_row,
                        "endRowIndex": end_row,
                        "startColumnIndex": col_idx,
                        "endColumnIndex": col_idx + 1,
                    }
                ],
                "booleanRule": {
                    "condition": {"type": "TEXT_EQ", "values": [{"userEnteredValue": value}]},
                    "format": {
                        "backgroundColor": _rgb(bg_hex),
                        "textFormat": {"bold": True, "foregroundColor": _rgb(fg_hex)},
                    },
                },
            },
            "index": 0,
        }
    }


def _dv_rule(sheet_id: int, start_row: int, end_row: int, col_idx: int, values: tuple[str, ...]) -> dict[str, Any]:
    return {
        "setDataValidation": {
            "range": {
                "sheetId": sheet_id,
                "startRowIndex": start_row,
                "endRowIndex": end_row,
                "startColumnIndex": col_idx,
                "endColumnIndex": col_idx + 1,
            },
            "rule": {
                "condition": {
                    "type": "ONE_OF_LIST",
                    "values": [{"userEnteredValue": v} for v in values],
                },
                "showCustomUi": True,
                "strict": False,
            },
        }
    }


def _build_formatting_requests(
    id_sheet_id: int,
    ta_sheet_id: int,
    id_row_count: int,
    ta_row_count: int,
    ta_links_per_row: list[list[dict[str, str]]],
    id_lesson_starts: list[int] | None = None,
    ta_lesson_starts: list[int] | None = None,
    existing_info: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    verify_wcag_aaa_palette()
    reqs: list[dict[str, Any]] = []

    # Clear existing conditional format rules on updates (descending index order) so rules never pile up
    if existing_info:
        for sh in existing_info.get("sheets") or []:
            sid = (sh.get("properties") or {}).get("sheetId", 0)
            if sid not in (id_sheet_id, ta_sheet_id):
                continue
            cfs = sh.get("conditionalFormats") or []
            for idx in range(len(cfs) - 1, -1, -1):
                reqs.append({"deleteConditionalFormatRule": {"sheetId": sid, "index": idx}})
            # Unmerge rows 1-3 cleanly before re-merging
            reqs.append(
                {
                    "unmergeCells": {
                        "range": {"sheetId": sid, "startRowIndex": 0, "endRowIndex": 3, "startColumnIndex": 0, "endColumnIndex": 9}
                    }
                }
            )

    id_end = max(5, 4 + id_row_count)
    ta_end = max(5, 4 + ta_row_count)

    # Sheet properties (frozen 4 rows, hide gridlines, tab colors, enough rows/cols)
    for sid, cols, end_r, tab_hex in [
        (id_sheet_id, 9, id_end + 15, C_BLUE_HEADER),
        (ta_sheet_id, 8, ta_end + 15, C_TEAL_TAB),
    ]:
        reqs.append(
            {
                "updateSheetProperties": {
                    "properties": {
                        "sheetId": sid,
                        "tabColor": _rgb(tab_hex),
                        "gridProperties": {
                            "rowCount": max(end_r, 50),
                            "columnCount": cols,
                            "frozenRowCount": 4,
                            "hideGridlines": True,
                        },
                    },
                    "fields": "tabColor,gridProperties(rowCount,columnCount,frozenRowCount,hideGridlines)",
                }
            }
        )

    # Column widths
    id_widths = [135, 85, 110, 130, 225, 400, 400, 120, 220]
    ta_widths = [135, 85, 225, 400, 400, 260, 135, 220]
    for sid, widths in [(id_sheet_id, id_widths), (ta_sheet_id, ta_widths)]:
        for c_idx, px in enumerate(widths):
            reqs.append(
                {
                    "updateDimensionProperties": {
                        "range": {"sheetId": sid, "dimension": "COLUMNS", "startIndex": c_idx, "endIndex": c_idx + 1},
                        "properties": {"pixelSize": px},
                        "fields": "pixelSize",
                    }
                }
            )
        # Row heights for banner, KPI strip, spacer, header
        for r_idx, px in [(0, 38), (1, 30), (2, 12), (3, 34)]:
            reqs.append(
                {
                    "updateDimensionProperties": {
                        "range": {"sheetId": sid, "dimension": "ROWS", "startIndex": r_idx, "endIndex": r_idx + 1},
                        "properties": {"pixelSize": px},
                        "fields": "pixelSize",
                    }
                }
            )

    # Merges matching example Sheet
    merges = [
        (id_sheet_id, 0, 1, 0, 6),
        (id_sheet_id, 0, 1, 6, 9),
        (id_sheet_id, 1, 2, 5, 9),
        (id_sheet_id, 2, 3, 0, 9),
        (ta_sheet_id, 0, 1, 0, 5),
        (ta_sheet_id, 0, 1, 5, 8),
        (ta_sheet_id, 1, 2, 4, 8),
        (ta_sheet_id, 2, 3, 0, 8),
    ]
    for sid, sr, er, sc, ec in merges:
        reqs.append(
            {
                "mergeCells": {
                    "range": {"sheetId": sid, "startRowIndex": sr, "endRowIndex": er, "startColumnIndex": sc, "endColumnIndex": ec},
                    "mergeType": "MERGE_ALL",
                }
            }
        )

    # Row 1 banner & right metadata styling
    for sid, title_end, total_cols in [(id_sheet_id, 6, 9), (ta_sheet_id, 5, 8)]:
        reqs.append(
            {
                "repeatCell": {
                    "range": {"sheetId": sid, "startRowIndex": 0, "endRowIndex": 1, "startColumnIndex": 0, "endColumnIndex": title_end},
                    "cell": {
                        "userEnteredFormat": {
                            "backgroundColor": _rgb(C_WHITE),
                            "borders": {"bottom": _border(C_BORDER_CELL)},
                            "horizontalAlignment": "LEFT",
                            "verticalAlignment": "MIDDLE",
                            "padding": {"top": 6, "bottom": 6, "left": 10, "right": 8},
                            "textFormat": {"fontFamily": "Google Sans", "fontSize": 13, "bold": True, "foregroundColor": _rgb(C_INK)},
                        }
                    },
                    "fields": "userEnteredFormat(backgroundColor,borders,horizontalAlignment,verticalAlignment,padding,textFormat)",
                }
            }
        )
        reqs.append(
            {
                "repeatCell": {
                    "range": {"sheetId": sid, "startRowIndex": 0, "endRowIndex": 1, "startColumnIndex": title_end, "endColumnIndex": total_cols},
                    "cell": {
                        "userEnteredFormat": {
                            "backgroundColor": _rgb(C_WHITE),
                            "borders": {"bottom": _border(C_BORDER_CELL)},
                            "horizontalAlignment": "RIGHT",
                            "verticalAlignment": "MIDDLE",
                            "padding": {"top": 6, "bottom": 6, "left": 8, "right": 10},
                            "textFormat": {"fontFamily": "Google Sans Text", "fontSize": 10, "bold": True, "foregroundColor": _rgb(C_INK_BLUE)},
                        }
                    },
                    "fields": "userEnteredFormat(backgroundColor,borders,horizontalAlignment,verticalAlignment,padding,textFormat)",
                }
            }
        )

    # Row 2 KPI pills (exact AAA pairs)
    id_kpi_styles = [
        (0, 1, C_WHITE, C_INK, "CENTER", True, "Google Sans"),
        (1, 2, PILL_RED[0], PILL_RED[1], "CENTER", True, "Google Sans"),
        (2, 3, PILL_AMBER[0], PILL_AMBER[1], "CENTER", True, "Google Sans"),
        (3, 4, PILL_BLUE[0], PILL_BLUE[1], "CENTER", True, "Google Sans"),
        (4, 5, PILL_KPI[0], PILL_KPI[1], "CENTER", True, "Google Sans"),
        (5, 9, C_WHITE, C_INK_BLUE, "RIGHT", False, "Google Sans Text"),
    ]
    ta_kpi_styles = [
        (0, 1, C_WHITE, C_INK, "CENTER", True, "Google Sans"),
        (1, 2, PILL_RED[0], PILL_RED[1], "CENTER", True, "Google Sans"),
        (2, 3, PILL_BLUE[0], PILL_BLUE[1], "CENTER", True, "Google Sans"),
        (3, 4, PILL_KPI[0], PILL_KPI[1], "CENTER", True, "Google Sans"),
        (4, 8, C_WHITE, C_INK_BLUE, "RIGHT", False, "Google Sans Text"),
    ]
    for sid, styles in [(id_sheet_id, id_kpi_styles), (ta_sheet_id, ta_kpi_styles)]:
        for sc, ec, bg, fg, align, bold, font in styles:
            reqs.append(
                {
                    "repeatCell": {
                        "range": {"sheetId": sid, "startRowIndex": 1, "endRowIndex": 2, "startColumnIndex": sc, "endColumnIndex": ec},
                        "cell": {
                            "userEnteredFormat": {
                                "backgroundColor": _rgb(bg),
                                "horizontalAlignment": align,
                                "verticalAlignment": "MIDDLE",
                                "textFormat": {"fontFamily": font, "fontSize": 10, "bold": bold, "foregroundColor": _rgb(fg)},
                            }
                        },
                        "fields": "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)",
                    }
                }
            )

    # Row 4 deep blue headers
    for sid, cols, center_cols in [
        (id_sheet_id, 9, {1, 2, 7}),
        (ta_sheet_id, 8, {1, 6}),
    ]:
        for c_idx in range(cols):
            reqs.append(
                {
                    "repeatCell": {
                        "range": {"sheetId": sid, "startRowIndex": 3, "endRowIndex": 4, "startColumnIndex": c_idx, "endColumnIndex": c_idx + 1},
                        "cell": {
                            "userEnteredFormat": {
                                "backgroundColor": _rgb(C_BLUE_HEADER),
                                "horizontalAlignment": "CENTER" if c_idx in center_cols else "LEFT",
                                "verticalAlignment": "MIDDLE",
                                "padding": {"top": 6, "bottom": 6, "left": 8, "right": 8},
                                "textFormat": {"fontFamily": "Google Sans", "fontSize": 10, "bold": True, "foregroundColor": _rgb(C_WHITE)},
                            }
                        },
                        "fields": "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,padding,textFormat)",
                    }
                }
            )

    # Data rows (Row 5+): pure white rows, crisp #b8cce8 grid borders, #1a43b8 lesson dividers
    b_all = {
        "top": _border(C_BORDER_CELL),
        "bottom": _border(C_BORDER_CELL),
        "left": _border(C_BORDER_CELL),
        "right": _border(C_BORDER_CELL),
    }
    for sid, cols, end_r, center_cols, loc_col, lesson_starts in [
        (id_sheet_id, 9, id_end, {1, 2, 7}, 4, id_lesson_starts or []),
        (ta_sheet_id, 8, ta_end, {1, 6}, 2, ta_lesson_starts or []),
    ]:
        reqs.append(
            {
                "repeatCell": {
                    "range": {"sheetId": sid, "startRowIndex": 4, "endRowIndex": end_r, "startColumnIndex": 0, "endColumnIndex": cols},
                    "cell": {
                        "userEnteredFormat": {
                            "backgroundColor": _rgb(C_WHITE),
                            "borders": b_all,
                            "horizontalAlignment": "LEFT",
                            "verticalAlignment": "TOP",
                            "wrapStrategy": "WRAP",
                            "padding": {"top": 6, "bottom": 6, "left": 8, "right": 8},
                            "textFormat": {"fontFamily": "Google Sans Text", "fontSize": 10, "bold": False, "foregroundColor": _rgb(C_INK)},
                        }
                    },
                    "fields": "userEnteredFormat(backgroundColor,borders,horizontalAlignment,verticalAlignment,wrapStrategy,padding,textFormat)",
                }
            }
        )
        reqs.append(
            {
                "repeatCell": {
                    "range": {"sheetId": sid, "startRowIndex": 4, "endRowIndex": end_r, "startColumnIndex": 0, "endColumnIndex": 1},
                    "cell": {"userEnteredFormat": {"textFormat": {"bold": True}}},
                    "fields": "userEnteredFormat.textFormat.bold",
                }
            }
        )
        reqs.append(
            {
                "repeatCell": {
                    "range": {"sheetId": sid, "startRowIndex": 4, "endRowIndex": end_r, "startColumnIndex": loc_col, "endColumnIndex": loc_col + 1},
                    "cell": {"userEnteredFormat": {"textFormat": {"foregroundColor": _rgb(C_INK_BLUE)}}},
                    "fields": "userEnteredFormat.textFormat.foregroundColor",
                }
            }
        )
        for cc in center_cols:
            reqs.append(
                {
                    "repeatCell": {
                        "range": {"sheetId": sid, "startRowIndex": 4, "endRowIndex": end_r, "startColumnIndex": cc, "endColumnIndex": cc + 1},
                        "cell": {"userEnteredFormat": {"horizontalAlignment": "CENTER"}},
                        "fields": "userEnteredFormat.horizontalAlignment",
                    }
                }
            )
        for r_idx in lesson_starts:
            reqs.append(
                {
                    "updateBorders": {
                        "range": {"sheetId": sid, "startRowIndex": r_idx, "endRowIndex": r_idx + 1, "startColumnIndex": 0, "endColumnIndex": cols},
                        "top": _border(C_BORDER_LESSON, style="SOLID_MEDIUM"),
                    }
                }
            )

    # Write clickable rich-text hyperlinks in TA check Col F (col index 5) AFTER repeatCell
    if ta_links_per_row:
        reqs.append(
            {
                "updateCells": {
                    "range": {
                        "sheetId": ta_sheet_id,
                        "startRowIndex": 4,
                        "endRowIndex": 4 + len(ta_links_per_row),
                        "startColumnIndex": 5,
                        "endColumnIndex": 6,
                    },
                    "rows": [{"values": [_build_link_cell(links)]} for links in ta_links_per_row],
                    "fields": "userEnteredValue,textFormatRuns,userEnteredFormat(hyperlinkDisplayType,textFormat)",
                }
            }
        )

    # Basic filters on Row 4
    reqs.append({"setBasicFilter": {"filter": {"range": {"sheetId": id_sheet_id, "startRowIndex": 3, "endRowIndex": id_end, "startColumnIndex": 0, "endColumnIndex": 9}}}})
    reqs.append({"setBasicFilter": {"filter": {"range": {"sheetId": ta_sheet_id, "startRowIndex": 3, "endRowIndex": ta_end, "startColumnIndex": 0, "endColumnIndex": 8}}}})

    # Dropdown Data Validations
    reqs.append(_dv_rule(id_sheet_id, 4, id_end, 1, ("P0", "P1", "P2")))
    reqs.append(_dv_rule(id_sheet_id, 4, id_end, 2, ID_CATEGORIES))
    reqs.append(_dv_rule(id_sheet_id, 4, id_end, 3, ID_SUBCATEGORIES))
    reqs.append(_dv_rule(id_sheet_id, 4, id_end, 7, ID_STATUSES))

    reqs.append(_dv_rule(ta_sheet_id, 4, ta_end, 1, TA_PRIORITIES))
    reqs.append(_dv_rule(ta_sheet_id, 4, ta_end, 6, TA_STATUSES))

    # Colored pill conditional format rules (exact Rule 10 / rebuild_aaa_sheet.py AAA pairs)
    for val, (bg, fg) in [
        ("P0", PILL_RED),
        ("P1", PILL_AMBER),
        ("P2", PILL_BLUE),
    ]:
        reqs.append(_cf_rule(id_sheet_id, 4, id_end, 1, val, bg, fg))
    for val, (bg, fg) in [
        ("Writing", PILL_WRITING),
        ("Images", PILL_IMAGES),
        ("Component", PILL_COMPONENT),
    ]:
        reqs.append(_cf_rule(id_sheet_id, 4, id_end, 2, val, bg, fg))
    for val, (bg, fg) in [
        ("Open", PILL_OPEN),
        ("In progress", PILL_BLUE),
        ("Resolved", PILL_IMAGES),
        ("Won't fix", PILL_CLOSED),
    ]:
        reqs.append(_cf_rule(id_sheet_id, 4, id_end, 7, val, bg, fg))

    for val, (bg, fg) in [
        ("P0", PILL_RED),
        ("Check", PILL_BLUE),
    ]:
        reqs.append(_cf_rule(ta_sheet_id, 4, ta_end, 1, val, bg, fg))
    for val, (bg, fg) in [
        ("Needs TA check", PILL_AMBER),
        ("Confirmed", PILL_RED),
        ("Not an issue", PILL_CLOSED),
        ("Fixed", PILL_IMAGES),
    ]:
        reqs.append(_cf_rule(ta_sheet_id, 4, ta_end, 6, val, bg, fg))

    return reqs


def export_review_to_sheet(
    review_data: dict[str, Any],
    *,
    mode: str = "create",
    target_spreadsheet_id: str = "",
    title_override: str = "",
) -> dict[str, Any]:
    """Export all non-cut findings into a formatted 2-tab Google Sheet (ID review + TA check)."""
    code = str(review_data.get("course_code") or "")
    course_title = str(review_data.get("course_title") or code)
    sheet_title = (title_override or f"Peer review - {code}: {course_title}").strip()

    parity = review_data.get("parity") or {}
    branch_raw = str(parity.get("matched_branch") or (review_data.get("worktree") or {}).get("branch") or "")
    branch_short = branch_raw[len("origin/"):] if branch_raw.startswith("origin/") else branch_raw
    sync_note = "Synced with live GCS" if parity.get("all_matched") else "Branch review"
    branch_banner = f"Branch: {branch_short}  |  {sync_note}" if branch_short else sync_note

    # Preserve Status/Author notes/TA status/TA notes if updating an existing Sheet
    id_preserved: dict[tuple[str, str, str], tuple[str, str]] = {}
    ta_preserved: dict[tuple[str, str, str], tuple[str, str]] = {}
    prev_counts = {"ID review": 0, "TA check": 0}
    existing_info: dict[str, Any] | None = None

    spreadsheet_id = target_spreadsheet_id.strip() if mode == "update" else ""
    if mode == "update" and spreadsheet_id:
        id_preserved, ta_preserved, prev_counts = _read_existing_sheet_notes(spreadsheet_id)
        existing_info = json.loads(_run_gsheets(["readonly", "info", spreadsheet_id, "--json"]))
        sheets_by_title = {
            (sh.get("properties") or {}).get("title", ""): (sh.get("properties") or {}).get("sheetId", 0)
            for sh in (existing_info.get("sheets") or [])
        }
        if "ID review" not in sheets_by_title:
            _run_gsheets(["mutate", "add-sheet", spreadsheet_id, "--title", "ID review"])
        if "TA check" not in sheets_by_title:
            _run_gsheets(["mutate", "add-sheet", spreadsheet_id, "--title", "TA check"])
        existing_info = json.loads(_run_gsheets(["readonly", "info", spreadsheet_id, "--json"]))
        sheets_by_title = {
            (sh.get("properties") or {}).get("title", ""): (sh.get("properties") or {}).get("sheetId", 0)
            for sh in (existing_info.get("sheets") or [])
        }
        id_sheet_id = int(sheets_by_title["ID review"])
        ta_sheet_id = int(sheets_by_title["TA check"])
    else:
        create_out = _run_gsheets(["mutate", "create", "--title", sheet_title, "--json"])
        created = json.loads(create_out)
        spreadsheet_id = str(created.get("spreadsheetId") or created.get("id") or "").strip()
        if not spreadsheet_id:
            m = re.search(r"/spreadsheets/d/([A-Za-z0-9_-]{15,})", create_out)
            if m:
                spreadsheet_id = m.group(1)
        if not spreadsheet_id:
            raise RuntimeError(f"Could not determine created spreadsheet ID from gsheets output: {create_out[:200]}")

        info = json.loads(_run_gsheets(["readonly", "info", spreadsheet_id, "--json"]))
        first_sheet = (info.get("sheets") or [{}])[0]
        id_sheet_id = int((first_sheet.get("properties") or {}).get("sheetId", 0))
        _run_gsheets(["mutate", "rename-sheet", spreadsheet_id, "--sheet-id", str(id_sheet_id), "--title", "ID review"])
        _run_gsheets(["mutate", "add-sheet", spreadsheet_id, "--title", "TA check"])
        info2 = json.loads(_run_gsheets(["readonly", "info", spreadsheet_id, "--json"]))
        sheets_by_title = {
            (sh.get("properties") or {}).get("title", ""): (sh.get("properties") or {}).get("sheetId", 0)
            for sh in (info2.get("sheets") or [])
        }
        ta_sheet_id = int(sheets_by_title["TA check"])

    # Collect & sort rows across all pages in course order
    id_rows_raw: list[tuple[int, int, int, str, list[str]]] = []
    ta_rows_raw: list[tuple[int, int, list[str], list[dict[str, str]]]] = []

    prio_rank = {"p0": 0, "p1": 1, "p2": 2}
    cat_rank = {"Writing": 0, "Images": 1, "Component": 2}

    for p_idx, page in enumerate(review_data.get("pages") or []):
        lesson_lbl = str(page.get("tab_title") or page.get("page_title") or f"Page {p_idx + 1}")
        for f in page.get("findings") or []:
            if f.get("cut"):
                continue
            sec = str(f.get("section") or "p1")
            cat = str(f.get("category") or "Writing")
            loc = str(f.get("location") or "").strip()
            issue = str(f.get("issue") or "").strip()
            sol = str(f.get("suggested_solution") or "").strip()
            links = [lk for lk in (f.get("issue_links") or []) if isinstance(lk, dict) and str(lk.get("url") or "").strip()]
            sig = _finding_sig(lesson_lbl, loc, issue)

            is_ta = sec == "tech" or cat == "Technical accuracy"
            if is_ta:
                ta_prio = str(f.get("ta_priority") or ("P0" if sec == "p0" else "Check"))
                if ta_prio not in TA_PRIORITIES:
                    ta_prio = "P0" if sec == "p0" else "Check"
                saved_st, saved_note = ta_preserved.get(sig, ("", ""))
                ta_status = saved_st or str(f.get("status") or "Needs TA check")
                if ta_status not in TA_STATUSES:
                    ta_status = "Needs TA check"
                ta_notes = saved_note or str(f.get("notes") or "")
                ta_rows_raw.append(
                    (
                        p_idx,
                        0 if ta_prio == "P0" else 1,
                        [lesson_lbl, ta_prio, loc, issue, sol, "", ta_status, ta_notes],
                        links,
                    )
                )
            else:
                prio_lbl = sec.upper() if sec in prio_rank else "P1"
                sheet_cat, sheet_sub = infer_sheet_category_and_sub(f)
                saved_st, saved_note = id_preserved.get(sig, ("", ""))
                id_status = saved_st or str(f.get("status") or "Open")
                if id_status not in ID_STATUSES:
                    id_status = "Open"
                author_notes = saved_note or str(f.get("notes") or "")
                id_rows_raw.append(
                    (
                        p_idx,
                        prio_rank.get(sec, 1),
                        cat_rank.get(sheet_cat, 0),
                        sheet_sub,
                        [lesson_lbl, prio_lbl, sheet_cat, sheet_sub, loc, issue, sol, id_status, author_notes],
                    )
                )

    id_rows_raw.sort(key=lambda x: (x[0], x[1], x[2], x[3]))
    ta_rows_raw.sort(key=lambda x: (x[0], x[1]))

    id_data_rows = [r[4] for r in id_rows_raw]
    ta_data_rows = [r[2] for r in ta_rows_raw]
    ta_links_per_row = [r[3] for r in ta_rows_raw]

    id_end_row = max(5, 4 + len(id_data_rows))
    ta_end_row = max(5, 4 + len(ta_data_rows))

    # Pad shrunken rows on update to avoid visual clear flash
    id_write_rows = list(id_data_rows)
    if prev_counts["ID review"] > len(id_write_rows):
        id_write_rows.extend([[""] * 9 for _ in range(prev_counts["ID review"] - len(id_write_rows))])
    ta_write_rows = list(ta_data_rows)
    if prev_counts["TA check"] > len(ta_write_rows):
        ta_write_rows.extend([[""] * 8 for _ in range(prev_counts["TA check"] - len(ta_write_rows))])

    # Batch 1: USER_ENTERED headers & Row 2 live KPI formulas
    formula_ops = [
        {
            "op": "write",
            "range": "'ID review'!A1:I4",
            "data": [
                [f"Peer review: {code} ({course_title})", "", "", "", "", "", branch_banner, "", ""],
                [
                    f'="Total: " & COUNTA(A5:A{id_end_row})',
                    f'="P0: " & COUNTIF(B5:B{id_end_row},"P0")',
                    f'="P1: " & COUNTIF(B5:B{id_end_row},"P1")',
                    f'="P2: " & COUNTIF(B5:B{id_end_row},"P2")',
                    f'="Open: " & COUNTIF(H5:H{id_end_row},"Open") & "  |  Resolved: " & COUNTIF(H5:H{id_end_row},"Resolved")',
                    "Sorted by lesson order, priority, and category. Filter any column header below.",
                    "",
                    "",
                    "",
                ],
                ["", "", "", "", "", "", "", "", ""],
                ["Lesson", "Priority", "Category", "Sub-category", "Location", "Issue", "Suggested solution", "Status", "Author notes"],
            ],
        },
        {
            "op": "write",
            "range": "'TA check'!A1:H4",
            "data": [
                [f"Technical accuracy check: {code} ({course_title})", "", "", "", "", "ID + AI generated  |  Verify against live docs", "", ""],
                [
                    f'="Total: " & COUNTA(A5:A{ta_end_row})',
                    f'="P0 bugs: " & COUNTIF(B5:B{ta_end_row},"P0")',
                    f'="Checks: " & COUNTIF(B5:B{ta_end_row},"Check")',
                    f'="Needs check: " & COUNTIF(G5:G{ta_end_row},"Needs TA check") & "  |  Confirmed: " & COUNTIF(G5:G{ta_end_row},"Confirmed") & "  |  Fixed: " & COUNTIF(G5:G{ta_end_row},"Fixed")',
                    "Includes P0 code and Course Map bugs (top of each lesson) plus standard TA verification checks.",
                    "",
                    "",
                    "",
                ],
                ["", "", "", "", "", "", "", ""],
                ["Lesson", "Priority", "Location", "Issue", "Suggested solution", "Official doc source", "TA status", "TA notes"],
            ],
        },
    ]

    # Batch 2: RAW data rows (defends against accidental formula parsing on prose starting with - or =)
    raw_data_ops: list[dict[str, Any]] = []
    if id_write_rows:
        raw_data_ops.append({"op": "write", "range": "'ID review'!A5", "data": id_write_rows})
    if ta_write_rows:
        raw_data_ops.append({"op": "write", "range": "'TA check'!A5", "data": ta_write_rows})

    # Track lesson boundary row indices (0-indexed) for SOLID_MEDIUM #1a43b8 lesson dividers
    id_lesson_starts: list[int] = []
    prev_l = None
    for idx, row in enumerate(id_data_rows):
        if row[0] != prev_l:
            id_lesson_starts.append(4 + idx)
            prev_l = row[0]
    ta_lesson_starts: list[int] = []
    prev_l = None
    for idx, row in enumerate(ta_data_rows):
        if row[0] != prev_l:
            ta_lesson_starts.append(4 + idx)
            prev_l = row[0]

    # Batch 3: Atomic formatting, merges, filters, colored dropdown pills, lesson dividers, and clickable links
    raw_batch_reqs = _build_formatting_requests(
        id_sheet_id=id_sheet_id,
        ta_sheet_id=ta_sheet_id,
        id_row_count=len(id_data_rows),
        ta_row_count=len(ta_data_rows),
        ta_links_per_row=ta_links_per_row,
        id_lesson_starts=id_lesson_starts,
        ta_lesson_starts=ta_lesson_starts,
        existing_info=existing_info,
    )

    with tempfile.TemporaryDirectory() as td:
        f_form = Path(td) / "formulas.json"
        f_data = Path(td) / "data.json"
        f_raw = Path(td) / "raw_batch.json"

        f_form.write_text(json.dumps(formula_ops, ensure_ascii=False), encoding="utf-8")
        _run_gsheets(["mutate", "batch", spreadsheet_id, "-f", str(f_form), "--value-input", "USER_ENTERED"])

        if raw_data_ops:
            f_data.write_text(json.dumps(raw_data_ops, ensure_ascii=False), encoding="utf-8")
            _run_gsheets(["mutate", "batch", spreadsheet_id, "-f", str(f_data), "--value-input", "RAW"])

        f_raw.write_text(json.dumps({"requests": raw_batch_reqs}, ensure_ascii=False), encoding="utf-8")
        _run_gsheets(["mutate", "raw-batch", spreadsheet_id, "-f", str(f_raw)])

    sheet_url = f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit"
    return {
        "ok": True,
        "spreadsheet_id": spreadsheet_id,
        "spreadsheet_url": sheet_url,
        "title": sheet_title,
        "id_review_rows": len(id_data_rows),
        "ta_check_rows": len(ta_data_rows),
        "mode": "update" if (mode == "update" and target_spreadsheet_id.strip()) else "create",
    }


def parse_sheet_markdown_dump(raw_text: str) -> tuple[dict[str, list[dict[str, Any]]], dict[str, int]]:
    """Parse `gsheets readonly read-all --markdown-links` output from the 2-tab Sheet format into per-lesson findings."""
    by_lesson: dict[str, list[dict[str, Any]]] = {}
    counts = {"id_rows": 0, "ta_rows": 0, "links": 0}

    def add_row(lesson: str, item: dict[str, Any]) -> None:
        by_lesson.setdefault(lesson, []).append(item)

    # Split cleanly into tab sections
    cur_tab = ""
    rows_buffer: list[tuple[str, list[str]]] = []
    # Note: multiline cells inside read-all output wrap across lines without starting with a known Lesson+Priority
    valid_lessons = {
        "Course intro", "Course introduction", "Lesson 1", "Lesson 2", "Lesson 3", "Lesson 4",
        "Lesson 5", "Lesson 6", "Lesson 7", "Lesson 8", "Course summary", "Knowledge check",
    }

    lines = raw_text.splitlines()
    for line in lines:
        if line.startswith("--- ") and line.endswith(" ---"):
            cur_tab = line[4:-4].strip()
            continue
        if not cur_tab or cur_tab not in ("ID review", "TA check"):
            continue
        cols = line.split("\t")
        # Detect start of a real data row vs continuation line inside a multiline cell
        is_id_row = (
            cur_tab == "ID review"
            and len(cols) >= 5
            and cols[1].strip() in ("P0", "P1", "P2")
            and cols[2].strip() in ID_CATEGORIES
        )
        is_ta_row = (
            cur_tab == "TA check"
            and len(cols) >= 4
            and cols[1].strip() in ("P0", "Check")
            and (cols[0].strip() in valid_lessons or cols[0].strip().startswith("Lesson "))
        )

        if is_id_row or is_ta_row:
            rows_buffer.append((cur_tab, cols))
        elif rows_buffer and rows_buffer[-1][0] == cur_tab and line.strip():
            prev_cols = rows_buffer[-1][1]
            if "\t" not in line:
                prev_cols[-1] = (prev_cols[-1] + "\n" + line).strip() if prev_cols[-1] else line
            else:
                extra = line.split("\t")
                prev_cols[-1] = (prev_cols[-1] + "\n" + extra[0]).strip() if prev_cols[-1] else extra[0]
                prev_cols.extend(extra[1:])

    for tab, cols in rows_buffer:
        if tab == "ID review":
            while len(cols) < 9:
                cols.append("")
            lesson = cols[0].strip()
            prio = cols[1].strip().lower()
            cat = cols[2].strip()
            sub = cols[3].strip()
            loc = cols[4].strip()
            issue = cols[5].strip()
            sol = cols[6].strip()
            status = cols[7].strip() or "Open"
            notes = cols[8].strip()
            add_row(
                lesson,
                {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": prio if prio in ("p0", "p1", "p2") else "p1",
                    "category": cat if cat in ID_CATEGORIES else "Writing",
                    "sub_category": sub,
                    "location": loc,
                    "issue": issue,
                    "suggested_solution": sol,
                    "issue_links": [],
                    "status": status if status in ID_STATUSES else "Open",
                    "notes": notes,
                    "source": "import",
                    "cut": False,
                },
            )
            counts["id_rows"] += 1
        elif tab == "TA check":
            while len(cols) < 8:
                cols.append("")
            lesson = cols[0].strip()
            ta_prio = cols[1].strip() if cols[1].strip() in TA_PRIORITIES else "Check"
            loc = cols[2].strip()
            issue = cols[3].strip()
            sol = cols[4].strip()
            src_raw = cols[5].strip()
            ta_status = cols[6].strip() or "Needs TA check"
            ta_notes = cols[7].strip()

            links: list[dict[str, str]] = []
            for m in MD_LINK_RE.finditer(src_raw):
                links.append({"label": m.group(1).strip(), "url": m.group(2).strip()})
                counts["links"] += 1

            add_row(
                lesson,
                {
                    "id": f"f-{uuid.uuid4().hex[:8]}",
                    "section": "tech",
                    "ta_priority": ta_prio,
                    "category": "Technical accuracy",
                    "sub_category": "",
                    "location": loc,
                    "issue": issue,
                    "suggested_solution": sol,
                    "issue_links": links,
                    "status": ta_status if ta_status in TA_STATUSES else "Needs TA check",
                    "notes": ta_notes,
                    "source": "import",
                    "cut": False,
                },
            )
            counts["ta_rows"] += 1

    return by_lesson, counts
