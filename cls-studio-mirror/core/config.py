"""Configuration and workspace safety guards for CLS Studio."""

from __future__ import annotations

import os
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("CLS_STUDIO_DATA_DIR", str(APP_DIR / "data"))).resolve()
SANDBOX_DIR = Path(os.environ.get("CLS_STUDIO_SANDBOX_DIR", str(APP_DIR / "sandbox"))).resolve()
DB_PATH = DATA_DIR / "cls_studio.db"
WEB_DIR = APP_DIR / "web"

DEFAULT_REPO_DIR = Path(
    os.environ.get(
        "CLS_STUDIO_REPO_DIR",
        "/usr/local/google/home/jafitzgerald/Partner enablement github",
    )
).resolve()

# Hard safety boundary: Desk 1 is strictly read-only and must never be mutated.
PROTECTED_DESK_PATH = DEFAULT_REPO_DIR

WORKTREES_HOME = Path(
    os.environ.get("CLS_STUDIO_WORKTREES_DIR", str(Path.home() / "worktrees"))
).resolve()

SKILLS_DIR = Path.home() / ".gemini" / "config" / "skills"
SHELL_CSS_PATH = SKILLS_DIR / "lesson-html-writer" / "references" / "lesson-shell.css"
SHELL_JS_PATH = SKILLS_DIR / "lesson-html-writer" / "references" / "lesson-shell.js"
REFERENCE_ASSETS_DIR = SKILLS_DIR / "lesson-html-writer" / "references" / "reference-assets"
BUNDLE_SCRIPT_PATH = SKILLS_DIR / "course-bundler" / "scripts" / "bundle_course.py"
VERIFY_HTML_SCRIPT_PATH = SKILLS_DIR / "lesson-html-writer" / "scripts" / "verify_html_output.py"

HUB_PEER_REVIEWS_DIR = Path.home() / "course-review-app" / "reviews" / "peer_reviews"

HOST = os.environ.get("CLS_STUDIO_HOST", "127.0.0.1")
PORT = int(os.environ.get("CLS_STUDIO_PORT", "8790"))

PROTECTED_BRANCHES = {"main", "master", "HEAD"}


def is_protected_path(target: Path) -> bool:
    """Return True if target lies inside the read-only Desk 1 repository."""
    try:
        resolved = target.resolve()
    except OSError:
        resolved = target
    try:
        resolved.relative_to(PROTECTED_DESK_PATH)
        return True
    except ValueError:
        return False


def assert_writable_path(target: Path) -> Path:
    """Resolve target and reject any write inside Desk 1."""
    resolved = target.resolve()
    if is_protected_path(resolved):
        raise PermissionError(
            "Desk 1 (Partner enablement github) is strictly read-only. "
            "Switch to an isolated worktree Desk or download a branch first."
        )
    return resolved


def ensure_data_dir() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return DATA_DIR
