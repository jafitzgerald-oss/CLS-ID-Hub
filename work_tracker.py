#!/usr/bin/env python3
"""Persistent Work Tracker (Jobs, Tasks, Progress Summaries, & History) for CLS ID Hub.

Stores personal workstreams, sub-task checklists, statuses (active / paused / closed),
per-task progress summaries (what's complete vs. what's outstanding), chronological
progress history, linked Jetski conversation IDs, and quick links in
reviews/work_tracker.json, and enriches course-linked jobs with live Review Queue and
Blueprint Gap Review counts.
"""

from __future__ import annotations

import json
import os
import secrets
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import blueprint_reviewer
import sync_engine

APP_DIR = Path(__file__).resolve().parent
TRACKER_PATH = APP_DIR / "reviews" / "work_tracker.json"

VALID_STATUSES = ("active", "paused", "closed")
VALID_CATEGORIES = ("course", "path", "sheet", "tool", "other")
VALID_TASK_STATES = ("not_started", "in_progress", "waiting", "done")
VALID_HISTORY_AUTHORS = ("user", "jetski", "system")
VALID_HISTORY_KINDS = ("created", "progress", "status", "completed", "reopened", "chat")

TASK_STATE_LABELS = {
    "not_started": "Not started",
    "in_progress": "In progress",
    "waiting": "Waiting / Blocked",
    "done": "Complete",
}

_LOCK = threading.Lock()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(4)}"


def _make_history_entry(
    summary: str,
    *,
    author: str = "system",
    kind: str = "progress",
    timestamp: str | None = None,
) -> dict[str, str]:
    au = author if author in VALID_HISTORY_AUTHORS else "system"
    kd = kind if kind in VALID_HISTORY_KINDS else "progress"
    return {
        "id": _new_id("hist"),
        "timestamp": (timestamp or _utc_now()).strip(),
        "author": au,
        "kind": kd,
        "summary": str(summary or "").strip()[:600],
    }


def _backfill_details_catalog(now: str) -> dict[str, dict[str, Any]]:
    """Accurate progress summaries and history for pre-existing real workstream tasks."""
    return {
        "task-mrag-1": {
            "state": "done",
            "completed_summary": "Applied all 5 Technical Architect v2.1 blueprint updates across Lesson 1, Lesson 3, and Lesson 4 in HTML, local Markdown, and all synced Google Doc tabs. 12/12 automated blueprint checks pass.",
            "outstanding_summary": "Nothing remaining on this step.",
            "history": [
                _make_history_entry(
                    "Added 3-up Cymbal Jetskis cards, 2 LLM-vs.-agent rows, and 4-property SAIF table in Lesson 1; 5-field Authority Inventory table in Lesson 3; and shared-agent permission nuance in Lesson 4.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
                _make_history_entry(
                    "Synced HTML, Markdown, and Google Docs tabs; confirmed 12/12 automated blueprint checks passing.",
                    author="jetski",
                    kind="progress",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-2": {
            "state": "done",
            "completed_summary": "Published the 10-question interactive Final quiz with live score bar, 80% pass indicator, balanced answer key, tailored per-option feedback, and $180 policy threshold alignment across HTML, Markdown, and the Google Doc Final quiz tab.",
            "outstanding_summary": "Nothing remaining — ready for final visual walkthrough.",
            "history": [
                _make_history_entry(
                    "Built interactive Final quiz HTML page, synced Markdown file, and synced Google Doc Final quiz tab.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-3": {
            "state": "done",
            "completed_summary": "Surfaced existing Google Illustrator spot illustrations (Lesson 1 autonomy risk dials and Lesson 3 confused deputy diagram) inline in Reader view and synced accessible alt-text placeholders to Markdown and Google Docs.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Added inline WebP spot illustrations in Lesson 1 and Lesson 3 and synced placeholders across Markdown and Google Docs.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-4": {
            "state": "done",
            "completed_summary": "Published the 11-question Discovery questions companion page with collapsible Facilitator guidance and synced a new Discovery questions tab to the course Google Doc.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Built Discovery questions HTML page, Markdown companion file, and synced new Google Doc tab.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-5": {
            "state": "waiting",
            "priority": 1,
            "completed_summary": "Consolidated Technical Architect SME sign-off checklist is drafted and ready to send (covers Pro Tips, Mechanisms table, and primary links).",
            "outstanding_summary": "Review the drafted sign-off note, copy and send it to the Technical Architect, and apply any final SME feedback.",
            "actions": [
                {
                    "kind": "doc_preview",
                    "label": "Preview & copy sign-off note",
                    "file_path": "/usr/local/google/home/jafitzgerald/.gemini/jetski/brain/f1e8a0f7-8b80-4aa3-86ec-583dfd52d1be/ta_sme_signoff_note.md",
                    "copyable": True,
                },
                {
                    "kind": "url",
                    "label": "Open course Google Doc",
                    "url": "https://docs.google.com/document/d/1IHJd8uXt1NzOtIkrmtyL2BsSfJyOXgjloi_Bul09H0Q/edit",
                },
            ],
            "history": [
                _make_history_entry(
                    "Drafted consolidated Technical Architect SME sign-off note with remaining editorial review questions.",
                    author="jetski",
                    kind="progress",
                    timestamp=now,
                ),
                _make_history_entry(
                    "Waiting to send the sign-off note and confirm Technical Architect approval.",
                    author="system",
                    kind="status",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-6": {
            "state": "waiting",
            "priority": 1,
            "completed_summary": "All 10 other course tabs sync cleanly with Google Docs. Pre-existing conflict on the Course Design Document tab was intentionally left untouched so no edits are overwritten.",
            "outstanding_summary": "Open the split-screen comparison below to review local vs. Google Doc differences and choose which version to keep.",
            "actions": [
                {
                    "kind": "gdocs_compare",
                    "label": "Compare side by side",
                    "course_code": "P-MRAGSD-A",
                    "markdown_file": "course_design_document.md",
                    "doc_url": "https://docs.google.com/document/d/1IHJd8uXt1NzOtIkrmtyL2BsSfJyOXgjloi_Bul09H0Q/edit?tab=t.wio6amz2fxx0",
                },
                {
                    "kind": "url",
                    "label": "Open Google Doc tab",
                    "url": "https://docs.google.com/document/d/1IHJd8uXt1NzOtIkrmtyL2BsSfJyOXgjloi_Bul09H0Q/edit?tab=t.wio6amz2fxx0",
                },
            ],
            "history": [
                _make_history_entry(
                    "Detected pre-existing sync conflict on the Course Design Document tab; paused sync on that tab pending your side-by-side decision.",
                    author="system",
                    kind="status",
                    timestamp=now,
                ),
            ],
        },
        "task-mrag-7": {
            "state": "not_started",
            "priority": 1,
            "completed_summary": "All course HTML updates, Final quiz, and Discovery questions are saved locally on your feature branch with zero commits made yet.",
            "outstanding_summary": "Walk through the updated course pages, review your uncommitted Git changes, and approve committing and pushing to GitHub.",
            "actions": [
                {
                    "kind": "course_page",
                    "label": "Open course in Hub",
                    "course_code": "P-MRAGSD-A",
                    "filename": "P-MRAGSD-A_index.html",
                },
                {
                    "kind": "git_diff",
                    "label": "Review Git changes",
                    "scope": "course_content/P-MRAGSD-A",
                },
            ],
            "history": [
                _make_history_entry(
                    "Ready for visual walkthrough after SME sign-off and Course Design Document sync are settled.",
                    author="system",
                    kind="created",
                    timestamp=now,
                ),
            ],
        },
        "task-path-1": {
            "state": "not_started",
            "priority": 1,
            "completed_summary": "Initial Security Learning Path HTML landing page is live in CLS ID Hub for preview.",
            "outstanding_summary": "Review copy, course cards, links, and layout in security_learning_path.html and polish anything that needs updating.",
            "actions": [
                {
                    "kind": "url",
                    "label": "Open Security Learning Path",
                    "url": "/course_content/paths/agent_security/security_learning_path.html",
                },
            ],
            "history": [
                _make_history_entry(
                    "Tracked Security Learning Path landing page for copy and link polish.",
                    author="system",
                    kind="created",
                    timestamp=now,
                ),
            ],
        },
        "task-path-2": {
            "state": "not_started",
            "priority": 1,
            "completed_summary": "Waiting on copy and link polish in Step 1.",
            "outstanding_summary": "Verify final rendering in CLS ID Hub and approve committing and pushing alongside the course.",
            "actions": [
                {
                    "kind": "url",
                    "label": "Open Security Learning Path",
                    "url": "/course_content/paths/agent_security/security_learning_path.html",
                },
                {
                    "kind": "git_diff",
                    "label": "Review Git changes",
                    "scope": "course_content/paths/agent_security",
                },
            ],
            "history": [
                _make_history_entry(
                    "Queued final pre-commit verification for Security Learning Path.",
                    author="system",
                    kind="created",
                    timestamp=now,
                ),
            ],
        },
        "task-cat-1": {
            "state": "done",
            "priority": 2,
            "completed_summary": "Built 57 interactive component previews across 8 categories at /component-catalog with search, filters, and a light/dark preview toggle.",
            "outstanding_summary": "Nothing remaining on the initial build.",
            "history": [
                _make_history_entry(
                    "Completed all 57 interactive component previews across 8 categories.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-cat-2": {
            "state": "not_started",
            "priority": 2,
            "completed_summary": "All 57 interactive previews are live and browsable locally.",
            "outstanding_summary": "Review catalog copy, labels, and usage examples to make sure everything is clear before sharing with the Technical Architect.",
            "actions": [
                {
                    "kind": "url",
                    "label": "Open Component Catalog",
                    "url": "/component-catalog",
                },
            ],
            "history": [
                _make_history_entry(
                    "Open for copy and example refinement prior to Technical Architect review.",
                    author="system",
                    kind="created",
                    timestamp=now,
                ),
            ],
        },
        "task-crh-1": {
            "state": "done",
            "completed_summary": "Built dedicated Blueprint Gap Review workspace with side-by-side diffs and a unified Notification Bell.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Shipped Blueprint Gap Review workspace and Notification Bell.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-crh-2": {
            "state": "done",
            "completed_summary": "Built homepage My Jobs & Tasks tracker, fixed Final quiz badge and page ordering, and hardened Blueprint patch insertion boundaries.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Shipped homepage job tracker, quiz ordering, and Blueprint patcher improvements.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-crh-3": {
            "state": "not_started",
            "priority": 2,
            "completed_summary": "Intentionally removed features are documented in SHELVED_FEATURES.md so nothing is lost.",
            "outstanding_summary": "Review SHELVED_FEATURES.md and decide which items to restore vs. permanently retire.",
            "actions": [
                {
                    "kind": "doc_preview",
                    "label": "View shelved features",
                    "file_path": "/usr/local/google/home/jafitzgerald/course-review-app/SHELVED_FEATURES.md",
                    "copyable": False,
                },
            ],
            "history": [
                _make_history_entry(
                    "Logged open review of SHELVED_FEATURES.md.",
                    author="system",
                    kind="created",
                    timestamp=now,
                ),
            ],
        },
        "task-sheet-1": {
            "state": "done",
            "completed_summary": "Populated the Current Components tab with all 40 official components, embedded previews, and GitHub links.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Completed Current Components tab with 40 official components.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-sheet-2": {
            "state": "done",
            "completed_summary": "Populated the Feature Requests tab with 54 Rise-style blocks prioritized P0–P3 and 5 reviewer columns.",
            "outstanding_summary": "Nothing remaining.",
            "history": [
                _make_history_entry(
                    "Completed Feature Requests tab with 54 prioritized blocks and 5 reviewer columns.",
                    author="jetski",
                    kind="completed",
                    timestamp=now,
                ),
            ],
        },
        "task-sheet-3": {
            "state": "waiting",
            "priority": 3,
            "completed_summary": "Audit sheet itself is shared as Editor with the team Google Chat space; 40 full-size PNG previews are uploaded to the Drive folder.",
            "outstanding_summary": "When ready to resume this paused job, grant Viewer access on the Component Catalog Previews Drive folder to the team Chat space so all 5 IDs can open full-size previews.",
            "actions": [
                {
                    "kind": "url",
                    "label": "Open Previews Drive folder",
                    "url": "https://drive.google.com/drive/folders/15mmXaE9M-1rW2CzUkOV_FX3NN2JZGY4b",
                },
            ],
            "history": [
                _make_history_entry(
                    "Paused for now — previews Drive folder still needs Viewer access before team review starts.",
                    author="system",
                    kind="status",
                    timestamp=now,
                ),
            ],
        },
        "task-sheet-4": {
            "state": "waiting",
            "priority": 3,
            "completed_summary": "5 reviewer columns (James, Barry, Celeste, Cherize, Hannel) are set up in the sheet (0 reviewer notes yet).",
            "outstanding_summary": "Resume once the previews folder is shared, kick off the 5-ID review, and incorporate feedback.",
            "actions": [
                {
                    "kind": "url",
                    "label": "Open Audit & Feature Requests Sheet",
                    "url": "https://docs.google.com/spreadsheets/d/118LW122PyB3i9wNAXyOoM-y5LzS1pe3lZ2Dg0IKiX_8/edit",
                },
            ],
            "history": [
                _make_history_entry(
                    "Paused pending resumption of the Component Catalog Audit workstream.",
                    author="system",
                    kind="status",
                    timestamp=now,
                ),
            ],
        },
    }


def _default_seed_jobs(now: str) -> list[dict[str, Any]]:
    """Pre-seed with the user's current real workstreams and completed milestones."""
    details = _backfill_details_catalog(now)

    def _task(tid: str, text: str, done: bool) -> dict[str, Any]:
        meta = details.get(tid) or {}
        state = "done" if done else str(meta.get("state") or "not_started")
        hist = meta.get("history") or [
            _make_history_entry(
                f"Completed: {text}" if done else f"Created task: {text}",
                author="system",
                kind="completed" if done else "created",
                timestamp=now,
            )
        ]
        return {
            "id": tid,
            "text": text,
            "done": done,
            "state": state,
            "priority": int(meta.get("priority") or 2),
            "completed_summary": str(meta.get("completed_summary") or ""),
            "outstanding_summary": str(meta.get("outstanding_summary") or ""),
            "actions": list(meta.get("actions") or []),
            "conversation_id": "",
            "history": hist,
            "created_at": now,
            "updated_at": now,
            "completed_at": now if done else "",
        }

    return [
        {
            "id": "job-mrag-course",
            "title": "Mitigate the Risks of Agentic Systems",
            "category": "course",
            "status": "active",
            "course_code": "P-MRAGSD-A",
            "notes": "All 12 automated blueprint checks pass (HTML, Markdown, and 11 Google Doc tabs synced). Waiting on Technical Architect sign-off and final GitHub review.",
            "conversation_id": "",
            "conversation_title": "",
            "links": [
                {
                    "label": "Google Doc (11 tabs)",
                    "url": "https://docs.google.com/document/d/1IHJd8uXt1NzOtIkrmtyL2BsSfJyOXgjloi_Bul09H0Q/edit",
                },
                {
                    "label": "Final quiz preview",
                    "url": "/course_content/P-MRAGSD-A/P-MRAGSD-A_final_quiz.html",
                },
                {
                    "label": "Discovery questions",
                    "url": "/course_content/P-MRAGSD-A/P-MRAGSD-A_discovery_questions.html",
                },
            ],
            "tasks": [
                _task("task-mrag-1", "Apply 5 approved blueprint updates across Lessons 1, 3, and 4 (HTML, Markdown, Google Docs)", True),
                _task("task-mrag-2", "Publish 10-question Final quiz across HTML, Markdown, and Google Doc tab", True),
                _task("task-mrag-3", "Surface Lesson 1 and Lesson 3 spot illustrations inline and sync placeholders", True),
                _task("task-mrag-4", "Build 11-question Discovery questions companion page and sync new Google Doc tab", True),
                _task("task-mrag-5", "Send Technical Architect SME sign-off note (Pro Tips, Mechanisms table, primary links)", False),
                _task("task-mrag-6", "Resolve pre-existing sync conflict on the Course Design Document tab", False),
                _task("task-mrag-7", "Complete final visual walkthrough and approve GitHub commit and push", False),
            ],
            "history": [
                _make_history_entry("Completed all buildable TA v2.1 blueprint updates, Final quiz, spot illustrations, and Discovery questions.", author="jetski", kind="progress", timestamp=now),
            ],
            "created_at": now,
            "updated_at": now,
            "closed_at": "",
        },
        {
            "id": "job-security-path",
            "title": "Security Learning Path (Agent Ecosystem)",
            "category": "path",
            "status": "active",
            "course_code": "path--agent_security",
            "notes": "Polish the Agent Security, Governance, and Observability landing page before committing alongside the course.",
            "conversation_id": "",
            "conversation_title": "",
            "links": [
                {
                    "label": "Open learning path",
                    "url": "/course_content/paths/agent_security/security_learning_path.html",
                }
            ],
            "tasks": [
                _task("task-path-1", "Review and polish security_learning_path.html copy and links", False),
                _task("task-path-2", "Final check before committing and pushing to GitHub", False),
            ],
            "history": [
                _make_history_entry("Tracked landing page polish ahead of GitHub commit.", author="system", kind="created", timestamp=now),
            ],
            "created_at": now,
            "updated_at": now,
            "closed_at": "",
        },
        {
            "id": "job-local-catalog",
            "title": "Personal Local Component Catalog",
            "category": "tool",
            "status": "active",
            "course_code": "",
            "notes": "57 interactive components across 8 categories with light/dark preview toggle. Polish before sharing with the Technical Architect.",
            "conversation_id": "",
            "conversation_title": "",
            "links": [
                {
                    "label": "Open Component Catalog",
                    "url": "/component-catalog",
                }
            ],
            "tasks": [
                _task("task-cat-1", "Build 57 interactive component previews across 8 categories", True),
                _task("task-cat-2", "Refine catalog copy and examples before sharing with the Technical Architect", False),
            ],
            "history": [
                _make_history_entry("Built 57 interactive component previews; ready for copy polish.", author="jetski", kind="progress", timestamp=now),
            ],
            "created_at": now,
            "updated_at": now,
            "closed_at": "",
        },
        {
            "id": "job-crh-app",
            "title": "CLS ID Hub",
            "category": "tool",
            "status": "active",
            "course_code": "",
            "notes": "Local review workspace for HTML courses, Google Docs sync, Blueprint Gap Review, and job tracking.",
            "conversation_id": "",
            "conversation_title": "",
            "links": [],
            "tasks": [
                _task("task-crh-1", "Add dedicated Blueprint Gap Review workspace and unified Notification Bell", True),
                _task("task-crh-2", "Add homepage My Jobs & Tasks tracker, Final quiz badge/order, and hardened Blueprint patcher", True),
                _task("task-crh-3", "Decide whether to restore or retire any shelved features in SHELVED_FEATURES.md", False),
            ],
            "history": [
                _make_history_entry("Added Blueprint Gap Review, Notification Bell, and homepage job tracker.", author="jetski", kind="progress", timestamp=now),
            ],
            "created_at": now,
            "updated_at": now,
            "closed_at": "",
        },
        {
            "id": "job-catalog-audit-sheet",
            "title": "Component Catalog Audit & Feature Requests Sheet",
            "category": "sheet",
            "status": "paused",
            "course_code": "",
            "notes": "Paused for now. Sheet is shared with the team Chat space; previews Drive folder still needs Viewer access before the 5 IDs open full-size PNGs.",
            "conversation_id": "",
            "conversation_title": "",
            "links": [
                {
                    "label": "Audit & Feature Requests Sheet",
                    "url": "https://docs.google.com/spreadsheets/d/118LW122PyB3i9wNAXyOoM-y5LzS1pe3lZ2Dg0IKiX_8/edit",
                },
                {
                    "label": "Full-size Previews Folder",
                    "url": "https://drive.google.com/drive/folders/15mmXaE9M-1rW2CzUkOV_FX3NN2JZGY4b",
                },
            ],
            "tasks": [
                _task("task-sheet-1", "Populate Current Components tab (40 official components with embedded previews and GitHub links)", True),
                _task("task-sheet-2", "Populate Feature Requests tab (54 Rise-style blocks prioritized P0–P3 with 5 reviewer columns)", True),
                _task("task-sheet-3", "Share Component Catalog Previews Drive folder (Viewer access) with team Chat space", False),
                _task("task-sheet-4", "Coordinate 5-ID review (James, Barry, Celeste, Cherize, Hannel) and iterate on feedback", False),
            ],
            "history": [
                _make_history_entry("Paused while prioritizing Mitigate the Risks of Agentic Systems and CLS ID Hub.", author="system", kind="status", timestamp=now),
            ],
            "created_at": now,
            "updated_at": now,
            "closed_at": "",
        },
    ]


VALID_ACTION_KINDS = ("gdocs_compare", "doc_preview", "git_diff", "course_page", "url")


def _normalize_actions(raw_actions: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not isinstance(raw_actions, list):
        return out
    for item in raw_actions[:6]:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "").strip().lower()
        if kind not in VALID_ACTION_KINDS:
            continue
        label = str(item.get("label") or "").strip()[:80]
        if not label:
            continue
        cleaned: dict[str, Any] = {"kind": kind, "label": label}
        if kind == "url":
            url = str(item.get("url") or "").strip()[:500]
            if not (url.startswith("https://") or url.startswith("http://") or url.startswith("/") or url.startswith("#/")):
                continue
            cleaned["url"] = url
        elif kind == "gdocs_compare":
            cleaned["course_code"] = str(item.get("course_code") or "").strip()[:80]
            cleaned["markdown_file"] = str(item.get("markdown_file") or "").strip()[:160]
            cleaned["doc_url"] = str(item.get("doc_url") or "").strip()[:500]
        elif kind == "doc_preview":
            cleaned["file_path"] = str(item.get("file_path") or "").strip()[:500]
            cleaned["copyable"] = bool(item.get("copyable", False))
        elif kind == "git_diff":
            cleaned["scope"] = str(item.get("scope") or "").strip()[:200]
        elif kind == "course_page":
            cleaned["course_code"] = str(item.get("course_code") or "").strip()[:80]
            cleaned["filename"] = str(item.get("filename") or "").strip()[:160]
        out.append(cleaned)
    return out


def _normalize_links(raw_links: Any) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if not isinstance(raw_links, list):
        return out
    for item in raw_links[:6]:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label") or "").strip()[:80]
        url = str(item.get("url") or "").strip()[:500]
        if not url:
            continue
        if not (url.startswith("https://") or url.startswith("http://") or url.startswith("/") or url.startswith("#/")):
            continue
        out.append({"label": label or url, "url": url})
    return out


def _normalize_history(raw_history: Any, fallback_ts: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if not isinstance(raw_history, list):
        return out
    for item in raw_history[-80:]:
        if not isinstance(item, dict):
            continue
        summary = str(item.get("summary") or "").strip()[:600]
        if not summary:
            continue
        author = str(item.get("author") or "system").strip().lower()
        if author not in VALID_HISTORY_AUTHORS:
            author = "system"
        kind = str(item.get("kind") or "progress").strip().lower()
        if kind not in VALID_HISTORY_KINDS:
            kind = "progress"
        out.append(
            {
                "id": str(item.get("id") or "").strip() or _new_id("hist"),
                "timestamp": str(item.get("timestamp") or "").strip() or fallback_ts,
                "author": author,
                "kind": kind,
                "summary": summary,
            }
        )
    return out


def _normalize_task_state(raw_state: Any, done: bool) -> str:
    if done:
        return "done"
    st = str(raw_state or "").strip().lower()
    if st in ("not_started", "in_progress", "waiting"):
        return st
    return "not_started"


def _normalize_tasks(raw_tasks: Any, now: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not isinstance(raw_tasks, list):
        return out
    for item in raw_tasks[:100]:
        if isinstance(item, str):
            text = item.strip()[:300]
            if text:
                out.append(
                    {
                        "id": _new_id("task"),
                        "text": text,
                        "done": False,
                        "state": "not_started",
                        "completed_summary": "",
                        "outstanding_summary": text,
                        "conversation_id": "",
                        "history": [_make_history_entry(f"Created task: {text}", author="user", kind="created", timestamp=now)],
                        "created_at": now,
                        "updated_at": now,
                        "completed_at": "",
                    }
                )
        elif isinstance(item, dict):
            text = str(item.get("text") or "").strip()[:300]
            if not text:
                continue
            done = bool(item.get("done", False))
            state = _normalize_task_state(item.get("state"), done)
            if state == "done":
                done = True
            tid = str(item.get("id") or "").strip() or _new_id("task")
            created_at = str(item.get("created_at") or "").strip() or now
            updated_at = str(item.get("updated_at") or "").strip() or created_at
            completed_at = str(item.get("completed_at") or "").strip()
            if done and not completed_at:
                completed_at = now
            if not done:
                completed_at = ""
            history = _normalize_history(item.get("history"), created_at)
            if not history:
                history = [
                    _make_history_entry(
                        f"Completed: {text}" if done else f"Created task: {text}",
                        author="system",
                        kind="completed" if done else "created",
                        timestamp=completed_at or created_at,
                    )
                ]
            out.append(
                {
                    "id": tid,
                    "text": text,
                    "done": done,
                    "state": state,
                    "priority": int(item.get("priority") or 2) if int(item.get("priority") or 2) in (1, 2, 3) else 2,
                    "completed_summary": str(item.get("completed_summary") or "").strip()[:1000],
                    "outstanding_summary": str(item.get("outstanding_summary") or "").strip()[:1000],
                    "actions": _normalize_actions(item.get("actions")),
                    "conversation_id": str(item.get("conversation_id") or "").strip()[:120],
                    "history": history,
                    "created_at": created_at,
                    "updated_at": updated_at,
                    "completed_at": completed_at,
                }
            )
    return out


def _ensure_rich_schema_unlocked(store: dict[str, Any]) -> bool:
    """Non-destructively upgrade older tracker stores to v3 with priorities, actions, progress & history."""
    changed = False
    now = _utc_now()
    details = _backfill_details_catalog(now)

    if int(store.get("version") or 1) < 3:
        store["version"] = 3
        changed = True

    for job in store.get("jobs") or []:
        if not isinstance(job, dict):
            continue
        if "conversation_id" not in job:
            job["conversation_id"] = ""
            changed = True
        if "conversation_title" not in job:
            job["conversation_title"] = ""
            changed = True
        if not isinstance(job.get("history"), list):
            j_ts = str(job.get("updated_at") or job.get("created_at") or now)
            j_note = str(job.get("notes") or "").strip()
            job["history"] = [
                _make_history_entry(
                    j_note or f"Started tracking {job.get('title') or 'job'}.",
                    author="system",
                    kind="created",
                    timestamp=j_ts,
                )
            ]
            changed = True

        for task in job.get("tasks") or []:
            if not isinstance(task, dict):
                continue
            tid = str(task.get("id") or "")
            done = bool(task.get("done", False))
            t_ts = str(task.get("completed_at") or task.get("created_at") or now)
            meta = details.get(tid) or {}

            if "state" not in task or task.get("state") not in VALID_TASK_STATES:
                task["state"] = "done" if done else str(meta.get("state") or ("waiting" if job.get("status") == "paused" else "not_started"))
                changed = True
            elif done and task["state"] != "done":
                task["state"] = "done"
                changed = True
            elif not done and task["state"] == "done":
                task["state"] = "in_progress"
                changed = True

            if "completed_summary" not in task:
                if meta.get("completed_summary"):
                    task["completed_summary"] = str(meta["completed_summary"])
                elif done:
                    task["completed_summary"] = str(task.get("text") or "")
                else:
                    task["completed_summary"] = ""
                changed = True

            if "outstanding_summary" not in task:
                if meta.get("outstanding_summary"):
                    task["outstanding_summary"] = str(meta["outstanding_summary"])
                elif done:
                    task["outstanding_summary"] = "Nothing remaining."
                else:
                    task["outstanding_summary"] = str(task.get("text") or "")
                changed = True

            if "conversation_id" not in task:
                task["conversation_id"] = ""
                changed = True

            if "priority" not in task or task.get("priority") not in (1, 2, 3):
                default_prio = int(meta.get("priority") or (1 if job.get("category") in ("course", "path") else (3 if job.get("status") == "paused" else 2)))
                task["priority"] = default_prio
                changed = True

            if "actions" not in task or (not task.get("actions") and meta.get("actions")):
                task["actions"] = _normalize_actions(meta.get("actions") or [])
                changed = True

            if "updated_at" not in task:
                task["updated_at"] = t_ts
                changed = True

            if not isinstance(task.get("history"), list) or not task.get("history"):
                if meta.get("history"):
                    task["history"] = [
                        {**entry, "timestamp": t_ts} for entry in meta["history"]
                    ]
                else:
                    task["history"] = [
                        _make_history_entry(
                            f"Completed: {task.get('text', '')}" if done else f"Created task: {task.get('text', '')}",
                            author="jetski" if done else "system",
                            kind="completed" if done else "created",
                            timestamp=t_ts,
                        )
                    ]
                changed = True

    return changed


def _save_store_unlocked(store: dict[str, Any]) -> None:
    TRACKER_PATH.parent.mkdir(parents=True, exist_ok=True)
    store["version"] = 3
    store["updated_at"] = _utc_now()
    tmp = TRACKER_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(store, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, TRACKER_PATH)


def _load_store_unlocked() -> dict[str, Any]:
    if not TRACKER_PATH.is_file():
        now = _utc_now()
        store = {
            "version": 3,
            "updated_at": now,
            "jobs": _default_seed_jobs(now),
        }
        _save_store_unlocked(store)
        return store
    try:
        data = json.loads(TRACKER_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
            raise ValueError("Invalid tracker store")
        if _ensure_rich_schema_unlocked(data):
            _save_store_unlocked(data)
        return data
    except (OSError, ValueError):
        now = _utc_now()
        store = {"version": 2, "updated_at": now, "jobs": _default_seed_jobs(now)}
        _save_store_unlocked(store)
        return store


def _compute_live_signals(course_code: str) -> dict[str, int] | None:
    code = (course_code or "").strip()
    if not code:
        return None
    review_open = 0
    review_resolved = 0
    try:
        rev_raw = sync_engine.load_course_reviews(code)
        rev_items = rev_raw.get("items") if isinstance(rev_raw, dict) else (rev_raw if isinstance(rev_raw, list) else [])
        for item in rev_items:
            if not isinstance(item, dict):
                continue
            if item.get("status") == "resolved":
                review_resolved += 1
            else:
                review_open += 1
    except Exception:
        pass

    bp_pending = 0
    bp_queued = 0
    bp_passed = 0
    bp_has_scan = False
    try:
        bp_store = blueprint_reviewer.load_blueprint_review_store(code)
        last_scan = bp_store.get("last_scan")
        if isinstance(last_scan, dict):
            bp_has_scan = True
            counts = last_scan.get("counts") or {}
            bp_pending = int(counts.get("pending") or 0)
            bp_queued = int(counts.get("queued") or 0)
            bp_passed = len(last_scan.get("checks_passed") or [])
    except Exception:
        pass

    return {
        "review_open": review_open,
        "review_resolved": review_resolved,
        "blueprint_has_scan": 1 if bp_has_scan else 0,
        "blueprint_pending": bp_pending,
        "blueprint_queued": bp_queued,
        "blueprint_passed": bp_passed,
    }


def _build_response_unlocked(store: dict[str, Any]) -> dict[str, Any]:
    raw_jobs = store.get("jobs") or []
    enriched_jobs: list[dict[str, Any]] = []
    active_jobs = 0
    paused_jobs = 0
    closed_jobs = 0
    open_tasks = 0
    done_tasks = 0
    course_queue_open = 0

    for j in raw_jobs:
        if not isinstance(j, dict):
            continue
        status = j.get("status") if j.get("status") in VALID_STATUSES else "active"
        tasks = j.get("tasks") if isinstance(j.get("tasks"), list) else []
        j_done = sum(1 for t in tasks if isinstance(t, dict) and t.get("done"))
        j_open = len(tasks) - j_done

        if status == "active":
            active_jobs += 1
            open_tasks += j_open
        elif status == "paused":
            paused_jobs += 1
            open_tasks += j_open
        else:
            closed_jobs += 1
        done_tasks += j_done

        live = _compute_live_signals(str(j.get("course_code") or ""))
        if live and status != "closed":
            course_queue_open += live.get("review_open", 0)

        enriched = dict(j)
        enriched["status"] = status
        enriched["task_counts"] = {
            "total": len(tasks),
            "done": j_done,
            "open": j_open,
        }
        enriched["live_signals"] = live
        enriched_jobs.append(enriched)

    return {
        "ok": True,
        "version": int(store.get("version") or 2),
        "updated_at": store.get("updated_at") or _utc_now(),
        "tracker_file": str(TRACKER_PATH),
        "summary": {
            "total_jobs": len(enriched_jobs),
            "active_jobs": active_jobs,
            "paused_jobs": paused_jobs,
            "closed_jobs": closed_jobs,
            "open_tasks": open_tasks,
            "done_tasks": done_tasks,
            "course_queue_open": course_queue_open,
        },
        "jobs": enriched_jobs,
    }


def get_tracker() -> dict[str, Any]:
    with _LOCK:
        store = _load_store_unlocked()
        return _build_response_unlocked(store)


def create_job(payload: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None, str]:
    title = str(payload.get("title") or "").strip()[:140]
    if not title:
        return None, None, "Job title is required."
    category = str(payload.get("category") or "other").strip().lower()
    if category not in VALID_CATEGORIES:
        category = "other"
    status = str(payload.get("status") or "active").strip().lower()
    if status not in VALID_STATUSES:
        status = "active"
    course_code = str(payload.get("course_code") or "").strip()[:80]
    notes = str(payload.get("notes") or "").strip()[:800]
    conversation_id = str(payload.get("conversation_id") or "").strip()[:120]
    conversation_title = str(payload.get("conversation_title") or "").strip()[:140]
    now = _utc_now()
    links = _normalize_links(payload.get("links"))
    tasks = _normalize_tasks(payload.get("tasks"), now)

    job = {
        "id": _new_id("job"),
        "title": title,
        "category": category,
        "status": status,
        "course_code": course_code,
        "notes": notes,
        "conversation_id": conversation_id,
        "conversation_title": conversation_title,
        "links": links,
        "tasks": tasks,
        "history": [
            _make_history_entry(f"Created job: {title}", author="user", kind="created", timestamp=now),
        ],
        "created_at": now,
        "updated_at": now,
        "closed_at": now if status == "closed" else "",
    }
    with _LOCK:
        store = _load_store_unlocked()
        store["jobs"].insert(0, job)
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
    return job, resp, ""


def update_job(job_id: str, payload: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None, str]:
    with _LOCK:
        store = _load_store_unlocked()
        target = next((j for j in store["jobs"] if j.get("id") == job_id), None)
        if target is None:
            return None, None, "Job not found."

        now = _utc_now()
        author = str(payload.get("author") or "user").strip().lower()
        if author not in VALID_HISTORY_AUTHORS:
            author = "user"
        hist = target.setdefault("history", [])

        if "title" in payload:
            t = str(payload.get("title") or "").strip()[:140]
            if not t:
                return None, None, "Job title cannot be empty."
            target["title"] = t
        if "category" in payload:
            cat = str(payload.get("category") or "other").strip().lower()
            if cat in VALID_CATEGORIES:
                target["category"] = cat
        if "status" in payload:
            st = str(payload.get("status") or "").strip().lower()
            if st not in VALID_STATUSES:
                return None, None, f"Invalid status '{st}'."
            prev_st = target.get("status")
            target["status"] = st
            if st == "closed" and prev_st != "closed":
                target["closed_at"] = now
                hist.append(_make_history_entry("Closed job.", author=author, kind="status", timestamp=now))
            elif st != "closed":
                target["closed_at"] = ""
                if st != prev_st:
                    verb = "Paused job." if st == "paused" else ("Reopened job." if prev_st == "closed" else "Resumed job.")
                    hist.append(_make_history_entry(verb, author=author, kind="status", timestamp=now))
        if "course_code" in payload:
            target["course_code"] = str(payload.get("course_code") or "").strip()[:80]
        if "notes" in payload:
            target["notes"] = str(payload.get("notes") or "").strip()[:800]
        if "links" in payload:
            target["links"] = _normalize_links(payload.get("links"))
        if "conversation_id" in payload:
            cid = str(payload.get("conversation_id") or "").strip()[:120]
            prev_cid = str(target.get("conversation_id") or "")
            target["conversation_id"] = cid
            if cid and cid != prev_cid:
                hist.append(_make_history_entry("Linked Jetski conversation to this job.", author=author, kind="chat", timestamp=now))
        if "conversation_title" in payload:
            target["conversation_title"] = str(payload.get("conversation_title") or "").strip()[:140]
        if "history_note" in payload:
            note_txt = str(payload.get("history_note") or "").strip()[:600]
            if note_txt:
                hist.append(_make_history_entry(note_txt, author=author, kind="progress", timestamp=now))

        target["history"] = hist[-80:]
        target["updated_at"] = now
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return dict(target), resp, ""


def delete_job(job_id: str) -> tuple[bool, dict[str, Any] | None, str]:
    with _LOCK:
        store = _load_store_unlocked()
        before = len(store["jobs"])
        store["jobs"] = [j for j in store["jobs"] if j.get("id") != job_id]
        if len(store["jobs"]) == before:
            return False, None, "Job not found."
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return True, resp, ""


def add_task(job_id: str, payload: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None, str]:
    text = str(payload.get("text") or "").strip()[:300]
    if not text:
        return None, None, "Task description is required."
    with _LOCK:
        store = _load_store_unlocked()
        target = next((j for j in store["jobs"] if j.get("id") == job_id), None)
        if target is None:
            return None, None, "Job not found."
        now = _utc_now()
        author = str(payload.get("author") or "user").strip().lower()
        if author not in VALID_HISTORY_AUTHORS:
            author = "user"
        done = bool(payload.get("done", False))
        state = _normalize_task_state(payload.get("state"), done)
        if state == "done":
            done = True
        completed_summary = str(payload.get("completed_summary") or "").strip()[:1000]
        outstanding_summary = str(payload.get("outstanding_summary") or ("" if done else text)).strip()[:1000]
        raw_prio = payload.get("priority")
        priority = int(raw_prio) if isinstance(raw_prio, int) and raw_prio in (1, 2, 3) else (1 if target.get("category") in ("course", "path") else 2)
        task = {
            "id": _new_id("task"),
            "text": text,
            "done": done,
            "state": state,
            "priority": priority,
            "completed_summary": completed_summary,
            "outstanding_summary": outstanding_summary,
            "actions": _normalize_actions(payload.get("actions")),
            "conversation_id": str(payload.get("conversation_id") or "").strip()[:120],
            "history": [
                _make_history_entry(
                    f"Completed: {text}" if done else f"Added task: {text}",
                    author=author,
                    kind="completed" if done else "created",
                    timestamp=now,
                )
            ],
            "created_at": now,
            "updated_at": now,
            "completed_at": now if done else "",
        }
        target.setdefault("tasks", []).append(task)
        target["updated_at"] = now
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return task, resp, ""


def update_task(
    job_id: str, task_id: str, payload: dict[str, Any]
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, str]:
    with _LOCK:
        store = _load_store_unlocked()
        target = next((j for j in store["jobs"] if j.get("id") == job_id), None)
        if target is None:
            return None, None, "Job not found."
        task = next((t for t in (target.get("tasks") or []) if t.get("id") == task_id), None)
        if task is None:
            return None, None, "Task not found."
        now = _utc_now()
        author = str(payload.get("author") or "user").strip().lower()
        if author not in VALID_HISTORY_AUTHORS:
            author = "user"
        hist = task.setdefault("history", [])

        prev_done = bool(task.get("done", False))
        prev_state = str(task.get("state") or ("done" if prev_done else "not_started"))

        if "text" in payload:
            txt = str(payload.get("text") or "").strip()[:300]
            if not txt:
                return None, None, "Task text cannot be empty."
            task["text"] = txt

        if "state" in payload:
            req_st = str(payload.get("state") or "").strip().lower()
            if req_st not in VALID_TASK_STATES:
                return None, None, f"Invalid task state '{req_st}'."
            task["state"] = req_st
            task["done"] = req_st == "done"
            task["completed_at"] = now if task["done"] else ""
        elif "done" in payload:
            done = bool(payload.get("done"))
            task["done"] = done
            task["completed_at"] = now if done else ""
            if done:
                task["state"] = "done"
            elif prev_state == "done":
                task["state"] = "in_progress"

        if "completed_summary" in payload:
            task["completed_summary"] = str(payload.get("completed_summary") or "").strip()[:1000]
        if "outstanding_summary" in payload:
            task["outstanding_summary"] = str(payload.get("outstanding_summary") or "").strip()[:1000]
        if "priority" in payload:
            try:
                p_val = int(payload.get("priority"))
                if p_val in (1, 2, 3):
                    task["priority"] = p_val
            except (TypeError, ValueError):
                pass
        if "actions" in payload:
            task["actions"] = _normalize_actions(payload.get("actions"))
        if "conversation_id" in payload:
            cid = str(payload.get("conversation_id") or "").strip()[:120]
            prev_cid = str(task.get("conversation_id") or "")
            task["conversation_id"] = cid
            if cid and cid != prev_cid:
                hist.append(_make_history_entry("Linked Jetski conversation to this task.", author=author, kind="chat", timestamp=now))

        new_done = bool(task.get("done", False))
        new_state = str(task.get("state") or ("done" if new_done else "not_started"))

        custom_note = str(payload.get("history_note") or "").strip()[:600]
        if custom_note:
            note_kind = "completed" if (new_done and not prev_done) else ("reopened" if (not new_done and prev_done) else "progress")
            hist.append(_make_history_entry(custom_note, author=author, kind=note_kind, timestamp=now))
        elif new_done != prev_done:
            if new_done:
                hist.append(_make_history_entry("Marked task complete.", author=author, kind="completed", timestamp=now))
                if not str(task.get("completed_summary") or "").strip():
                    task["completed_summary"] = str(task.get("text") or "")
            else:
                hist.append(_make_history_entry("Reopened task.", author=author, kind="reopened", timestamp=now))
        elif new_state != prev_state:
            label = TASK_STATE_LABELS.get(new_state, new_state)
            hist.append(_make_history_entry(f"Changed status to {label}.", author=author, kind="status", timestamp=now))

        task["history"] = hist[-80:]
        task["updated_at"] = now
        target["updated_at"] = now
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return dict(task), resp, ""


def add_task_history(
    job_id: str, task_id: str, payload: dict[str, Any]
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, dict[str, Any] | None, str]:
    summary = str(payload.get("summary") or "").strip()[:600]
    if not summary:
        return None, None, None, "Progress note cannot be empty."
    author = str(payload.get("author") or "user").strip().lower()
    if author not in VALID_HISTORY_AUTHORS:
        author = "user"
    kind = str(payload.get("kind") or "progress").strip().lower()
    if kind not in VALID_HISTORY_KINDS:
        kind = "progress"

    with _LOCK:
        store = _load_store_unlocked()
        target = next((j for j in store["jobs"] if j.get("id") == job_id), None)
        if target is None:
            return None, None, None, "Job not found."
        task = next((t for t in (target.get("tasks") or []) if t.get("id") == task_id), None)
        if task is None:
            return None, None, None, "Task not found."

        now = _utc_now()
        entry = _make_history_entry(summary, author=author, kind=kind, timestamp=now)
        hist = task.setdefault("history", [])
        hist.append(entry)
        task["history"] = hist[-80:]

        if "state" in payload and str(payload.get("state") or "").strip().lower() in VALID_TASK_STATES:
            st = str(payload["state"]).strip().lower()
            task["state"] = st
            task["done"] = st == "done"
            task["completed_at"] = now if task["done"] else ""
        if "completed_summary" in payload:
            task["completed_summary"] = str(payload.get("completed_summary") or "").strip()[:1000]
        if "outstanding_summary" in payload:
            task["outstanding_summary"] = str(payload.get("outstanding_summary") or "").strip()[:1000]
        if "priority" in payload:
            try:
                p_val = int(payload.get("priority"))
                if p_val in (1, 2, 3):
                    task["priority"] = p_val
            except (TypeError, ValueError):
                pass
        if "actions" in payload:
            task["actions"] = _normalize_actions(payload.get("actions"))
        if "conversation_id" in payload:
            cid = str(payload.get("conversation_id") or "").strip()[:120]
            if cid:
                task["conversation_id"] = cid
                if not target.get("conversation_id"):
                    target["conversation_id"] = cid

        task["updated_at"] = now
        target["updated_at"] = now
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return entry, dict(task), resp, ""


def delete_task(job_id: str, task_id: str) -> tuple[bool, dict[str, Any] | None, str]:
    with _LOCK:
        store = _load_store_unlocked()
        target = next((j for j in store["jobs"] if j.get("id") == job_id), None)
        if target is None:
            return False, None, "Job not found."
        tasks = target.get("tasks") or []
        before = len(tasks)
        target["tasks"] = [t for t in tasks if t.get("id") != task_id]
        if len(target["tasks"]) == before:
            return False, None, "Task not found."
        target["updated_at"] = _utc_now()
        _save_store_unlocked(store)
        resp = _build_response_unlocked(store)
        return True, resp, ""
