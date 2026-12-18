"""SQLite persistence layer for CLS Studio."""

from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from core import config

_DB_LOCK = threading.RLock()


def utc_now() -> str:
    return dt.datetime.now(tz=dt.timezone.utc).isoformat()


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _connect(db_path: Path | None = None) -> sqlite3.Connection:
    path = db_path or config.DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def get_conn(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    with _DB_LOCK:
        conn = _connect(db_path)
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def init_db(db_path: Path | None = None) -> None:
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS team_members (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                ldap TEXT NOT NULL UNIQUE,
                role TEXT NOT NULL DEFAULT 'Instructional Designer',
                email TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS assignments (
                id TEXT PRIMARY KEY,
                workflow_id TEXT NOT NULL DEFAULT 'partner_enablement',
                course_code TEXT NOT NULL,
                course_title TEXT NOT NULL,
                desk_id TEXT NOT NULL DEFAULT '',
                branch_name TEXT NOT NULL DEFAULT '',
                assignee_id TEXT NOT NULL DEFAULT '',
                reviewer_id TEXT NOT NULL DEFAULT '',
                stage TEXT NOT NULL DEFAULT 'authoring',
                status TEXT NOT NULL DEFAULT 'in_progress',
                priority TEXT NOT NULL DEFAULT 'P1',
                due_date TEXT NOT NULL DEFAULT '',
                drive_folder_url TEXT NOT NULL DEFAULT '',
                course_map_url TEXT NOT NULL DEFAULT '',
                planning_doc_url TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS peer_findings (
                id TEXT PRIMARY KEY,
                course_code TEXT NOT NULL,
                desk_id TEXT NOT NULL DEFAULT '',
                page_filename TEXT NOT NULL,
                lens TEXT NOT NULL DEFAULT 'writing',
                priority TEXT NOT NULL DEFAULT 'P1',
                category TEXT NOT NULL DEFAULT 'Writing',
                location TEXT NOT NULL DEFAULT '',
                anchor_text TEXT NOT NULL DEFAULT '',
                anchor_selector TEXT NOT NULL DEFAULT '',
                issue TEXT NOT NULL,
                recommendation TEXT NOT NULL DEFAULT '',
                source_url TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Open',
                reviewer TEXT NOT NULL DEFAULT '',
                resolution_note TEXT NOT NULL DEFAULT '',
                autofix_code TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS undo_snapshots (
                id TEXT PRIMARY KEY,
                desk_id TEXT NOT NULL,
                course_code TEXT NOT NULL,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                content TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                related_ids_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS activity_log (
                id TEXT PRIMARY KEY,
                workflow_id TEXT NOT NULL DEFAULT 'partner_enablement',
                course_code TEXT NOT NULL DEFAULT '',
                actor TEXT NOT NULL DEFAULT 'jafitzgerald',
                action TEXT NOT NULL,
                detail TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_findings_course_page
                ON peer_findings (course_code, page_filename, status);
            CREATE INDEX IF NOT EXISTS idx_undo_course_file
                ON undo_snapshots (desk_id, course_code, filename, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_assignments_workflow
                ON assignments (workflow_id, status);
            """
        )

        # Seed current user as default ID team member if table is empty.
        cur = conn.execute("SELECT COUNT(*) AS cnt FROM team_members")
        if cur.fetchone()["cnt"] == 0:
            now = utc_now()
            seed_members = [
                ("tm-jafitzgerald", "J. Fitzgerald", "jafitzgerald", "Instructional Designer", "jafitzgerald@google.com", now),
                ("tm-unassigned", "Unassigned", "unassigned", "Queue", "", now),
            ]
            conn.executemany(
                "INSERT OR IGNORE INTO team_members (id, name, ldap, role, email, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                seed_members,
            )


def get_setting(key: str, default: str = "", db_path: Path | None = None) -> str:
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default


def set_setting(key: str, value: str, db_path: Path | None = None) -> None:
    with get_conn(db_path) as conn:
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )


def log_activity(
    action: str,
    detail: str = "",
    *,
    course_code: str = "",
    workflow_id: str = "partner_enablement",
    actor: str = "jafitzgerald",
    db_path: Path | None = None,
) -> dict[str, Any]:
    item = {
        "id": new_id("act"),
        "workflow_id": workflow_id,
        "course_code": course_code,
        "actor": actor,
        "action": action,
        "detail": detail,
        "created_at": utc_now(),
    }
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO activity_log (id, workflow_id, course_code, actor, action, detail, created_at)
            VALUES (:id, :workflow_id, :course_code, :actor, :action, :detail, :created_at)
            """,
            item,
        )
    return item


def list_activity(limit: int = 25, course_code: str = "", db_path: Path | None = None) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        if course_code:
            rows = conn.execute(
                "SELECT * FROM activity_log WHERE course_code = ? ORDER BY created_at DESC LIMIT ?",
                (course_code, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM activity_log ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]


def list_team_members(db_path: Path | None = None) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        rows = conn.execute("SELECT * FROM team_members ORDER BY CASE WHEN ldap='unassigned' THEN 1 ELSE 0 END, name ASC").fetchall()
        return [dict(r) for r in rows]


def add_team_member(name: str, ldap: str, role: str = "Instructional Designer", email: str = "", db_path: Path | None = None) -> dict[str, Any]:
    clean_ldap = ldap.strip().lower().replace(" ", "")
    if not name.strip() or not clean_ldap:
        raise ValueError("Name and LDAP are required.")
    item = {
        "id": f"tm-{clean_ldap}",
        "name": name.strip(),
        "ldap": clean_ldap,
        "role": role.strip() or "Instructional Designer",
        "email": email.strip() or f"{clean_ldap}@google.com",
        "created_at": utc_now(),
    }
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO team_members (id, name, ldap, role, email, created_at)
            VALUES (:id, :name, :ldap, :role, :email, :created_at)
            ON CONFLICT(ldap) DO UPDATE SET name=excluded.name, role=excluded.role, email=excluded.email
            """,
            item,
        )
        row = conn.execute("SELECT * FROM team_members WHERE ldap = ?", (clean_ldap,)).fetchone()
        return dict(row)


def list_assignments(workflow_id: str = "partner_enablement", db_path: Path | None = None) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM assignments WHERE workflow_id = ? ORDER BY updated_at DESC",
            (workflow_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def upsert_assignment(payload: dict[str, Any], db_path: Path | None = None) -> dict[str, Any]:
    course_code = str(payload.get("course_code") or "").strip()
    course_title = str(payload.get("course_title") or "").strip()
    if not course_code:
        raise ValueError("course_code is required.")
    now = utc_now()
    aid = str(payload.get("id") or "").strip()
    with get_conn(db_path) as conn:
        existing = None
        if aid:
            existing = conn.execute("SELECT * FROM assignments WHERE id = ?", (aid,)).fetchone()
        if not existing:
            aid = aid or new_id("asgn")
            item = {
                "id": aid,
                "workflow_id": str(payload.get("workflow_id") or "partner_enablement"),
                "course_code": course_code,
                "course_title": course_title or course_code,
                "desk_id": str(payload.get("desk_id") or ""),
                "branch_name": str(payload.get("branch_name") or ""),
                "assignee_id": str(payload.get("assignee_id") or "tm-jafitzgerald"),
                "reviewer_id": str(payload.get("reviewer_id") or ""),
                "stage": str(payload.get("stage") or "authoring"),
                "status": str(payload.get("status") or "assigned"),
                "priority": str(payload.get("priority") or "P1"),
                "due_date": str(payload.get("due_date") or ""),
                "drive_folder_url": str(payload.get("drive_folder_url") or ""),
                "course_map_url": str(payload.get("course_map_url") or ""),
                "planning_doc_url": str(payload.get("planning_doc_url") or ""),
                "notes": str(payload.get("notes") or ""),
                "created_at": now,
                "updated_at": now,
            }
            conn.execute(
                """
                INSERT INTO assignments (
                    id, workflow_id, course_code, course_title, desk_id, branch_name,
                    assignee_id, reviewer_id, stage, status, priority, due_date,
                    drive_folder_url, course_map_url, planning_doc_url, notes, created_at, updated_at
                ) VALUES (
                    :id, :workflow_id, :course_code, :course_title, :desk_id, :branch_name,
                    :assignee_id, :reviewer_id, :stage, :status, :priority, :due_date,
                    :drive_folder_url, :course_map_url, :planning_doc_url, :notes, :created_at, :updated_at
                )
                """,
                item,
            )
            return item

        merged = dict(existing)
        updatable = (
            "course_code", "course_title", "desk_id", "branch_name",
            "assignee_id", "reviewer_id", "stage", "status", "priority",
            "due_date", "drive_folder_url", "course_map_url", "planning_doc_url", "notes",
        )
        for field in updatable:
            if field in payload and payload[field] is not None:
                merged[field] = str(payload[field])
        merged["updated_at"] = now
        conn.execute(
            """
            UPDATE assignments SET
                course_code=:course_code, course_title=:course_title, desk_id=:desk_id,
                branch_name=:branch_name, assignee_id=:assignee_id, reviewer_id=:reviewer_id,
                stage=:stage, status=:status, priority=:priority, due_date=:due_date,
                drive_folder_url=:drive_folder_url, course_map_url=:course_map_url,
                planning_doc_url=:planning_doc_url, notes=:notes, updated_at=:updated_at
            WHERE id=:id
            """,
            merged,
        )
        return merged


def delete_assignment(assignment_id: str, db_path: Path | None = None) -> bool:
    with get_conn(db_path) as conn:
        cur = conn.execute("DELETE FROM assignments WHERE id = ?", (assignment_id,))
        return cur.rowcount > 0


def save_undo_snapshot(
    desk_id: str,
    course_code: str,
    filename: str,
    file_path: Path,
    content: str,
    summary: str = "",
    related_ids: list[str] | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    snap = {
        "id": new_id("snap"),
        "desk_id": desk_id,
        "course_code": course_code,
        "filename": filename,
        "file_path": str(file_path),
        "content": content,
        "summary": summary or f"Snapshot before editing {filename}",
        "related_ids_json": json.dumps(related_ids or []),
        "created_at": utc_now(),
    }
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO undo_snapshots (
                id, desk_id, course_code, filename, file_path, content, summary, related_ids_json, created_at
            ) VALUES (
                :id, :desk_id, :course_code, :filename, :file_path, :content, :summary, :related_ids_json, :created_at
            )
            """,
            snap,
        )
        # Keep most recent 25 snapshots per file so DB stays lean.
        conn.execute(
            """
            DELETE FROM undo_snapshots WHERE id IN (
                SELECT id FROM undo_snapshots
                WHERE desk_id = ? AND course_code = ? AND filename = ?
                ORDER BY created_at DESC LIMIT -1 OFFSET 25
            )
            """,
            (desk_id, course_code, filename),
        )
    return {k: v for k, v in snap.items() if k != "content"}


def list_undo_snapshots(
    desk_id: str,
    course_code: str,
    filename: str = "",
    limit: int = 15,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        if filename:
            rows = conn.execute(
                """
                SELECT id, desk_id, course_code, filename, file_path, summary, related_ids_json, created_at
                FROM undo_snapshots
                WHERE desk_id = ? AND course_code = ? AND filename = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (desk_id, course_code, filename, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, desk_id, course_code, filename, file_path, summary, related_ids_json, created_at
                FROM undo_snapshots
                WHERE desk_id = ? AND course_code = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (desk_id, course_code, limit),
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            try:
                d["related_ids"] = json.loads(d.pop("related_ids_json", "[]"))
            except json.JSONDecodeError:
                d["related_ids"] = []
            out.append(d)
        return out


def get_undo_snapshot(snapshot_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT * FROM undo_snapshots WHERE id = ?", (snapshot_id,)).fetchone()
        if not row:
            return None
        d = dict(row)
        try:
            d["related_ids"] = json.loads(d.pop("related_ids_json", "[]"))
        except json.JSONDecodeError:
            d["related_ids"] = []
        return d
