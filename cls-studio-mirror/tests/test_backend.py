#!/usr/bin/env python3
"""Sandboxed unit and integration test suite for CLS Studio backend engines."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent.parent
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
    workflows,
)


class CLSStudioBackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.tmp = Path(self.tmpdir.name)
        self.db_path = self.tmp / "test_studio.db"
        config.DB_PATH = self.db_path
        db.init_db(self.db_path)

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def test_workflows_registry(self) -> None:
        wfs = workflows.list_workflows()
        ids = [w["id"] for w in wfs]
        self.assertEqual(ids, ["partner_enablement", "gss", "general_id"])
        self.assertEqual(workflows.get_workflow("partner_enablement")["status"], "active")
        self.assertEqual(workflows.get_workflow("gss")["status"], "planned")
        self.assertEqual(workflows.get_workflow("general_id")["status"], "planned")

    def test_desk1_hard_write_guard(self) -> None:
        desk1_file = config.PROTECTED_DESK_PATH / "course_content" / "P-ECXAT-A" / "test.html"
        self.assertTrue(config.is_protected_path(desk1_file))
        with self.assertRaises(PermissionError):
            config.assert_writable_path(desk1_file)
        # Writing outside Desk 1 is allowed
        safe_file = self.tmp / "ok.html"
        self.assertEqual(config.assert_writable_path(safe_file), safe_file.resolve())

    def test_team_and_assignments_crud(self) -> None:
        members = db.list_team_members(self.db_path)
        self.assertGreaterEqual(len(members), 2)
        added = db.add_team_member("Jordan Lee", "jlee", "Lead ID", db_path=self.db_path)
        self.assertEqual(added["ldap"], "jlee")

        asgn = db.upsert_assignment(
            {
                "course_code": "P-TEST-A",
                "course_title": "Test Partner Course",
                "assignee_id": added["id"],
                "stage": "authoring",
                "status": "in_progress",
                "priority": "P0",
            },
            db_path=self.db_path,
        )
        self.assertEqual(asgn["course_code"], "P-TEST-A")
        items = db.list_assignments("partner_enablement", db_path=self.db_path)
        self.assertEqual(len(items), 1)
        self.assertTrue(db.delete_assignment(asgn["id"], db_path=self.db_path))

    def test_real_lesson_parse_and_shell_preservation(self) -> None:
        sample = Path("/usr/local/google/home/jafitzgerald/worktrees/tools-course-id/course_content/P-ECXAT-A/P-ECXAT-A_1_enterprise_retail_agent_case_study.html")
        if not sample.is_file():
            self.skipTest("Desk 2 P-ECXAT-A sample file not present")
        raw = sample.read_text(encoding="utf-8")
        doc = rise_html_engine.parse_lesson_document(raw, sample.name)
        self.assertGreaterEqual(doc["section_count"], 5)

        rebuilt = rise_html_engine.rebuild_lesson_html(raw, doc["sections"], is_numbered_lesson=True)

        # Verify LESSON SHELL CSS and JS are byte-for-byte preserved!
        css_orig = re.search(r"LESSON SHELL CSS START.*?LESSON SHELL CSS END", raw, re.S).group(0)
        css_new = re.search(r"LESSON SHELL CSS START.*?LESSON SHELL CSS END", rebuilt, re.S).group(0)
        js_orig = re.search(r"LESSON SHELL JS START.*?LESSON SHELL JS END", raw, re.S).group(0)
        js_new = re.search(r"LESSON SHELL JS START.*?LESSON SHELL JS END", rebuilt, re.S).group(0)
        self.assertEqual(css_orig, css_new)
        self.assertEqual(js_orig, js_new)

    def test_wysiwyg_sanitizer_and_main_html_save(self) -> None:
        dirty_rich = '<p style="color:red" contenteditable="true" onclick="alert(1)">Use <b>typed</b> <i>contracts</i> and <code>schemas</code>.<script>evil()</script></p>'
        clean = rise_html_engine.sanitize_inline_rich_html(dirty_rich)
        self.assertIn("<strong>typed</strong>", clean)
        self.assertIn("<em>contracts</em>", clean)
        self.assertIn("<code>schemas</code>", clean)
        self.assertNotIn("script", clean)
        self.assertNotIn("onclick", clean)
        self.assertNotIn("contenteditable", clean)
        self.assertNotIn("style=", clean)

        html_doc = course_manager.build_canonical_lesson_html(
            course_code="P-WYSI-A",
            course_title="WYSIWYG Test",
            page_title="Editable lesson",
            overview="Original overview text.",
            objectives=["Apply clean edits."],
            prerequisites=[],
            sections_spec=[{"title": "First section", "body": "Original body copy."}],
            include_scenario=False,
        )
        fpath = self.tmp / "P-WYSI-A_1_editable.html"
        fpath.write_text(html_doc, encoding="utf-8")

        m_main = re.search(r"<main\b[^>]*>(.*?)</main>", html_doc, re.S)
        edited_main = m_main.group(1).replace(
            "Original body copy.",
            '<span contenteditable="true" class="cls-studio-editable">Updated <b>WYSIWYG</b> copy with <code>inline_code</code>.</span>',
        )
        res = rise_html_engine.save_main_inner_html("desk-test", "P-WYSI-A", fpath, edited_main)
        self.assertTrue(res["saved"])
        saved_text = fpath.read_text(encoding="utf-8")
        self.assertIn("<strong>WYSIWYG</strong>", saved_text)
        self.assertIn("<code>inline_code</code>", saved_text)
        self.assertNotIn("contenteditable", saved_text)
        self.assertNotIn("cls-studio-editable", saved_text)

        # Shell CSS/JS preserved byte-for-byte
        css_orig = re.search(r"LESSON SHELL CSS START.*?LESSON SHELL CSS END", html_doc, re.S).group(0)
        css_new = re.search(r"LESSON SHELL CSS START.*?LESSON SHELL CSS END", saved_text, re.S).group(0)
        self.assertEqual(css_orig, css_new)

    def test_sandbox_desk_local_only_no_remote(self) -> None:
        from core import sandbox
        import subprocess

        sb_dir = self.tmp / "sandbox_test"
        res = sandbox.reset_sandbox(sandbox_dir=sb_dir, seed_source=self.tmp / "nonexistent", activate=False)
        self.assertTrue(res["reset"])
        self.assertTrue((sb_dir / "course_content" / "P-DEMO-A" / "course_manifest.yaml").is_file())
        remotes = subprocess.run(["git", "-C", str(sb_dir), "remote"], capture_output=True, text=True, check=True).stdout.strip()
        self.assertEqual(remotes, "")

    def test_component_library_render_and_swap_no_em_dashes(self) -> None:
        for comp in rise_html_engine.COMPONENT_LIBRARY:
            rendered = rise_html_engine.render_block_html(comp["type"], {})
            self.assertTrue(len(rendered) > 10, f"Empty render for {comp['type']}")
            self.assertNotIn("\u2014", rendered, f"Em dash found in {comp['type']}")
            self.assertNotIn("&mdash;", rendered, f"&mdash; found in {comp['type']}")

        swapped_fields = rise_html_engine.swap_block_fields(
            "topic_breakdown",
            "table",
            {"items": [{"title": "MCP", "detail": "Connects external tools"}, {"title": "A2A", "detail": "Delegates remote agents"}]},
        )
        table_html = rise_html_engine.render_block_html("table", swapped_fields)
        self.assertIn("google-table", table_html)
        self.assertIn("MCP", table_html)
        self.assertIn("A2A", table_html)

    def test_cls_linter_and_safe_autofix(self) -> None:
        html_doc = course_manager.build_canonical_lesson_html(
            course_code="P-LINT-A",
            course_title="Lint Test Course",
            page_title="Test lesson",
            overview="This overview — uses an em dash and lets you utilize tools rather than pitfalls.",
            objectives=["Apply safe patterns."],
            prerequisites=[{"title": "Start", "detail": "Baseline knowledge."}],
            sections_spec=[{"title": "Core pattern", "body": "Click Show all to view steps blindly."}],
            include_scenario=False,
        )
        report = cls_linter.lint_html_content(html_doc, filename="test.html")
        self.assertFalse(report["passed"])
        codes = {iss["autofix_code"] for iss in report["issues"] if iss["autofix_code"]}
        self.assertIn("replace_em_dashes", codes)
        self.assertIn("fix_show_all", codes)
        self.assertIn("fix_utilize", codes)

        fixed, n, _ = cls_linter.apply_safe_autofix(html_doc, "replace_em_dashes")
        self.assertGreaterEqual(n, 1)
        self.assertNotIn("\u2014", cls_linter.extract_main_html(fixed))

    def test_new_course_bundle_and_peer_review_export(self) -> None:
        # Build a tiny isolated synthetic git desk inside tmpdir to test course creation + bundling
        fake_desk = self.tmp / "fake_desk"
        (fake_desk / "course_content").mkdir(parents=True)
        (fake_desk / ".gitignore").write_text("*.log\n", encoding="utf-8")

        orig_resolve = git_desks.resolve_desk
        git_desks.resolve_desk = lambda desk_id=None, require_writable=False, repo_dir=None: {
            "id": "desk-test",
            "label": "Desk Test: feat/demo",
            "path": str(fake_desk),
            "branch": "feat/demo",
            "is_protected": False,
            "writable": True,
            "dirty": {"total_changed": 0, "files": []},
        }
        try:
            created = course_manager.create_new_course(
                "desk-test",
                {
                    "course_code": "P-DEMO-A",
                    "title": "Build Demo Agents on Google Cloud",
                    "level": "Intermediate",
                    "duration_minutes": 45,
                    "scenario_company": "Cymbal Bank",
                    "grounding_title": "Hallucinated to Grounded",
                    "lessons": [
                        {"title": "Design typed tool schemas", "overview": "Define deterministic schemas."}
                    ],
                },
            )
            self.assertTrue(created["created"])
            self.assertTrue((fake_desk / "course_content" / "P-DEMO-A" / "course_manifest.yaml").is_file())
            self.assertTrue((fake_desk / "course_content" / "P-DEMO-A" / "P-DEMO-A_1_design_typed_tool_schemas.html").is_file())

            # Test Peer Review auto-audit + manual finding + 4-table Markdown export
            peer_review_service.upsert_finding(
                {
                    "course_code": "P-DEMO-A",
                    "desk_id": "desk-test",
                    "page_filename": "P-DEMO-A_1_design_typed_tool_schemas.html",
                    "lens": "technical",
                    "priority": "P1",
                    "category": "Technical",
                    "location": "Section 1",
                    "issue": "Verify IAM role name against official docs.",
                    "recommendation": "Use roles/run.invoker.",
                    "source_url": "https://docs.cloud.google.com/run/docs/reference/iam/roles",
                },
                db_path=self.db_path,
            )
            md = peer_review_service.export_four_table_markdown("P-DEMO-A", db_path=self.db_path)
            self.assertIn("### Technical accuracy - ID and AI Generated", md)
            self.assertNotIn("\u2014", md)

            # Test Stage 4 Bundle & Course Map
            bundle = publish_service.bundle_course_for_gcs("desk-test", "P-DEMO-A")
            self.assertTrue(bundle["bundled"])
            self.assertEqual(bundle["staged_count"], 3)
            self.assertIn("for_upload_to_storage", (fake_desk / ".gitignore").read_text(encoding="utf-8"))

            cmap = publish_service.generate_course_map("desk-test", "P-DEMO-A")
            self.assertEqual(cmap["module_name"], "Module 1: Build Demo Agents on Google Cloud")
            self.assertEqual(len(cmap["ondemand_items"]), 3)
            self.assertIn("https://storage.googleapis.com/cloud-training/cls-html5-courses/P-DEMO-A/", cmap["tsv"])
        finally:
            git_desks.resolve_desk = orig_resolve


if __name__ == "__main__":
    unittest.main(verbosity=2)
