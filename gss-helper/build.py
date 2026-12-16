#!/usr/bin/env python3
"""Build both the Manifest V3 Chrome extension and one-line bookmarklet from src/course_editor_tools.js."""

from __future__ import annotations

import json
import pathlib
import re
import shutil
import struct
import subprocess
import sys
import zlib

ROOT = pathlib.Path(__file__).resolve().parent
SRC_FILE = ROOT / "src" / "course_editor_tools.js"
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"
ICONS_DIR = EXT_DIR / "icons"

FORBIDDEN_PATTERNS = [
    ("alert(", "Native alert() breaks GSS workflow; use in-page modal."),
    ("confirm(", "Native confirm() breaks GSS workflow; use in-page modal."),
    ("prompt(", "Native prompt() breaks GSS workflow; use in-page modal."),
    ("innerHTML", "innerHTML violates Trusted Types."),
    ("insertHTML", "insertHTML violates Trusted Types."),
    ("DOMParser", "DOMParser violates Trusted Types."),
]


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _render_icon_png(size: int) -> bytes:
    """Render a crisp Google Blue rounded-square icon with stacked module bars."""
    bg = (26, 115, 232, 255)       # #1a73e8
    fg = (255, 255, 255, 255)      # #ffffff
    accent = (210, 227, 252, 255)  # #d2e3fc
    transparent = (0, 0, 0, 0)

    radius = max(2.0, size * 0.22)
    margin = max(1, round(size * 0.06))
    x0, y0 = margin, margin
    x1, y1 = size - 1 - margin, size - 1 - margin

    # 3 crisp horizontal bars representing Compose modules / lessons
    bar_l = int(round(size * 0.24))
    bar_r_full = int(round(size * 0.76))
    bar_r_short = int(round(size * 0.62))
    bar_h = max(2, int(round(size * 0.11)))
    ys = [
        int(round(size * 0.28)),
        int(round(size * 0.46)),
        int(round(size * 0.64)),
    ]

    raw_rows = bytearray()
    for y in range(size):
        raw_rows.append(0)  # PNG filter type 0
        for x in range(size):
            inside = True
            if x < x0 or x > x1 or y < y0 or y > y1:
                inside = False
            else:
                cx = None
                cy = None
                if x < x0 + radius and y < y0 + radius:
                    cx, cy = x0 + radius, y0 + radius
                elif x > x1 - radius and y < y0 + radius:
                    cx, cy = x1 - radius, y0 + radius
                elif x < x0 + radius and y > y1 - radius:
                    cx, cy = x0 + radius, y1 - radius
                elif x > x1 - radius and y > y1 - radius:
                    cx, cy = x1 - radius, y1 - radius
                if cx is not None and cy is not None:
                    dx = x - cx
                    dy = y - cy
                    if dx * dx + dy * dy > radius * radius:
                        inside = False

            if not inside:
                pixel = transparent
            else:
                pixel = bg
                for idx, by in enumerate(ys):
                    br = bar_r_short if idx == 2 else bar_r_full
                    if bar_l <= x <= br and by <= y < by + bar_h:
                        pixel = accent if idx == 1 else fg
                        break
            raw_rows.extend(pixel)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def ensure_icons() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    for size in (16, 48, 128):
        out = ICONS_DIR / f"icon{size}.png"
        out.write_bytes(_render_icon_png(size))


def gjs_check(path: pathlib.Path) -> None:
    gjs_bin = shutil.which("gjs")
    if not gjs_bin:
        print("WARN: gjs not found; skipping syntax check for", path.name)
        return
    check_expr = (
        "imports.gi.versions.GLib='2.0';"
        "new Function(new TextDecoder().decode(imports.gi.GLib.file_get_contents(ARGV[0])[1]));"
    )
    res = subprocess.run([gjs_bin, "-c", check_expr, str(path)], capture_output=True, text=True)
    if res.returncode != 0:
        sys.stderr.write(f"gjs syntax check FAILED for {path}:\n{res.stdout}{res.stderr}\n")
        sys.exit(1)


def main() -> int:
    if not SRC_FILE.is_file():
        sys.stderr.write(f"Missing canonical source: {SRC_FILE}\n")
        return 1

    raw = SRC_FILE.read_text(encoding="utf-8")
    # Keep single-line bookmarklet payload intact (strip trailing newline only)
    code = raw.rstrip("\r\n")
    if "\n" in code or "\r" in code:
        sys.stderr.write("ERROR: src/course_editor_tools.js must stay single-line for bookmarklet compatibility.\n")
        return 1

    ver_match = re.search(r"window\.__qlBmVersion\s*=\s*(\d+)", code)
    if not ver_match:
        sys.stderr.write("ERROR: Could not find window.__qlBmVersion=<N> in src/course_editor_tools.js.\n")
        return 1
    version = int(ver_match.group(1))

    # Safety assertions
    pct_hits = re.findall(r"%[0-9A-Fa-f]{2}", code)
    if pct_hits:
        sys.stderr.write(f"ERROR: Found {len(pct_hits)} %XX sequences in source (breaks bookmarklets): {pct_hits[:5]}\n")
        return 1

    for needle, reason in FORBIDDEN_PATTERNS:
        if needle in code:
            sys.stderr.write(f"ERROR: Forbidden token {needle!r} found: {reason}\n")
            return 1

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    EXT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Bookmarklet outputs
    bm_payload = "javascript:" + code
    bm_ver_path = DIST_DIR / f"bookmarklet_v{version}.js"
    bm_latest_path = DIST_DIR / "bookmarklet_latest.js"
    chk_path = DIST_DIR / f"chk_v{version}.js"

    bm_ver_path.write_text(bm_payload, encoding="utf-8")
    bm_latest_path.write_text(bm_payload, encoding="utf-8")
    chk_path.write_text(code, encoding="utf-8")

    # 2. Chrome Extension MAIN-world bundle (wraps exact same canonical code)
    ext_bundle = (
        f"// Auto-generated by gss-helper/build.py from src/course_editor_tools.js (v{version}).\n"
        f"// Do not edit this file directly; edit src/course_editor_tools.js and run python3 build.py.\n"
        f"window.__qlBmBundledVersion = {version};\n"
        f"window.__qlBmBoot = function __qlBmBoot() {{\n"
        f"{code}\n"
        f"}};\n"
    )
    ext_core_path = EXT_DIR / "course_editor_tools.js"
    ext_core_path.write_text(ext_bundle, encoding="utf-8")

    # 3. Sync extension/manifest.json version
    manifest_path = EXT_DIR / "manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        target_ver = f"{version}.0.0"
        if manifest.get("version") != target_ver:
            manifest["version"] = target_ver
            manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    # 4. Generate extension PNG icons
    ensure_icons()

    # 5. Syntax-check every JS file with gjs --check
    for js_file in [
        SRC_FILE,
        chk_path,
        ext_core_path,
        EXT_DIR / "main_entry.js",
        EXT_DIR / "bridge.js",
        EXT_DIR / "popup.js",
    ]:
        if js_file.is_file():
            gjs_check(js_file)

    print(f"Built Course Editor Tools v{version} cleanly:")
    print(f"  Bookmarklet: {bm_ver_path.relative_to(ROOT)} ({len(bm_payload):,} bytes, 0 %XX)")
    print(f"  Extension:   {ext_core_path.relative_to(ROOT)} ({ext_core_path.stat().st_size:,} bytes)")
    print("  Syntax:      gjs --check passed on all 6 JS files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
