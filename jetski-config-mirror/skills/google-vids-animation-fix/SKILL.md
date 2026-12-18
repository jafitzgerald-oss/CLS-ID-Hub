---
name: google-vids-animation-fix
description: >-
  Audits, prevents, and fixes animation, timing, and scene-transition defects
  in Google Slides-to-Google Vids videos end to end. Covers Google Slides
  pre-flight prep (atomic grouping, connector-arrow traps, z-order, banner
  clearance, speaker-note beats), bulletproof prompts for Slides-to-Vids
  conversion and Gemini in Google Vids, manual Google Vids timeline fixes
  (Show timing and Animation panel), and automated MP4 motion-and-sync QA. Use
  when fixing broken or jarring animations in Google Vids, preparing a Google
  Slides deck for Google Vids conversion, generating a scene-by-scene animation
  timing spec, or auditing an exported Google Vids MP4 for hard pops, empty
  card shells, missing transitions, or voiceover-sync lag. Don't use for
  general Slides visual layout styling unrelated to video animation (use
  gslides) or editorial text copyediting (use cls-master-style-guide).
---

# Google Vids Animation Fix

End-to-end workflow and bulletproof motion standard for turning Google Slides
decks into polished, broadcast-clean Google Vids lessons without broken groups,
empty card shells, jarring hard pops, connector glitches, or narration lag.

## Bundled Resources

| Resource | When to Read / Run |
| :--- | :--- |
| [Bulletproof Prompt Templates](references/prompts.md) | Generating prompts for `gslides mutate convert-to-vid`, Gemini inside Google Vids, or a scene-by-scene timing spec |
| [Slides Pre-Flight Prep Checklist](references/slides-prep-checklist.md) | Inspecting or refactoring a Google Slides deck before importing into Google Vids |
| [MP4 Motion & Sync QA Script](scripts/audit_vids_motion.py) | Auditing an exported Google Vids `.mp4` to detect hard pops, hard cuts, sluggish transitions, and dead air |

---

## Target Motion Standard (The Golden Rules)

Enforce these seven invariants on every Google Vids lesson so motion feels
intentional, calm, and synchronized to narration:

1. **One uniform reveal animation (`Fade`, `0.3s–0.4s`):** Apply a crisp
   `0.3s–0.4s` **Fade** (or subtle `0.35s` **Rise**) to *every* revealed element
   or group. Never mix `0.0s` instant 1-frame pops with sluggish `0.8s–1.0s`
   fades — mixing both makes body reveals feel broken and solid banners wash out
   mid-fade.
2. **Atomic unit reveals (zero empty shells):** A card, stage box, or callout
   must reveal as *one complete unit* (container + divider + badge/icon + title
   + body together). Never show empty card outlines, blank stage frames, or
   lonely borders waiting 3–10 seconds for text to arrive.
3. **Voiceover-led cue timing (`-0.1s` to `+0.3s`):** Trigger each reveal right
   as the narrator introduces its concept (ideal lead: `0.0s–0.2s`; hard max
   lag: `0.5s`). Never leave a scene blank for more than `1.5s` while narration
   is already describing item 1.
4. **Connector-safe reveals:** In Google Vids, line/connector objects inside a
   fading group often snap to 100% opacity instantly while sibling shapes fade
   slowly, causing floating arrows to flash ahead of their boxes. Either keep
   fades ultra-short (`0.25s–0.3s`), animate connectors on a separate track
   `0.15s` *after* their target box starts fading in, or flatten complex static
   sub-diagrams into high-DPI PNG/SVG units before grouping.
5. **Consistent scene transitions (`Dissolve` / `Fade`, `0.4s–0.5s`):** Use one
   fast, clean transition (`Dissolve` or `Fade`, `0.4s–0.5s`) between *every*
   scene — including consecutive slides that share the same title/subtitle.
   Avoid both `1.6s–1.8s` slow slide-left pushes (which eat dead air) and
   accidental `0.0s` hard cuts (which create jarring blank-white flashes).
6. **Static slide chrome:** Keep the slide title, subtitle, and persistent
   visual anchor visible from `0.0s` of the scene with no redundant entrance
   animation (except on the opening title scene).
7. **Zero banner-over-card bleed:** Position takeaway banners cleanly below
   cards with whitespace separation. When a solid banner overlaps card borders
   and fades in, underlying lines bleed through the translucent fill.

---

## Common Google Vids Failure Modes & Fixes

| Observed Defect | Root Cause | Fix |
| :--- | :--- | :--- |
| **Empty card shells / blank stage boxes sit for 3–10s** | Vids separates background shapes, dividers, and badges from textboxes even when grouped in Slides | Reveal each card/stage as one atomic group, or align background + divider + badge + text track start times identically in **Show timing** |
| **Text snaps in abruptly (1 frame) while banners fade slowly** | Default conversion puts `0.0s` no-animation on text tracks and `0.8s–1.0s` Fade on banners | Set every revealed track to **Fade (`0.35s`)**; tighten all banner fades from `1.0s` to `0.35s` |
| **Connector arrows pop in 100% solid ahead of fading boxes** | Line/connector strokes ignore or outpace group opacity fades | Shorten group fade to `0.25s–0.3s`, stagger connector tracks `+0.15s` after boxes, or rasterize complex multi-arrow sub-lanes |
| **Accidental hard cut + blank white flash between slides** | Two consecutive slides share the same title/subtitle, causing Vids to drop the scene transition | Apply a `0.4s` **Dissolve** transition and start the first visual element at `0.0s–0.2s` (zero blank-canvas gap) |
| **Slow `1.6s–1.8s` slide-left transitions** | Default Slides-to-Vids slide push duration is too long and collides with narration cadence | Replace all scene transitions with `0.4s–0.5s` **Dissolve** (or `0.45s` subtle Slide) |
| **Reveals arrive 1.5–2.5s after narrator mentions them** | Track start offsets lag behind spoken cue words | Align every object track start to the exact spoken trigger word (`-0.1s` to `+0.3s`) using a scene-by-scene timing spec |
| **Multi-step diagram dumps all steps at once** | Diagram nodes were bundled into one track or timed to one timestamp | Split flow into sequential atomic step groups (`Step 1` → `Step 2` → `Step 3`) synced to each spoken step |
| **Static visual slide frozen for 10–20s** | Single flat illustration or title slide has no pacing beat | Add a gentle `0.4s` opening Fade on the visual anchor, or split key visual callouts into 2 subtle beats matching narration |

---

## End-to-End 4-Stage Workflow

### Stage 1: Slides Pre-Flight Audit & Prep (Before Import)

Before converting a Google Slides deck to Google Vids, inspect its structure
using `gslides` and fix structural traps that break Vids animations. Read
[Slides Pre-Flight Prep Checklist](references/slides-prep-checklist.md) for the
exact `gslides` commands and rules.

1. Run `gslides readonly list-slides {presentation_id}` and inspect elements
   and speaker notes across every slide.
2. Verify every revealable card, row, or diagram stage is cleanly grouped as an
   atomic unit and ordered in top-to-bottom / left-to-right **reveal order** in
   `pageElements` (never reverse order).
3. Audit connectors inside groups, overlapping banners, same-title consecutive
   slides, and speaker-note pacing (no 6–10s narration intro with zero visual
   beat).
4. Visually verify any Slides edits with `gslides readonly export-thumbnail`
   before converting to Vids.

### Stage 2: Convert or Fix via Bulletproof Prompts

Read [Bulletproof Prompt Templates](references/prompts.md) and choose the right
prompt for where the user is in the workflow:

- **Converting from Slides (`gslides mutate convert-to-vid` or Google Vids web
  UI):** Use **Prompt A (Slides-to-Vids Conversion Prompt)** with `--query`.
  - *Cloudtop LOAS constraint:* `gslides mutate convert-to-vid` routes through
    Kopi (`compass-ticentral` / `GaiaServerStubby.GetMint`) and fails with
    `RPC_RESTRICTIONS_VIOLATION` on Cloudtops with restricted LOAS credentials.
    When that occurs, apply Stage 1 directly via standard `gslides` REST API
    (`mutate batch` / `mutate raw-batch`, which works under restricted LOAS),
    then convert in Chrome via **vids.new → Convert Slides** or Google Vids
    **File → Convert slides**.
- **Fixing an existing Google Vids project in the Vids UI:**
  Provide **Prompt B (Google Vids Post-Import Animation Fix Prompt)** in a
  fenced code block for the user to paste into Gemini in Google Vids, **plus**
  generate a tailored **Scene-by-Scene Timing Spec** (using **Prompt C**) built
  directly from the companion Slides deck's elements and speaker notes.

### Stage 3: Google Vids Timeline Verification & Manual Polish

Because AI prompts in Google Vids can occasionally leave stray tracks behind —
or when editing directly in Chrome without Kopi CLI access — apply this fast
checklist in the Google Vids UI:

1. **Normalize all scene transitions in 2 clicks:** Select any transition handle
   between scenes (especially consecutive same-title slides), choose
   **Dissolve** at **`0.4s–0.5s`**, and select **Apply to all scenes** to clear
   both slow `1.8s` slide pushes and accidental hard cuts uniformly.
2. **Optional scene-level baseline:** On the toolbar, open **Scene → Animation**
   (**Scene** tab) to preview a subtle Fade preset and click **Apply to all
   scenes** as a clean starting point before per-track polish.
3. **Eliminate empty shells (`Show timing`):** Open the bottom timeline and
   click **Show timing** (top-left of the timeline) to expand all object tracks.
   For any card/stage scene, drag track edges so the container shape, divider
   line, badge/icon, heading, and body text all share the exact same start
   timestamp synced to the spoken cue.
4. **Standardize object animations:** Select revealed tracks (excluding static
   title/subtitle), open the **Animation** side panel (**Object** tab), set
   **Enter** to **Fade** (`0.3s–0.4s`), and set **Exit** to **None**.
5. **Fix connector pop-ins:** If a connector line flashes solid before its box,
   nudge the connector track start `+0.15s` after the box track starts (or group
   and use a `0.25s` Fade).

### Stage 4: Automated Post-Export MP4 QA

Google Vids files (`application/vnd.google-apps.vid`) cannot be exported via
`gdrive readonly export` (`403 fileNotExportable`) or `gdrive readonly download`
(`403 fileNotDownloadable`). To verify animations automatically after editing:

1. Ask the user to export the video in Google Vids (**File → Export to MP4**)
   and share the Drive file link or local path.
2. Download the MP4 via `gdrive readonly download {file_id} --out {local_mp4}`
   (if in Drive).
3. Run the bundled deterministic QA script:

```bash
python3 /usr/local/google/home/jafitzgerald/.gemini/config/skills/google-vids-animation-fix/scripts/audit_vids_motion.py /path/to/video.mp4
```

4. Review the flagged issues (instant `0.0s` hard pops, accidental hard cuts,
   sluggish `>= 1.2s` transitions, sluggish `>= 0.7s` fades, long static holds,
   and subtitle cue offsets), inspect high-FPS contact strips via `ffmpeg` for
   any suspect timestamp, and deliver exact track-level fixes.
