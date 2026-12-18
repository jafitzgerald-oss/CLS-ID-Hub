#!/usr/bin/env python3
"""CLS Studio HTTP & REST API server (port 8790 by default).

Multi-workflow Instructional Design Studio:
- Partner Enablement (HTML5): Articulate Rise-style course builder, Git branch/worktree
  downloader, live CLS style linter, 3-lens Peer Review Studio, and Stage 4 bundler.
- Google Skills Studio (GSS) & General ID Work: modular workflow slots ready for Phase 2.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import sys
import traceback
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

# Ensure repo root is on sys.path when invoked from any working directory.
APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from core import (
    cls_linter,
    config,
    course_manager,
    db,
    git_desks,
    peer_review_service,
    publish_service,
    rise_html_engine,
    sandbox,
    workflows,
)

# Non-invasive preview & inline WYSIWYG bridge injected ONLY in HTTP preview responses (never saved to disk).
PREVIEW_BRIDGE_SCRIPT = """
<style id="cls-studio-preview-style">
  .cls-studio-editable { transition: outline-color 0.14s ease; border-radius: 4px; }
  body.cls-studio-wysiwyg-on .cls-studio-editable:hover { outline: 1px dashed #1a43b8; outline-offset: 2px; cursor: text; }
  body.cls-studio-wysiwyg-on .cls-studio-editable:focus { outline: 2px solid #1a43b8 !important; outline-offset: 3px; background: rgba(232, 240, 254, 0.28); }
</style>
<script id="cls-studio-preview-bridge">
(function() {
  var wysiwygOn = false;
  var EDITABLE_SELECTOR = 'h1,h2,h3,h4,p,li,td,th,.objective-text,.principle-name,.principle-desc,.admonition-title,.faq-q,.topic-breakdown-lead,.scenario-lead,.comparison-cell,.comparison-row-label';

  function clearMarks() {
    document.querySelectorAll('.cls-studio-anchor-hit').forEach(function(el) {
      el.classList.remove('cls-studio-anchor-hit');
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.backgroundColor = '';
    });
  }

  function highlightElement(el) {
    if (!el) return false;
    var details = el.closest('details');
    if (details) details.open = true;
    el.classList.add('cls-studio-anchor-hit');
    el.style.outline = '2px solid #1a43b8';
    el.style.outlineOffset = '4px';
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return true;
  }

  function isEligibleEditable(el) {
    if (!el || el.closest('pre,svg,script,style,button,.progressive-steps-controls,.lesson-tabs-list,.kc-options,.scenario-toggle-row')) return false;
    if (el.querySelector('h1,h2,h3,h4,p,ul,ol,table,details,section,div.admonition,div.faq-card')) return false;
    return true;
  }

  function setWysiwyg(enabled) {
    wysiwygOn = Boolean(enabled);
    document.body.classList.toggle('cls-studio-wysiwyg-on', wysiwygOn);
    var main = document.querySelector('main');
    if (!main) return;
    if (wysiwygOn) {
      main.querySelectorAll(EDITABLE_SELECTOR).forEach(function(el) {
        if (!isEligibleEditable(el)) return;
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('spellcheck', 'true');
        el.setAttribute('data-cls-editable', '1');
        el.classList.add('cls-studio-editable');
      });
    } else {
      main.querySelectorAll('[data-cls-editable]').forEach(function(el) {
        el.removeAttribute('contenteditable');
        el.removeAttribute('spellcheck');
        el.removeAttribute('data-cls-editable');
        el.classList.remove('cls-studio-editable');
      });
    }
    window.parent.postMessage({ type: 'cls-studio-wysiwyg-state', enabled: wysiwygOn }, '*');
  }

  document.addEventListener('input', function(ev) {
    if (!wysiwygOn) return;
    if (ev.target && ev.target.closest && ev.target.closest('main')) {
      window.parent.postMessage({ type: 'cls-studio-wysiwyg-dirty' }, '*');
    }
  });

  document.addEventListener('paste', function(ev) {
    if (!wysiwygOn) return;
    if (!ev.target || !ev.target.closest || !ev.target.closest('[data-cls-editable]')) return;
    ev.preventDefault();
    var text = (ev.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
  });

  // Prevent clicking editable <summary> FAQ text from accidentally collapsing while typing
  document.addEventListener('click', function(ev) {
    if (!wysiwygOn) return;
    var summary = ev.target && ev.target.closest && ev.target.closest('summary');
    if (summary && ev.target.closest('[data-cls-editable]')) {
      ev.preventDefault();
      var det = summary.closest('details');
      if (det) det.open = true;
    }
  }, true);

  function wrapSelectionWithCode() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    var range = sel.getRangeAt(0);
    var parentCode = range.commonAncestorContainer.nodeType === 1
      ? range.commonAncestorContainer.closest('code')
      : range.commonAncestorContainer.parentElement && range.commonAncestorContainer.parentElement.closest('code');
    if (parentCode) {
      var txt = document.createTextNode(parentCode.textContent || '');
      parentCode.parentNode.replaceChild(txt, parentCode);
      window.parent.postMessage({ type: 'cls-studio-wysiwyg-dirty' }, '*');
      return;
    }
    var selectedText = sel.toString();
    if (!selectedText) return;
    var codeEl = document.createElement('code');
    codeEl.textContent = selectedText;
    range.deleteContents();
    range.insertNode(codeEl);
    window.parent.postMessage({ type: 'cls-studio-wysiwyg-dirty' }, '*');
  }

  function exportCleanMainHtml() {
    var main = document.querySelector('main');
    if (!main) return '';
    var clone = main.cloneNode(true);
    clone.querySelectorAll('[data-cls-editable],[contenteditable],.cls-studio-editable,.cls-studio-anchor-hit').forEach(function(el) {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
      el.removeAttribute('data-cls-editable');
      el.classList.remove('cls-studio-editable', 'cls-studio-anchor-hit');
      if (el.getAttribute('class') === '') el.removeAttribute('class');
      if (el.style && el.style.outline && el.style.outline.indexOf('1a43b8') !== -1) {
        el.style.outline = '';
        el.style.outlineOffset = '';
      }
      if (el.getAttribute('style') === '') el.removeAttribute('style');
    });
    return clone.innerHTML;
  }

  window.addEventListener('message', function(ev) {
    var msg = ev.data || {};
    if (msg.type === 'cls-studio-set-wysiwyg') {
      setWysiwyg(msg.enabled);
      return;
    }
    if (msg.type === 'cls-studio-exec-cmd' && wysiwygOn) {
      var cmd = msg.cmd;
      if (cmd === 'code') {
        wrapSelectionWithCode();
      } else if (cmd === 'link' && msg.value) {
        document.execCommand('createLink', false, msg.value);
        window.parent.postMessage({ type: 'cls-studio-wysiwyg-dirty' }, '*');
      } else if (cmd === 'bold' || cmd === 'italic' || cmd === 'insertUnorderedList' || cmd === 'insertOrderedList' || cmd === 'removeFormat' || cmd === 'undo' || cmd === 'redo') {
        document.execCommand(cmd, false, null);
        window.parent.postMessage({ type: 'cls-studio-wysiwyg-dirty' }, '*');
      }
      return;
    }
    if (msg.type === 'cls-studio-request-main-html') {
      window.parent.postMessage({ type: 'cls-studio-main-html', requestId: msg.requestId || '', html: exportCleanMainHtml() }, '*');
      return;
    }
    if (msg.type === 'cls-studio-focus-section' && msg.sectionId) {
      clearMarks();
      var sec = document.getElementById(msg.sectionId);
      highlightElement(sec);
    }
    if (msg.type === 'cls-studio-highlight-anchor') {
      clearMarks();
      if (msg.selector) {
        try {
          var bySel = document.querySelector(msg.selector);
          if (highlightElement(bySel)) return;
        } catch (e) {}
      }
      var needle = (msg.text || '').trim().toLowerCase();
      if (!needle) return;
      var probe = needle.slice(0, 64);
      var main = document.querySelector('main') || document.body;
      var candidates = main.querySelectorAll('h1,h2,h3,h4,p,li,td,th,summary,button,div.admonition,div.faq-card,section');
      for (var i = 0; i < candidates.length; i++) {
        var txt = (candidates[i].innerText || '').toLowerCase();
        if (txt.indexOf(probe) !== -1) {
          highlightElement(candidates[i]);
          return;
        }
      }
    }
  });
})();
</script>
"""


def _read_json_body(handler: BaseHTTPRequestHandler) -> dict[str, Any]:
    length = int(handler.headers.get("Content-Length", "0") or "0")
    if length <= 0:
        return {}
    raw = handler.rfile.read(length)
    if not raw:
        return {}
    data = json.loads(raw.decode("utf-8"))
    return data if isinstance(data, dict) else {}


class CLSStudioHandler(BaseHTTPRequestHandler):
    server_version = "CLSStudio/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        if os.environ.get("CLS_STUDIO_QUIET") == "1":
            return
        sys.stderr.write(f"[CLS Studio] {self.address_string()} - {fmt % args}\n")

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_text(self, status: int, text: str, content_type: str = "text/plain; charset=utf-8", filename: str = "") -> None:
        body = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path, *, inject_preview_bridge: bool = False) -> None:
        if not path.is_file():
            self._send_json(404, {"error": f"File not found: {path.name}"})
            return
        ctype, _ = mimetypes.guess_type(str(path))
        if path.suffix.lower() == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif path.suffix.lower() == ".css":
            ctype = "text/css; charset=utf-8"
        elif path.suffix.lower() == ".html":
            ctype = "text/html; charset=utf-8"
        elif path.suffix.lower() == ".webp":
            ctype = "image/webp"
        elif path.suffix.lower() == ".svg":
            ctype = "image/svg+xml"
        elif not ctype:
            ctype = "application/octet-stream"

        raw = path.read_bytes()
        if inject_preview_bridge and path.suffix.lower() == ".html":
            text = raw.decode("utf-8", errors="replace")
            if "</body>" in text:
                text = text.replace("</body>", PREVIEW_BRIDGE_SCRIPT + "\n</body>", 1)
            else:
                text = text + PREVIEW_BRIDGE_SCRIPT
            raw = text.encode("utf-8")

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _handle_exception(self, exc: Exception) -> None:
        if isinstance(exc, PermissionError):
            self._send_json(403, {"error": str(exc)})
        elif isinstance(exc, FileNotFoundError) or isinstance(exc, KeyError):
            self._send_json(404, {"error": str(exc)})
        elif isinstance(exc, FileExistsError):
            self._send_json(409, {"error": str(exc)})
        elif isinstance(exc, (ValueError, json.JSONDecodeError)):
            self._send_json(400, {"error": str(exc)})
        else:
            traceback.print_exc()
            self._send_json(500, {"error": f"Internal error: {exc}"})

    def do_GET(self) -> None:
        try:
            parsed = urllib.parse.urlsplit(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)
            q = lambda key, default="": (qs.get(key) or [default])[0]

            # 1. Static SPA shell & assets
            if path in {"/", "/index.html"}:
                self._send_file(config.WEB_DIR / "index.html")
                return
            if path.startswith("/static/"):
                rel = path[len("/static/") :]
                target = (config.WEB_DIR / rel).resolve()
                if not str(target).startswith(str(config.WEB_DIR.resolve())):
                    self._send_json(403, {"error": "Invalid static path."})
                    return
                self._send_file(target)
                return

            # 2. Live course HTML5 & asset preview server: /preview/<desk_id>/<course_code>/<rel_path>
            m_prev = re.match(r"^/preview/([^/]+)/([^/]+)/(.+)$", path)
            if m_prev:
                desk_id = urllib.parse.unquote(m_prev.group(1))
                course_code = urllib.parse.unquote(m_prev.group(2))
                rel_asset = urllib.parse.unquote(m_prev.group(3))
                _, cdir = course_manager.get_course_dir(desk_id, course_code)
                target = (cdir / rel_asset).resolve()
                if not str(target).startswith(str(cdir.resolve())):
                    self._send_json(403, {"error": "Invalid preview path."})
                    return
                self._send_file(target, inject_preview_bridge=(target.suffix.lower() == ".html"))
                return

            # 3. API routes
            if path == "/api/health":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "app": "CLS Studio",
                        "port": config.PORT,
                        "protected_desk_path": str(config.PROTECTED_DESK_PATH),
                    },
                )
                return

            if path == "/api/workflows":
                self._send_json(200, {"workflows": workflows.list_workflows()})
                return

            if path == "/api/team":
                self._send_json(200, {"members": db.list_team_members()})
                return

            if path == "/api/assignments":
                wf = q("workflow_id", "partner_enablement")
                self._send_json(
                    200,
                    {
                        "assignments": db.list_assignments(wf),
                        "members": db.list_team_members(),
                        "activity": db.list_activity(limit=15),
                    },
                )
                return

            if path == "/api/desks":
                desks = git_desks.list_desks()
                active = git_desks.resolve_desk()["id"] if desks else ""
                self._send_json(200, {"desks": desks, "active_desk_id": active})
                return

            if path == "/api/branches":
                fetch = q("fetch", "0") in {"1", "true", "yes"}
                self._send_json(200, git_desks.list_branches(fetch=fetch))
                return

            if path == "/api/courses":
                desk_id = q("desk_id", "") or None
                self._send_json(200, course_manager.list_courses(desk_id))
                return

            if path == "/api/components":
                self._send_json(200, {"components": rise_html_engine.COMPONENT_LIBRARY})
                return

            m_cd = re.match(r"^/api/courses/([^/]+)/detail$", path)
            if m_cd:
                code = urllib.parse.unquote(m_cd.group(1))
                desk_id = q("desk_id", "")
                self._send_json(200, course_manager.get_course_detail(desk_id, code))
                return

            m_note = re.match(r"^/api/courses/([^/]+)/notes/([^/]+)$", path)
            if m_note:
                code = urllib.parse.unquote(m_note.group(1))
                fname = urllib.parse.unquote(m_note.group(2))
                desk_id = q("desk_id", "")
                self._send_json(200, course_manager.read_markdown_note(desk_id, code, fname))
                return

            m_blocks = re.match(r"^/api/courses/([^/]+)/page/blocks$", path)
            if m_blocks:
                code = urllib.parse.unquote(m_blocks.group(1))
                desk_id = q("desk_id", "")
                fname = q("filename", "")
                desk, cdir = course_manager.get_course_dir(desk_id, code)
                fpath = (cdir / fname).resolve()
                if not fpath.is_file():
                    raise FileNotFoundError(f"Page not found: {fname}")
                raw_html = fpath.read_text(encoding="utf-8")
                parsed_doc = rise_html_engine.parse_lesson_document(raw_html, fname)
                lint = cls_linter.lint_html_content(raw_html, course_dir=cdir, filename=fname)
                snaps = db.list_undo_snapshots(desk["id"], code, fname)
                self._send_json(
                    200,
                    {
                        "desk": desk,
                        "course_code": code,
                        "document": parsed_doc,
                        "lint": lint,
                        "snapshots": snaps,
                    },
                )
                return

            m_lint = re.match(r"^/api/courses/([^/]+)/page/lint$", path)
            if m_lint:
                code = urllib.parse.unquote(m_lint.group(1))
                desk_id = q("desk_id", "")
                fname = q("filename", "")
                _, cdir = course_manager.get_course_dir(desk_id, code)
                fpath = (cdir / fname).resolve()
                if not fpath.is_file():
                    raise FileNotFoundError(f"Page not found: {fname}")
                self._send_json(
                    200,
                    cls_linter.lint_html_content(fpath.read_text(encoding="utf-8"), course_dir=cdir, filename=fname),
                )
                return

            m_snaps = re.match(r"^/api/courses/([^/]+)/snapshots$", path)
            if m_snaps:
                code = urllib.parse.unquote(m_snaps.group(1))
                desk_id = q("desk_id", "")
                fname = q("filename", "")
                desk = git_desks.resolve_desk(desk_id)
                self._send_json(200, {"snapshots": db.list_undo_snapshots(desk["id"], code, fname)})
                return

            if path == "/api/peer-review/findings":
                code = q("course_code", "")
                if not code:
                    raise ValueError("course_code query parameter is required.")
                self._send_json(
                    200,
                    peer_review_service.list_findings(
                        code,
                        page_filename=q("page_filename", ""),
                        status=q("status", ""),
                        lens=q("lens", ""),
                        priority=q("priority", ""),
                    ),
                )
                return

            if path == "/api/peer-review/export":
                code = q("course_code", "")
                fmt = q("format", "markdown")
                if not code:
                    raise ValueError("course_code is required.")
                if fmt == "csv":
                    self._send_text(
                        200,
                        peer_review_service.export_csv(code),
                        "text/csv; charset=utf-8",
                        filename=f"{code}_peer_review.csv",
                    )
                else:
                    self._send_text(
                        200,
                        peer_review_service.export_four_table_markdown(code),
                        "text/markdown; charset=utf-8",
                        filename=f"{code}_peer_review.md",
                    )
                return

            if path == "/api/publish/readiness":
                self._send_json(
                    200,
                    publish_service.check_readiness(q("desk_id", ""), q("course_code", "")),
                )
                return

            if path == "/api/publish/course-map":
                self._send_json(
                    200,
                    publish_service.generate_course_map(q("desk_id", ""), q("course_code", "")),
                )
                return

            if path == "/api/git/diff":
                self._send_json(
                    200,
                    git_desks.get_course_git_diff(q("desk_id", ""), q("course_code", ""), q("filename", "")),
                )
                return

            self._send_json(404, {"error": f"Unknown route: {path}"})
        except Exception as exc:
            self._handle_exception(exc)

    def do_POST(self) -> None:
        try:
            parsed = urllib.parse.urlsplit(self.path)
            path = parsed.path
            body = _read_json_body(self)

            if path == "/api/team":
                member = db.add_team_member(
                    str(body.get("name") or ""),
                    str(body.get("ldap") or ""),
                    str(body.get("role") or "Instructional Designer"),
                    str(body.get("email") or ""),
                )
                self._send_json(201, {"member": member})
                return

            if path == "/api/assignments":
                asgn = db.upsert_assignment(body)
                db.log_activity("assignment_saved", f"Saved assignment for {asgn['course_code']}.", course_code=asgn["course_code"])
                self._send_json(200, {"assignment": asgn})
                return

            if path == "/api/desks/select":
                desk = git_desks.resolve_desk(str(body.get("desk_id") or ""))
                db.set_setting("active_desk_id", desk["id"])
                self._send_json(200, {"active_desk": desk})
                return

            if path == "/api/desks/create":
                desk = git_desks.create_desk_from_branch(
                    str(body.get("branch_ref") or ""),
                    new_branch_name=str(body.get("new_branch_name") or ""),
                    folder_name=str(body.get("folder_name") or ""),
                )
                self._send_json(201, {"desk": desk})
                return

            if path == "/api/desks/remove":
                res = git_desks.remove_desk(str(body.get("desk_id") or ""), force=bool(body.get("force", False)))
                self._send_json(200, res)
                return

            if path == "/api/sandbox/reset":
                res = sandbox.reset_sandbox(activate=bool(body.get("activate", True)))
                self._send_json(200, res)
                return

            if path == "/api/courses/create":
                desk_id = str(body.get("desk_id") or "")
                res = course_manager.create_new_course(desk_id, body)
                self._send_json(201, res)
                return

            m_add_l = re.match(r"^/api/courses/([^/]+)/lessons/add$", path)
            if m_add_l:
                code = urllib.parse.unquote(m_add_l.group(1))
                res = course_manager.add_lesson_to_course(
                    str(body.get("desk_id") or ""),
                    code,
                    str(body.get("title") or ""),
                    str(body.get("overview") or ""),
                )
                self._send_json(201, res)
                return

            m_mf = re.match(r"^/api/courses/([^/]+)/manifest$", path)
            if m_mf:
                code = urllib.parse.unquote(m_mf.group(1))
                res = course_manager.save_manifest(
                    str(body.get("desk_id") or ""),
                    code,
                    manifest_data=body.get("manifest"),
                    raw_yaml=str(body.get("raw_yaml") or ""),
                )
                self._send_json(200, res)
                return

            m_note = re.match(r"^/api/courses/([^/]+)/notes/([^/]+)$", path)
            if m_note:
                code = urllib.parse.unquote(m_note.group(1))
                fname = urllib.parse.unquote(m_note.group(2))
                res = course_manager.save_markdown_note(
                    str(body.get("desk_id") or ""),
                    code,
                    fname,
                    str(body.get("content") or ""),
                )
                self._send_json(200, res)
                return

            m_save_blk = re.match(r"^/api/courses/([^/]+)/page/blocks$", path)
            if m_save_blk:
                code = urllib.parse.unquote(m_save_blk.group(1))
                desk_id = str(body.get("desk_id") or "")
                fname = str(body.get("filename") or "")
                sections = body.get("sections")
                if not isinstance(sections, list):
                    raise ValueError("sections must be a list.")
                desk, cdir = course_manager.get_course_dir(desk_id, code, require_writable=True)
                fpath = (cdir / fname).resolve()
                res = rise_html_engine.save_lesson_sections(
                    desk["id"],
                    code,
                    fpath,
                    sections,
                    summary=str(body.get("summary") or f"Updated {fname} in Rise Block Editor"),
                )
                lint = cls_linter.lint_html_content(fpath.read_text(encoding="utf-8"), course_dir=cdir, filename=fname)
                res["lint"] = lint
                res["snapshots"] = db.list_undo_snapshots(desk["id"], code, fname)
                self._send_json(200, res)
                return

            m_save_main = re.match(r"^/api/courses/([^/]+)/page/main-html$", path)
            if m_save_main:
                code = urllib.parse.unquote(m_save_main.group(1))
                desk_id = str(body.get("desk_id") or "")
                fname = str(body.get("filename") or "")
                main_html = str(body.get("main_html") or "")
                if not main_html.strip():
                    raise ValueError("main_html is required.")
                desk, cdir = course_manager.get_course_dir(desk_id, code, require_writable=True)
                fpath = (cdir / fname).resolve()
                res = rise_html_engine.save_main_inner_html(
                    desk["id"],
                    code,
                    fpath,
                    main_html,
                    summary=str(body.get("summary") or f"Saved inline WYSIWYG edits on {fname}"),
                )
                lint = cls_linter.lint_html_content(fpath.read_text(encoding="utf-8"), course_dir=cdir, filename=fname)
                res["lint"] = lint
                res["snapshots"] = db.list_undo_snapshots(desk["id"], code, fname)
                self._send_json(200, res)
                return

            if path == "/api/blocks/render":
                btype = str(body.get("type") or "paragraph")
                fields = body.get("fields") if isinstance(body.get("fields"), dict) else {}
                rendered = rise_html_engine.render_block_html(btype, fields)
                self._send_json(200, {"type": btype, "raw_html": rendered, "fields": fields})
                return

            if path == "/api/blocks/swap":
                src_type = str(body.get("source_type") or "paragraph")
                tgt_type = str(body.get("target_type") or "topic_breakdown")
                src_fields = body.get("fields") if isinstance(body.get("fields"), dict) else {}
                new_fields = rise_html_engine.swap_block_fields(src_type, tgt_type, src_fields)
                rendered = rise_html_engine.render_block_html(tgt_type, new_fields)
                self._send_json(200, {"type": tgt_type, "fields": new_fields, "raw_html": rendered})
                return

            m_rest = re.match(r"^/api/snapshots/([^/]+)/restore$", path)
            if m_rest:
                sid = urllib.parse.unquote(m_rest.group(1))
                self._send_json(200, rise_html_engine.restore_snapshot(sid))
                return

            if path == "/api/peer-review/findings":
                finding = peer_review_service.upsert_finding(body)
                self._send_json(200, {"finding": finding})
                return

            if path == "/api/peer-review/audit":
                res = peer_review_service.run_auto_audit(
                    str(body.get("desk_id") or ""),
                    str(body.get("course_code") or ""),
                    str(body.get("page_filename") or ""),
                )
                self._send_json(200, res)
                return

            if path == "/api/peer-review/import-hub":
                res = peer_review_service.import_from_hub(
                    str(body.get("desk_id") or ""),
                    str(body.get("course_code") or ""),
                )
                self._send_json(200, res)
                return

            if path == "/api/peer-review/autofix":
                res = peer_review_service.apply_finding_autofix(
                    str(body.get("desk_id") or ""),
                    str(body.get("finding_id") or ""),
                )
                self._send_json(200, res)
                return

            if path == "/api/publish/bundle":
                res = publish_service.bundle_course_for_gcs(
                    str(body.get("desk_id") or ""),
                    str(body.get("course_code") or ""),
                )
                self._send_json(200, res)
                return

            if path == "/api/git/commit":
                res = git_desks.commit_course_changes(
                    str(body.get("desk_id") or ""),
                    str(body.get("course_code") or ""),
                    str(body.get("message") or ""),
                    files=body.get("files") if isinstance(body.get("files"), list) else None,
                )
                self._send_json(200, res)
                return

            self._send_json(404, {"error": f"Unknown POST route: {path}"})
        except Exception as exc:
            self._handle_exception(exc)

    def do_DELETE(self) -> None:
        try:
            parsed = urllib.parse.urlsplit(self.path)
            path = parsed.path

            m_asgn = re.match(r"^/api/assignments/([^/]+)$", path)
            if m_asgn:
                deleted = db.delete_assignment(urllib.parse.unquote(m_asgn.group(1)))
                self._send_json(200, {"deleted": deleted})
                return

            m_find = re.match(r"^/api/peer-review/findings/([^/]+)$", path)
            if m_find:
                deleted = peer_review_service.delete_finding(urllib.parse.unquote(m_find.group(1)))
                self._send_json(200, {"deleted": deleted})
                return

            self._send_json(404, {"error": f"Unknown DELETE route: {path}"})
        except Exception as exc:
            self._handle_exception(exc)


def create_server(host: str | None = None, port: int | None = None) -> ThreadingHTTPServer:
    config.ensure_data_dir()
    db.init_db()
    h = host or config.HOST
    p = port if port is not None else config.PORT
    ThreadingHTTPServer.allow_reuse_address = True
    return ThreadingHTTPServer((h, p), CLSStudioHandler)


def main() -> None:
    srv = create_server()
    host, port = srv.server_address
    print(f"CLS Studio running at http://{host}:{port}/", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
