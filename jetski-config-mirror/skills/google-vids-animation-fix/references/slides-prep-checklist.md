# Google Slides Pre-Flight Prep Checklist for Google Vids

Google Vids inherits element structure, grouping, stacking order, and speaker
notes directly from Google Slides. Fixing structural traps in Slides *before*
converting prevents most Vids animation bugs at the source.

## 1. Inspect the Deck AST First

Run these read-only `gslides` commands before making any recommendations or
edits:

```bash
/google/bin/releases/gemini-agents-gslides/gslides readonly list-slides PRESENTATION_ID
/google/bin/releases/gemini-agents-gslides/gslides readonly read-all PRESENTATION_ID --json > /tmp/deck.json
```

Inspect every slide's `pageElements` tree, `elementGroup` children, z-order
indices, bounding boxes, and `notesPage` speaker notes.

## 2. Atomic Grouping Rules

- **One logical beat = one `ElementGroup`:** Every card, numbered item, list
  row, comparison column, or pipeline stage must group its background container,
  border/divider line, icon pill + icon image, heading textbox, and body textbox
  into a single top-level group.
- **No partial groups or loose chrome:** Never leave a card's white background
  or colored top stripe ungrouped while grouping only its text (or vice versa) —
  Google Vids will place ungrouped backgrounds at `0.0s`, creating empty shells.
- **No over-grouped monoliths:** Do not bundle all steps of a multi-step flow
  (for example, Step 1 + Step 2 + Step 3) into a single giant group if the
  narrator explains them sequentially. Group each step individually so Vids can
  stagger them cleanly.

## 3. Connector & Arrow Traps

Google Vids line/connector strokes often render at 100% opacity immediately on
frame 1 of a track while sibling shapes fade in over `0.5s–1.0s`.

- **Preferred fix for complex multi-arrow lanes:** Keep connectors outside
  long-fading groups (or set the Vids fade to `0.25s–0.3s` and offset connector
  tracks `+0.15s` after the target shape starts entering).
- **High-reliability alternative for intricate flow diagrams:** Render each
  atomic lane or stage (box + icons + internal arrows) as a crisp 2x PNG via
  `gbrowser screenshot` and insert it as one image element per reveal beat — an
  image always fades uniformly as one single raster layer with zero connector
  desync.

## 4. Element Stack Order (Z-Order) Matches Reveal Order

Google Vids reads `pageElements` order when assigning default timeline tracks.

- Put **static slide chrome** (title, subtitle, persistent background artwork)
  first in the stack (`[0]`, `[1]`).
- Order **revealed groups** strictly in narrative reveal order (`[2]` Beat 1,
  `[3]` Beat 2, `[4]` Beat 3, `[5]` Takeaway banner) — never reverse order or
  middle-before-left order.
- Name synthetic object IDs predictably when building decks via `gslides mutate
  batch` (for example, `s04_beat1_card1`, `s04_beat2_card2`, `s04_beat3_card3`,
  `s04_beat4_banner`) so audits and Vids specs map 1:1.

## 5. Layout Clearance for Takeaway Banners

- Place full-width takeaway banners cleanly **below** cards or diagrams with at
  least `12–16 pt` vertical whitespace clearance.
- Avoid overlapping a takeaway banner across the bottom of card boxes: during
  any opacity fade-in, the card borders beneath the banner bleed visibly through
  the semi-transparent blue fill.

## 6. Consecutive Slides Sharing the Same Title

- When Slide N and Slide N+1 share the exact same title/subtitle (for example,
  an overview illustration followed by a 3-card breakdown), Google Vids's
  conversion agent often drops the scene transition to a `0.0s` hard cut.
- Either differentiate the subtitle to signal progression (for example,
  `"Overview"` → `"Breakdown"`) or explicitly call out the pair in the Vids
  animation prompt so both scenes get a `0.45s Dissolve` and immediate Beat 1
  entry (`0.0s–0.2s`) with zero blank-white flash.

## 7. Speaker-Note Beat Alignment

- Check every slide's speaker notes against its visual beats:
  - Avoid **long narration preambles (> 4–5s)** before Beat 1 appears on an
    otherwise empty canvas. Either start Beat 1 immediately at `0.0s` or add an
    intro visual anchor.
  - Ensure **every visual reveal beat has a clear verbal cue** (`"First..."`,
    `"Next..."`, `"Finally..."`, `"In contrast..."`) so Vids track timing locks
    cleanly onto spoken transitions.
  - Avoid **10–20s completely static slides**: on hero/metaphor illustration
    slides, either keep narration tight (<= 10s) or split the graphic into 2
    subtle visual layers if the narration develops two distinct ideas.

## 8. Visual Verification After Any Slides Edit

After modifying a deck with `gslides mutate batch`, export thumbnails or PDF
and inspect every touched slide visually (`read_file`) to confirm zero clipping,
overflow, or z-order regressions before converting to Google Vids.
