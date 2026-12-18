# Bulletproof Prompt Templates for Google Vids Animations

Always present prompts inside a fenced Markdown code block so the user can
copy and paste them verbatim. Replace bracketed placeholders (`[like this]`)
with deck-specific details when a companion Google Slides deck is available.

---

## Prompt A: Slides-to-Vids Conversion Prompt (`gslides mutate convert-to-vid --query` or Vids Import)

Use this when converting a Google Slides deck into a new Google Vids video so
animations come out clean on the first pass:

```text
Convert this slide deck into a clean, professional instructional video synced strictly to the speaker notes. Enforce these exact animation, timing, and transition rules on every scene:

1. UNIFORM REVEAL ANIMATION:
   - Apply a crisp 0.35-second Fade entrance to every revealed content element or group.
   - Do not use instant 0-second hard pops on text or cards, and do not use slow 0.8s–1.0s fades or bouncy/fly-in/zoom animations.
   - Set Exit animations to None on all objects; let scene transitions clear the frame.

2. ATOMIC CARD AND STAGE REVEALS (NO EMPTY SHELLS):
   - Reveal each card, list row, comparison column, or architecture stage as one complete atomic unit (background container + divider line + icon/badge + heading + body text entering together at the exact same timestamp).
   - Never display empty card outlines, blank stage frames, or empty borders waiting for text to appear later.
   - Keep only the slide title, subtitle, and any persistent intro visual static from 0.0s of the scene.

3. STRICT VOICEOVER SYNC (NO DEAD AIR, NO LATE REVEALS):
   - Sync every visual reveal to start 0.0s–0.2s as the narrator introduces that exact item (never more than 0.4s after the spoken cue).
   - Never leave a scene blank below the title for more than 1.5 seconds while narration is already explaining the first point.
   - On multi-step flow diagrams, reveal each stage or node group sequentially as the narrator explains each step instead of dumping the whole diagram at once.

4. CLEAN CONNECTOR AND BANNER MOTION:
   - Keep connector arrows synchronized cleanly with their destination block (either revealing 0.15s after the block begins fading in or entering cleanly with a 0.3s Fade so arrows never flash solid ahead of a fading box).
   - Reveal bottom takeaway banners with the same crisp 0.35-second Fade right when the narrator delivers the summary takeaway.

5. CONSISTENT SCENE TRANSITIONS:
   - Apply a single consistent 0.45-second Dissolve transition between every pair of scenes, including consecutive scenes that share the same title or subtitle.
   - Do not use slow 1.5s–2.0s slide-push transitions, and do not drop transitions to abrupt hard cuts.
```

---

## Prompt B: Google Vids Post-Import Animation Fix Prompt (Gemini in Google Vids)

Use this when the video is **already inside Google Vids** and has broken
animations (empty shells, instant hard pops, inconsistent transitions,
connector pop-ins, or voiceover lag). When a companion Slides deck or MP4 audit
is available, append the generated **Scene-by-Scene Timing Spec** (Prompt C)
directly below this prompt.

```text
Fix all object animations, track timings, and scene transitions across this entire video so motion is consistent, subtle, and tightly synced to the voiceover. Apply these exact rules to every scene:

1. ELIMINATE EMPTY SHELLS AND SPLIT GROUPS:
   - Never leave empty card boxes, blank divider lines, empty stage containers, or half-empty frames sitting on screen before their text appears.
   - Lock every card, row, column, and diagram stage so its container, border/divider, icon/badge, title, and body text all start at the exact same timestamp and enter together as one unit.
   - Keep only the slide title, subtitle, and opening visual anchor visible at 0.0s.

2. REPLACE ALL INSTANT HARD POPS AND SLOW FADES WITH ONE UNIFORM ANIMATION:
   - Replace every instant 0-second pop-in on text, cards, rows, and diagram nodes with a crisp 0.35-second Fade entrance.
   - Shorten every sluggish 0.8s–1.0s fade (especially on takeaway banners and lanes) to the same 0.35-second Fade so fills and text never look washed out mid-fade.
   - Remove all Exit animations on objects (set Exit to None).

3. FIX CONNECTOR ARROWS FLASHING AHEAD OF BOXES:
   - Ensure no connector line or arrow appears at full opacity before the box or lane it connects to finishes fading in. Start connector lines 0.15s after their connected block's Fade begins, using a 0.25s–0.3s Fade.

4. FIX VOICEOVER-TO-VISUAL TIMING LAG:
   - Align every revealed group's track start time to the exact spoken trigger phrase in the voiceover (within 0.0s to +0.25s of the cue word).
   - Remove any blank-canvas pause longer than 1.5 seconds at the start of a scene where narration is already introducing the first visual item.
   - On sequential diagrams, stagger each step/stage reveal to match the narrator walking through each step rather than showing all steps at once.

5. STANDARDIZE ALL SCENE TRANSITIONS:
   - Replace every slow slide-left push transition AND every abrupt hard cut (including between consecutive scenes that share the same title) with a uniform 0.45-second Dissolve transition.
   - On scenes with shared titles, begin the new scene's first visual beat immediately (0.0s–0.2s) so there is never an empty white flash.

Preserve all existing slide copy, branding, colors, layout positions, and voiceover narration verbatim; modify only object timing, enter/exit animations, and scene transitions.
```

---

## Prompt C: Scene-by-Scene Animation & Timing Spec Template

Whenever you have access to the companion Google Slides deck (via `gslides`)
and/or exported MP4 subtitles, generate a tailored table in this exact format
and append it to Prompt B so there is zero ambiguity for Gemini or a human
editor in Google Vids **Show timing**:

```markdown
### Scene-by-Scene Animation Spec

| Scene | Slide Title | Static at `0.0s` | Atomic Reveal Sequence (Trigger Phrase → Group → Anim) | Transition Out |
| :--- | :--- | :--- | :--- | :--- |
| 1 | [Title] | Logo, title, subtitle, hero visual (`0.4s` Fade on open) | None (or optional subtle accent beat at `[cue]`) | Dissolve `0.45s` |
| 2 | [Title] | Title, subtitle | 1. `"[exact spoken cue]"` → `[Atomic Group 1]` (`Fade 0.35s`)<br>2. `"[exact spoken cue]"` → `[Atomic Group 2]` (`Fade 0.35s`; connectors `+0.15s`)<br>3. `"[exact spoken cue]"` → `[Takeaway Banner]` (`Fade 0.35s`) | Dissolve `0.45s` |
```

### Rules for Filling Out the Spec

- Quote the **exact 3–6 spoken words** from the speaker notes / SRT that
  trigger each beat (for example, `"First, the system embeds..."`).
- Explicitly list **every child layer** that belongs in each atomic reveal
  (for example, `Card 1 shell + blue divider + "Symptom" + body`) so Vids
  never strands the empty card shell at `0.0s`.
- Flag any **connector arrows** with `+0.15s` stagger or atomic-PNG status.
- Flag **same-title consecutive scenes** explicitly so the transition is locked
  to `Dissolve 0.45s` with `0.0s–0.2s` beat 1 entry (preventing blank-white
  hard cuts).
