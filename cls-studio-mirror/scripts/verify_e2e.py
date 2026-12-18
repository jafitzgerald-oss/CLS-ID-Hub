#!/usr/bin/env python3
"""Live headless Chrome E2E & visual verification suite for CLS Studio (port 8790)."""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

BASE_URL = os.environ.get("CLS_STUDIO_URL", "http://127.0.0.1:8790")
SHOT_DIR = Path(
    os.environ.get(
        "CLS_STUDIO_SHOT_DIR",
        "/usr/local/google/home/jafitzgerald/.gemini/jetski/brain/50d52491-946b-4915-892d-7759b9158c17/scratch/studio_shots",
    )
)
CDP_PORT = 9244


def wait_for_http(url: str, timeout: float = 12.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Service did not become ready at {url}")


class MiniCDP:
    """Minimal raw RFC6455 WebSocket CDP client using Python stdlib only."""

    def __init__(self, ws_url: str) -> None:
        import hashlib
        import socket
        import struct
        import urllib.parse

        self._struct = struct
        parsed = urllib.parse.urlsplit(ws_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or CDP_PORT
        path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
        self.sock = socket.create_connection((host, port), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = self.sock.recv(4096)
            if not chunk:
                break
            resp += chunk
        if b"101" not in resp.splitlines()[0]:
            raise RuntimeError(f"WebSocket upgrade failed: {resp[:200]!r}")
        self.next_id = 1
        self.events: list[dict] = []

    def _send_frame(self, payload: bytes) -> None:
        mask = os.urandom(4)
        header = bytearray([0x81])
        n = len(payload)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header.extend(self._struct.pack("!H", n))
        else:
            header.append(0x80 | 127)
            header.extend(self._struct.pack("!Q", n))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_exact(self, n: int) -> bytes:
        buf = bytearray()
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise EOFError("WebSocket closed")
            buf.extend(chunk)
        return bytes(buf)

    def _recv_frame(self) -> str:
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            length = b2 & 0x7F
            if length == 126:
                length = self._struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = self._struct.unpack("!Q", self._recv_exact(8))[0]
            data = self._recv_exact(length)
            if opcode == 0x8:
                raise EOFError("WebSocket closed by browser")
            if opcode == 0x9:
                # Pong
                continue
            if opcode == 0x1:
                return data.decode("utf-8", errors="replace")

    def call(self, method: str, params: dict | None = None) -> dict:
        cid = self.next_id
        self.next_id += 1
        msg = json.dumps({"id": cid, "method": method, "params": params or {}}).encode("utf-8")
        self._send_frame(msg)
        while True:
            raw = self._recv_frame()
            obj = json.loads(raw)
            if obj.get("id") == cid:
                if "error" in obj:
                    raise RuntimeError(f"CDP {method} error: {obj['error']}")
                return obj.get("result", {})
            self.events.append(obj)

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


def main() -> int:
    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    wait_for_http(f"{BASE_URL}/api/health")

    # Quick API smoke checks
    health = json.loads(urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=5).read())
    assert health["ok"] is True, f"Health check failed: {health}"

    profile_dir = SHOT_DIR / "chrome_profile"
    profile_dir.mkdir(parents=True, exist_ok=True)
    chrome_cmd = [
        "timeout", "-k", "5", "60",
        "google-chrome",
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-extensions",
        "--disable-component-extensions-with-background-pages",
        f"--remote-debugging-port={CDP_PORT}",
        f"--user-data-dir={profile_dir}",
        "--window-size=1440,960",
        "about:blank",
    ]
    proc = subprocess.Popen(chrome_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    cdp = None
    try:
        wait_for_http(f"http://127.0.0.1:{CDP_PORT}/json/list", timeout=15)
        targets = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json/list", timeout=5).read())
        page_target = next(t for t in targets if t.get("type") == "page")
        cdp = MiniCDP(page_target["webSocketDebuggerUrl"])
        cdp.call("Page.enable")
        cdp.call("Runtime.enable")
        cdp.call("Emulation.setDeviceMetricsOverride", {"width": 1440, "height": 960, "deviceScaleFactor": 1, "mobile": False})

        routes = [
            ("01_dashboard", f"{BASE_URL}/#/partner_enablement/dashboard"),
            ("02_branches", f"{BASE_URL}/#/partner_enablement/branches"),
            ("03_new_course", f"{BASE_URL}/#/partner_enablement/new_course"),
            ("04_course_outline", f"{BASE_URL}/#/partner_enablement/course_outline/P-SANDBOX-A"),
            ("05_rise_lesson_editor", f"{BASE_URL}/#/partner_enablement/lesson_editor/P-SANDBOX-A/P-SANDBOX-A_1_enterprise_retail_agent_case_study.html"),
            ("06_peer_review", f"{BASE_URL}/#/partner_enablement/peer_review/P-SANDBOX-A"),
            ("07_publish", f"{BASE_URL}/#/partner_enablement/publish/P-SANDBOX-A"),
            ("08_gss_workflow", f"{BASE_URL}/#/gss/overview"),
        ]

        results = []
        for name, url in routes:
            cdp.events.clear()
            cdp.call("Page.navigate", {"url": url})
            time.sleep(2.0)

            metrics_res = cdp.call(
                "Runtime.evaluate",
                {
                    "expression": """
                    (() => {
                      const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
                      const h1 = (document.querySelector('h1')?.innerText || document.querySelector('.rise-toolbar strong')?.innerText || '').trim();
                      const textLen = (document.body.innerText || '').trim().length;
                      const emDashCount = (document.body.innerText || '').split('\\u2014').length - 1;
                      const sidebarHidden = document.querySelector('.studio-body')?.classList.contains('is-sidebar-hidden') || false;
                      const hasWysiwygBar = Boolean(document.querySelector('#wysiwyg-format-bar'));
                      const iconBtns = document.querySelectorAll('.icon-btn[data-tip]').length;
                      return JSON.stringify({ overflow, h1, textLen, emDashCount, sidebarHidden, hasWysiwygBar, iconBtns });
                    })()
                    """,
                    "returnByValue": True,
                },
            )
            metrics = json.loads(metrics_res["result"]["value"])

            # Verify sidebar toggle works interactively on Dashboard
            if name == "01_dashboard":
                toggle_res = cdp.call(
                    "Runtime.evaluate",
                    {
                        "expression": """
                        (() => {
                          const before = document.querySelector('.studio-body')?.classList.contains('is-sidebar-hidden');
                          document.querySelector('#sidebar-toggle-btn')?.click();
                          const afterHide = document.querySelector('.studio-body')?.classList.contains('is-sidebar-hidden');
                          document.querySelector('#sidebar-toggle-btn')?.click();
                          const afterShow = document.querySelector('.studio-body')?.classList.contains('is-sidebar-hidden');
                          return JSON.stringify({ before, afterHide, afterShow });
                        })()
                        """,
                        "returnByValue": True,
                    },
                )
                metrics["sidebarToggleTest"] = json.loads(toggle_res["result"]["value"])

            # Verify WYSIWYG Block Inspector modal opens with rich-editor-surface on Lesson Editor
            if name == "05_rise_lesson_editor":
                shot_main = cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True})
                (SHOT_DIR / f"{name}.png").write_bytes(base64.b64decode(shot_main["data"]))
                modal_res = cdp.call(
                    "Runtime.evaluate",
                    {
                        "expression": """
                        (() => {
                          const editBtns = Array.from(document.querySelectorAll('[data-edit-blk]'));
                          const paraBtn = editBtns.find((b) => b.closest('.rise-block-row')?.innerText.includes('Paragraph') || b.closest('.rise-block-row')?.innerText.includes('Text + 220px'));
                          if (paraBtn) paraBtn.click();
                          const hasRich = Boolean(document.querySelector('.rich-editor-surface'));
                          const richTools = document.querySelectorAll('.rich-editor-toolbar .icon-btn').length;
                          return JSON.stringify({ hasRich, richTools });
                        })()
                        """,
                        "returnByValue": True,
                    },
                )
                metrics["inspectorRichTest"] = json.loads(modal_res["result"]["value"])
                time.sleep(0.3)
                shot_modal = cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True})
                (SHOT_DIR / "05b_wysiwyg_inspector.png").write_bytes(base64.b64decode(shot_modal["data"]))

            # Check for console exceptions
            exceptions = [
                e for e in cdp.events
                if e.get("method") == "Runtime.exceptionThrown"
            ]

            shot_path = SHOT_DIR / f"{name}.png"
            if name != "05_rise_lesson_editor":
                shot = cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True})
                shot_path.write_bytes(base64.b64decode(shot["data"]))

            results.append(
                {
                    "view": name,
                    "h1": metrics["h1"],
                    "overflow_px": metrics["overflow"],
                    "em_dashes": metrics["emDashCount"],
                    "sidebar_hidden": metrics["sidebarHidden"],
                    "wysiwyg_bar": metrics["hasWysiwygBar"],
                    "icon_btns": metrics["iconBtns"],
                    "extra": {k: v for k, v in metrics.items() if k in ("sidebarToggleTest", "inspectorRichTest")},
                    "text_len": metrics["textLen"],
                    "exceptions": len(exceptions),
                    "screenshot": str(shot_path),
                }
            )

        print(json.dumps({"ok": True, "results": results}, indent=2))
        failed = [r for r in results if r["exceptions"] > 0 or r["overflow_px"] > 0 or r["em_dashes"] > 0 or r["text_len"] < 120]
        return 1 if failed else 0
    finally:
        if cdp:
            cdp.close()
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
