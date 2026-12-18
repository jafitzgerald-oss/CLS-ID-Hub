#!/usr/bin/env python3
"""Deterministic motion, transition, and subtitle-sync QA for Google Vids MP4s.

Analyzes an exported Google Vids .mp4 at 5 fps using ffmpeg/ffprobe, detects
every scene transition and intra-scene animation interval, aligns events with
embedded mov_text subtitles (if present), and flags common animation defects:
  - INSTANT_HARD_POP: element appears in <= 0.25s (0-frame snap, no Fade)
  - HARD_CUT_TRANSITION: full-scene change in <= 0.25s (missing Dissolve)
  - SLUGGISH_TRANSITION: scene transition >= 1.2s (slow slide push)
  - SLUGGISH_ELEMENT_FADE: intra-scene animation >= 0.7s (muddy fade)
  - LONG_STATIC_HOLD: > 14s with zero visual change

Usage:
  python3 audit_vids_motion.py /path/to/video.mp4 [--json /path/to/report.json]
"""

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path


def parse_srt_time(ts: str) -> float:
    h, m, rest = ts.strip().split(":")
    s, ms = rest.replace(".", ",").split(",")
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def extract_subtitles(video_path: Path) -> list[dict]:
    """Extracts embedded subtitle track (if any) into timestamped cues."""
    with tempfile.NamedTemporaryFile(suffix=".srt", delete=True) as tmp:
        cmd = [
            "ffmpeg", "-y", "-v", "error", "-i", str(video_path),
            "-map", "0:s:0", tmp.name,
        ]
        res = subprocess.run(cmd, capture_output=True)
        if res.returncode != 0:
            return []
        text = Path(tmp.name).read_text(encoding="utf-8", errors="replace")

    cues = []
    blocks = re.split(r"\r?\n\r?\n+", text.strip())
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if len(lines) < 3 or "-->" not in lines[1]:
            continue
        start_s, end_s = lines[1].split("-->")
        cue_text = " ".join(re.sub(r"\s+", " ", ln) for ln in lines[2:])
        cues.append({
            "start": parse_srt_time(start_s),
            "end": parse_srt_time(end_s),
            "text": cue_text,
        })
    return cues


def subtitle_at(cues: list[dict], t: float) -> str:
    """Returns the spoken cue overlapping or immediately following timestamp t."""
    if not cues:
        return ""
    for c in cues:
        if c["start"] - 0.3 <= t <= c["end"] + 0.3:
            return c["text"]
    # Fallback: closest cue within 2s
    best = min(cues, key=lambda c: abs(c["start"] - t))
    if abs(best["start"] - t) <= 2.5:
        return f"(nearest @{best['start']:.1f}s) {best['text']}"
    return ""


def probe_video(video_path: Path) -> dict:
    cmd = [
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", str(video_path),
    ]
    out = subprocess.check_output(cmd, text=True)
    return json.loads(out)


def fmt_ts(sec: float) -> str:
    m = int(sec // 60)
    s = sec - m * 60
    return f"{m:02d}:{s:05.2f}"


def analyze_video(video_path: Path, fps: int = 5) -> dict:
    w, h = 160, 90
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(video_path),
        "-vf", f"fps={fps},scale={w}:{h},format=gray",
        "-f", "rawvideo", "-",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=True)
    data = proc.stdout
    frame_size = w * h
    n_frames = len(data) // frame_size
    duration = n_frames / float(fps)

    # Compute per-frame changed-pixel percentage
    raw_events = []
    cur = None
    for i in range(1, n_frames):
        f1 = data[(i - 1) * frame_size : i * frame_size]
        f2 = data[i * frame_size : (i + 1) * frame_size]
        changed = sum(1 for a, b in zip(f1, f2) if abs(a - b) > 4)
        pct = (changed * 100.0) / frame_size
        t = i / float(fps)
        if pct > 0.08:
            if cur is None:
                cur = {"start": t - (1.0 / fps), "end": t, "max_pct": pct}
            else:
                cur["end"] = t
                cur["max_pct"] = max(cur["max_pct"], pct)
        else:
            if cur is not None:
                raw_events.append(cur)
                cur = None
    if cur is not None:
        raw_events.append(cur)

    # Merge contiguous intervals separated by <= 0.35s
    events = []
    for e in raw_events:
        if events and (e["start"] - events[-1]["end"]) <= 0.35:
            events[-1]["end"] = e["end"]
            events[-1]["max_pct"] = max(events[-1]["max_pct"], e["max_pct"])
        else:
            events.append(dict(e))

    cues = extract_subtitles(video_path)

    flags_summary = {
        "INSTANT_HARD_POP": 0,
        "HARD_CUT_TRANSITION": 0,
        "SLUGGISH_TRANSITION": 0,
        "SLUGGISH_ELEMENT_FADE": 0,
        "LONG_STATIC_HOLD": 0,
    }

    annotated = []
    prev_end = 0.0
    for idx, e in enumerate(events, 1):
        dur = round(e["end"] - e["start"], 2)
        gap = round(e["start"] - prev_end, 2)
        is_scene = e["max_pct"] >= 15.0
        kind = "SCENE_CHANGE" if is_scene else "ELEMENT_ANIM"

        issues = []
        if is_scene:
            if dur <= 0.25:
                issues.append("HARD_CUT_TRANSITION")
                flags_summary["HARD_CUT_TRANSITION"] += 1
            elif dur >= 1.2:
                issues.append("SLUGGISH_TRANSITION")
                flags_summary["SLUGGISH_TRANSITION"] += 1
        else:
            if dur <= 0.25:
                issues.append("INSTANT_HARD_POP")
                flags_summary["INSTANT_HARD_POP"] += 1
            elif dur >= 0.7:
                issues.append("SLUGGISH_ELEMENT_FADE")
                flags_summary["SLUGGISH_ELEMENT_FADE"] += 1

        if gap >= 14.0:
            issues.append(f"LONG_STATIC_HOLD({gap:.1f}s)")
            flags_summary["LONG_STATIC_HOLD"] += 1

        annotated.append({
            "index": idx,
            "start": round(e["start"], 2),
            "end": round(e["end"], 2),
            "start_tc": fmt_ts(e["start"]),
            "duration": dur,
            "max_changed_pct": round(e["max_pct"], 1),
            "kind": kind,
            "issues": issues,
            "cue": subtitle_at(cues, e["start"]),
        })
        prev_end = e["end"]

    return {
        "video": str(video_path),
        "duration_s": round(duration, 2),
        "total_events": len(annotated),
        "has_subtitles": bool(cues),
        "summary": flags_summary,
        "events": annotated,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Audit a Google Vids MP4 for animation and transition bugs."
    )
    parser.add_argument("video", type=Path, help="Path to exported .mp4 file")
    parser.add_argument("--json", type=Path, default=None, help="Optional JSON report path")
    args = parser.parse_args()

    if not args.video.is_file():
        print(f"Error: file not found: {args.video}", file=sys.stderr)
        return 2

    meta = probe_video(args.video)
    report = analyze_video(args.video)

    vstream = next((s for s in meta.get("streams", []) if s.get("codec_type") == "video"), {})
    print(f"Video: {args.video.name}")
    print(
        f"Duration: {fmt_ts(report['duration_s'])} | "
        f"{vstream.get('width', '?')}x{vstream.get('height', '?')} @ {vstream.get('r_frame_rate', '?')} fps | "
        f"Subtitles: {'yes' if report['has_subtitles'] else 'no'}"
    )
    print("\n=== Defect Summary ===")
    for k, v in report["summary"].items():
        print(f"  {k:<24}: {v}")

    print("\n=== Event Timeline ===")
    for ev in report["events"]:
        issue_str = ", ".join(ev["issues"]) if ev["issues"] else "OK"
        cue_str = f" | \"{ev['cue']}\"" if ev["cue"] else ""
        print(
            f"{ev['index']:02d}. [{ev['start_tc']}] {ev['kind']:<12} "
            f"dur={ev['duration']:4.2f}s delta={ev['max_changed_pct']:4.1f}% "
            f"[{issue_str}]{cue_str}"
        )

    if args.json:
        args.json.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nSaved JSON report to {args.json}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
