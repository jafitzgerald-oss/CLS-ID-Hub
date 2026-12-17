#!/usr/bin/env python3
"""Automated end-to-end highlight sync verifier for CLS ID Hub Peer Review Studio.

Navigates sequentially through every page of a course using the live Studio UI
(catching iframe race conditions and double-reload bugs) and verifies that every
finding's jump-to-location button highlights the right visible HTML element with
zero timeouts, zero misses, zero cross-section hijacks, and zero JS exceptions.

Usage:
    python3 /usr/local/google/home/jafitzgerald/course-review-app/verify_peer_highlights.py [COURSE_CODE]
"""

from __future__ import annotations

import base64
import json
import os
import re
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

BASE_URL = os.environ.get("CRH_BASE_URL", "http://127.0.0.1:8780")


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class MinimalCDP:
    def __init__(self, ws_url: str, timeout: float = 20.0) -> None:
        rest = ws_url[len("ws://") :]
        host_port, path = rest.split("/", 1)
        host, port_s = host_port.split(":")
        self.sock = socket.create_connection((host, int(port_s)), timeout=timeout)
        self.sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET /{path} HTTP/1.1\r\n"
            f"Host: {host_port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.sock.recv(4096)
        self._buf = buf.split(b"\r\n\r\n", 1)[1]
        self._next_id = 1
        self.exceptions: list[str] = []

    def _recv_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            self._buf += self.sock.recv(65536)
        d = self._buf[:n]
        self._buf = self._buf[n:]
        return d

    def _send_text(self, payload: str) -> None:
        raw = payload.encode("utf-8")
        mask = os.urandom(4)
        length = len(raw)
        hdr = bytearray([0x81])
        if length < 126:
            hdr.append(0x80 | length)
        elif length < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", length))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", length))
        hdr.extend(mask)
        self.sock.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(raw)))

    def _recv_frame(self) -> tuple[int, bytes]:
        b1, b2 = self._recv_exact(2)
        opcode = b1 & 0x0F
        masked = (b2 & 0x80) != 0
        length = b2 & 0x7F
        if length == 126:
            length = struct.unpack("!H", self._recv_exact(2))[0]
        elif length == 127:
            length = struct.unpack("!Q", self._recv_exact(8))[0]
        mask = self._recv_exact(4) if masked else b""
        data = self._recv_exact(length)
        if masked:
            data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        return opcode, data

    def send(self, method: str, params: dict | None = None) -> dict:
        msg_id = self._next_id
        self._next_id += 1
        self._send_text(json.dumps({"id": msg_id, "method": method, "params": params or {}}))
        while True:
            opcode, data = self._recv_frame()
            if opcode != 0x1:
                continue
            msg = json.loads(data.decode("utf-8"))
            if msg.get("method") == "Runtime.exceptionThrown":
                self.exceptions.append(json.dumps(msg.get("params", {})))
            if msg.get("id") == msg_id:
                return msg.get("result", {})

    def eval(self, expr: str, await_promise: bool = False):
        r = self.send(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": await_promise},
        )
        return r.get("result", {}).get("value")

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


def check_semantic_alignment(slug: str, rec: dict) -> str | None:
    """Return an error string if the highlighted element clearly disagrees with location."""
    if not rec.get("found"):
        return f"NOT_FOUND (timeout={rec.get('timeout')})"
    hit = rec.get("hit") or {}
    if not hit:
        return "NO_OUTLINED_ELEMENT"
    if not hit.get("visible"):
        return f"INVISIBLE_ELEMENT ({hit.get('tag')} #{hit.get('id')})"

    loc = (rec.get("location") or "").strip()
    loc_l = re.sub(r"[^a-z0-9\s]", " ", loc.lower())
    loc_l = re.sub(r"\s+", " ", loc_l).strip()
    cat = (rec.get("category") or "").strip().lower()
    sec_id = (hit.get("secId") or "").lower()
    tag = (hit.get("tag") or "").upper()
    cls = (hit.get("cls") or "").lower()
    tier = rec.get("tier") or ""

    is_media_loc = (
        cat == "images"
        or bool(re.search(r"\b(diagrams?|illustrations?|figures?|visuals?|graphics?|images?|alt\s+text|flowchart|sequence\s+diagram)\b", loc_l))
    )

    if not is_media_loc and tier == "quoted_media":
        return f"NON_MEDIA_HIJACKED_BY_MEDIA ({tag} #{hit.get('id')})"

    if re.match(r"^(learning\s+objectives?|learning\s+outcomes?)\b", loc_l) and " and " not in loc_l.split("(")[0]:
        if "objective" not in sec_id and "outcome" not in sec_id:
            return f"LO_WRONG_SECTION (sec={sec_id!r}, tag={tag})"

    if re.match(r"^(to\s+know\s+before\s+you\s+begin|before\s+you\s+begin)\b", loc_l) and "," not in loc:
        if "before-you-begin" not in sec_id and "prereq" not in sec_id:
            return f"PREREQ_WRONG_SECTION (sec={sec_id!r}, tag={tag})"

    if re.match(r"^(introduction|lesson\s+opening|lesson\s+title)\b", loc_l) and " and " not in loc_l:
        if sec_id != "overview":
            return f"INTRO_WRONG_SECTION (sec={sec_id!r}, tag={tag})"

    if re.match(r"^summary\b", loc_l):
        if "summary" not in sec_id:
            return f"SUMMARY_WRONG_SECTION (sec={sec_id!r}, tag={tag})"

    if re.match(r"^faqs?\b", loc_l) and "," not in loc:
        if "faq" not in cls and "faq" not in (hit.get("id") or "").lower() and tag not in ("SUMMARY", "P", "DIV"):
            return f"FAQ_WRONG_ELEMENT (tag={tag}, cls={cls!r})"
        if sec_id == "overview":
            return f"FAQ_FELL_BACK_TO_OVERVIEW (sec={sec_id!r})"

    if "what the agent receives" in loc_l:
        if "scenario" not in sec_id and "scenario" not in cls:
            return f"SCENARIO_PROMPT_WRONG_SECTION (sec={sec_id!r}, cls={cls!r})"

    if re.match(r"^production\s+code\b", loc_l) and not is_media_loc:
        if "production-code" not in sec_id:
            return f"PRODCODE_WRONG_SECTION (sec={sec_id!r}, tag={tag})"

    if cat == "images":
        if tag not in ("FIGURE", "IMG", "SVG") and "diagram" not in cls and "graphic" not in cls:
            return f"IMAGE_NOT_MEDIA_ELEMENT (tag={tag}, cls={cls!r})"

    return None


def main() -> int:
    course_code = sys.argv[1] if len(sys.argv) > 1 else "P-ECXAT-A"
    with urllib.request.urlopen(f"{BASE_URL}/api/peer-reviews/{course_code}", timeout=10) as r:
        rev_data = json.loads(r.read().decode("utf-8"))
    pages = [p for p in (rev_data.get("review") or {}).get("pages") or [] if p.get("filename")]
    assert pages, f"No HTML pages found for {course_code}"

    port = pick_free_port()
    udir = tempfile.mkdtemp(prefix="crh_verify_hl_")
    proc = subprocess.Popen(
        [
            "timeout",
            "-k",
            "5",
            "90",
            "google-chrome",
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-extensions",
            "--disable-component-extensions-with-background-pages",
            f"--remote-debugging-port={port}",
            f"--user-data-dir={udir}",
            "--window-size=1440,960",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    cdp = None
    try:
        ws_url = None
        for _ in range(50):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2) as r:
                    t = next((x for x in json.loads(r.read()) if x.get("type") == "page"), None)
                    if t:
                        ws_url = t["webSocketDebuggerUrl"]
                        break
            except Exception:
                time.sleep(0.2)
        assert ws_url, "Chrome DevTools endpoint did not come up"
        cdp = MinimalCDP(ws_url)
        cdp.send("Page.enable")
        cdp.send("Runtime.enable")

        # Open page 1 and navigate sequentially using the real Next button to catch reload races!
        first_slug = pages[0]["slug"]
        cdp.send("Page.navigate", {"url": f"{BASE_URL}/peer-review#/{course_code}/{first_slug}"})

        total_tested = 0
        total_failures: list[str] = []
        full_report: dict[str, dict] = {}

        for p_idx, page_meta in enumerate(pages):
            slug = page_meta["slug"]
            expected_file = page_meta["filename"]
            if p_idx > 0:
                # Click the real Next button in Studio (tests navigation sync end-to-end)
                cdp.eval("document.getElementById('pr-page-next-btn').click()")

            # Wait until Studio page select matches slug and findings list is rendered (DO NOT wait artificially long for iframe so we also test pendingHighlight queueing!)
            for _ in range(50):
                time.sleep(0.15)
                ready = cdp.eval(
                    f"""
                    (() => {{
                      const sel = document.getElementById('pr-page-select');
                      return Boolean(sel && sel.value === {json.dumps(slug)} && document.querySelectorAll('.pr-rtab').length > 0);
                    }})()
                    """
                )
                if ready:
                    break

            page_res = cdp.eval(
                f"""
                (async () => {{
                  const expectedFile = {json.dumps(expected_file)};
                  const hideChk = document.getElementById('pr-filter-hide-resolved');
                  if (hideChk && hideChk.checked) hideChk.click();
                  const showCut = document.getElementById('pr-filter-show-cut');
                  if (showCut && !showCut.checked) showCut.click();
                  const allTab = document.querySelector('.pr-rtab[data-rtab="all"]');
                  if (allTab) allTab.click();
                  await new Promise(r => setTimeout(r, 120));

                  const ifr = document.getElementById('pr-preview-iframe');
                  const rows = [...document.querySelectorAll('.pr-finding-row')];
                  const results = [];

                  for (const row of rows) {{
                    const fid = row.dataset.findingId;
                    const locBtn = row.querySelector('.pr-loc-btn');
                    const loc = locBtn ? locBtn.textContent.trim() : '';
                    const catPill = row.querySelector('.pr-pill');
                    const cat = catPill ? catPill.textContent.trim() : '';
                    if (!locBtn) continue;

                    const waitMsg = new Promise(resolve => {{
                      let done = false;
                      const timer = setTimeout(() => {{ if (!done) {{ done = true; resolve({{ timeout: true }}); }} }}, 4000);
                      function onMsg(ev) {{
                        const d = ev.data;
                        if (d && d.type === 'crh-peer-highlight-result' && d.findingId === fid) {{
                          if (!done) {{
                            done = true;
                            clearTimeout(timer);
                            window.removeEventListener('message', onMsg);
                            resolve(d);
                          }}
                        }}
                      }}
                      window.addEventListener('message', onMsg);
                    }});

                    locBtn.click();
                    const msg = await waitMsg;
                    const doc = ifr.contentDocument;
                    const framePath = ifr.contentWindow && ifr.contentWindow.location ? ifr.contentWindow.location.pathname : '';
                    let hitInfo = null;
                    if (doc) {{
                      const hl = [...doc.querySelectorAll('*')].find(e => e.style && e.style.outline && (e.style.outline.includes('1a43b8') || e.style.outline.includes('26, 67, 184')));
                      if (hl) {{
                        const sec = hl.closest('section');
                        const secH = sec ? (sec.querySelector('h1,h2,h3') || {{}}).textContent : '';
                        if (hl.tagName === 'FIGURE') {{
                          const im = hl.querySelector('img');
                          if (im && im.loading === 'lazy') im.loading = 'eager';
                          if (im && (!im.complete || im.naturalWidth === 0)) {{
                            await new Promise(res => {{
                              const t = setTimeout(res, 5000);
                              im.addEventListener('load', () => {{ clearTimeout(t); res(); }}, {{ once: true }});
                              im.addEventListener('error', () => {{ clearTimeout(t); res(); }}, {{ once: true }});
                            }});
                          }}
                          if (im && typeof im.decode === 'function') {{
                            try {{ await Promise.race([im.decode(), new Promise(r => setTimeout(r, 1500))]); }} catch (_) {{}}
                          }}
                        }}
                        const rect = hl.getBoundingClientRect();
                        const imDiag = hl.tagName === 'IMG' ? hl : hl.querySelector('img');
                        const csHl = doc.defaultView ? doc.defaultView.getComputedStyle(hl) : null;
                        hitInfo = {{
                          tag: hl.tagName,
                          id: hl.id || '',
                          cls: (typeof hl.className === 'string' ? hl.className : '').slice(0, 70),
                          secId: sec ? (sec.id || '') : '',
                          secHeading: (secH || '').replace(/\\s+/g, ' ').trim().slice(0, 65),
                          visible: rect.width > 0 && rect.height > 0,
                          rectW: Math.round(rect.width),
                          rectH: Math.round(rect.height),
                          hlDisplay: csHl ? csHl.display : '',
                          imgComplete: imDiag ? imDiag.complete : null,
                          imgNatW: imDiag ? imDiag.naturalWidth : null,
                          snippet: (hl.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
                          imgSrc: imDiag ? (imDiag.getAttribute('src') || '') : ''
                        }};
                      }}
                    }}
                    results.push({{
                      id: fid,
                      location: loc,
                      category: cat,
                      frameMatchesPage: framePath.endsWith('/' + expectedFile),
                      framePath,
                      found: Boolean(msg && msg.found),
                      timeout: Boolean(msg && msg.timeout),
                      tier: (msg && msg.tier) || '',
                      hit: hitInfo
                    }});
                  }}
                  return {{ slug: {json.dumps(slug)}, expectedFile, total: results.length, results }};
                }})()
                """,
                await_promise=True,
            )

            full_report[slug] = page_res
            page_fails: list[str] = []
            for rec in page_res["results"]:
                total_tested += 1
                if not rec.get("frameMatchesPage"):
                    page_fails.append(f"  [{slug}] {rec['id']} WRONG_IFRAME_PAGE ({rec['framePath']} != {expected_file})")
                    continue
                err = check_semantic_alignment(slug, rec)
                if err:
                    page_fails.append(f"  [{slug}] {rec['id']} | loc={rec['location']!r} | {err}")
            print(f"Page {p_idx + 1}/{len(pages)} ({slug}): {page_res['total']} findings tested, {len(page_fails)} issues")
            for pf in page_fails:
                print(pf)
            total_failures.extend(page_fails)

        report_out = Path("/tmp") / f"crh_highlight_verify_{course_code}.json"
        report_out.write_text(json.dumps(full_report, indent=2), encoding="utf-8")
        print(f"\nTotal tested: {total_tested} findings across {len(pages)} pages | Issues: {len(total_failures)} | JS exceptions: {len(cdp.exceptions)}")
        print(f"Detailed report: {report_out}")
        for ex in cdp.exceptions[:5]:
            print("  JS_EX:", ex[:240])
        return 0 if (len(total_failures) == 0 and len(cdp.exceptions) == 0) else 1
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
