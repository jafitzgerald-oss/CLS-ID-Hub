---
trigger: always_on
description: "Prevent generic AI UI and copy patterns using a clean enterprise reference style."
---

# Anti-AI-Slop UI & Copy Rules (Enterprise Reference)

Follow these rules whenever creating or editing UI layouts, components, or interface copy across all apps (HTML, CSS, SCSS, JavaScript, TypeScript, JSX, TSX, Vue, Svelte, and UI plans). Model visual restraint after clean enterprise cloud UIs: neutral light surfaces, crisp hairline borders, clear typographic hierarchy, and restrained accent usage.

1. **No decorative side stripes on cards:** Do not add a thick colored border or stripe along one edge of cards just to make them look designed. Reserve colored edges strictly for real status alerts, errors, or items requiring user action.
   - *Avoid:* `<div className="border-l-4 border-indigo-500 p-4 rounded-lg">` or `.card { border-left: 4px solid #6366f1; }` for ordinary content cards.
   - *Prefer:* `<article className="p-5 bg-white border border-slate-200 rounded-lg">` or `.gcp-card { background: #ffffff; border: 1px solid #dadce0; border-radius: 8px; padding: 1.25rem; }`

2. **Avoid nested boxes and box spam:** Do not wrap every section, stat, list item, or tip in a border or nested container. Use whitespace, section spacing, and typography scale to group content first. Add borders only where functional separation is needed (such as inputs, active tabs, or tables).
   - *Avoid:* `<section className="p-6 border rounded-xl"><div className="p-4 border rounded-lg"><p className="p-2 border rounded">...</p></div></section>`
   - *Prefer:* `<section className="py-10 space-y-6"><h2 className="text-xl font-medium text-slate-900">Active clusters</h2><div className="divide-y divide-slate-200 border-t border-b border-slate-200">...</div></section>`

3. **No colored italic serif accent words:** Do not mix a bold sans-serif heading with a colored italic serif word for fake "editorial polish." Keep heading typography consistent.
   - *Avoid:* `<h1 className="font-sans font-bold">Ship faster with <span className="font-serif italic text-violet-600">clarity</span></h1>`
   - *Prefer:* `<h1 className="font-sans font-medium tracking-tight text-slate-900">Deploy services with predictable infrastructure</h1>`

4. **No decorative eyebrow labels above headings:** Do not place tiny uppercase labels or category/index tags (such as "01 / OVERVIEW") above every heading unless they carry essential, filterable, or time-sensitive data that belongs in the heading itself.
   - *Avoid:* `<span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">01 / OVERVIEW</span><h2>Overview</h2>`
   - *Prefer:* `<h2 className="text-xl font-medium text-slate-900">Compute quotas</h2>`

5. **No meaningless badges or pulsing dots:** Do not add "NEW", "BETA", "AI", or "LIVE" pills or glowing/pulsing status dots unless they represent a real, live system state or a rule that changes what the user can do. Keep status colors and primary CTA colors consistent.
   - *Avoid:* `<span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-2 py-0.5 text-xs text-purple-700"><span className="h-1.5 w-1.5 rounded-full bg-purple-500 animate-ping" />AI</span>`
   - *Prefer:* `<button type="button" className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Create instance</button>` and `<span className="inline-flex items-center gap-1.5 text-xs text-slate-700"><span className="h-2 w-2 rounded-full bg-emerald-600" />Healthy</span>` only when backed by live health/state data.

6. **No monospace UI chrome outside code/data:** Do not use monospace fonts for buttons, labels, tags, or general UI text. Use monospace only for code snippets, technical identifiers/keys, tabular numeric data, or copyable values.
   - *Avoid:* `<button className="font-mono text-xs uppercase">Create instance</button>` or `.nav-label { font-family: monospace; }`
   - *Prefer:* `<button className="font-sans text-sm font-medium">Create instance</button>` and `<code className="font-mono text-xs tabular-nums">us-central1-a</code>` or `.metric-num { font-variant-numeric: tabular-nums; }`

7. **Use digits, not spelled-out numbers:** In UI labels, buttons, headings, and counts, write numerals (`3`, `14`, `2 days`) rather than spelled-out words (`three`, `fourteen`) so users can scan quickly.
   - *Avoid:* `<span>Three open tickets</span>` or `<span>Due in five days</span>`
   - *Prefer:* `<span>3 open tickets</span>` or `<span>Due in 5 days</span>`

8. **Write action-oriented headings and plain copy:** Avoid vague hype slogans ("elevate", "unlock", "supercharge") and long noun-stack titles. Lead with clear outcomes or verbs and plain, direct descriptions.
   - *Avoid:* `<h2>Unlock Seamless Team Alignment</h2><p>Supercharge your workspace velocity today.</p>`
   - *Prefer:* `<h2>Configure firewall rules and IP ranges</h2><p>Control inbound and outbound traffic for instances in this network.</p>`

9. **No placeholder/meta clutter:** Do not invent fake metrics, testimonials, or unrequested filler sections, and do not leave placeholder text or implementation notes in user-facing UI.
   - *Avoid:* Hardcoding `"99.9% uptime"` or `"Sarah K., VP of Growth"` or leaving `TODO:` / `"Lorem ipsum"` strings in templates.
   - *Prefer:* Bind real props/state or render an empty/loading state until real data arrives.

10. **No light grey fills or muted grey text; enforce WCAG AAA / AA contrast (CLS ID Hub & generated Sheets/Docs):** Never use washed-out light grey surfaces (`#f8f9fc`, `#eff2f7`, `#f1f3f4`, `#e6eaf0`) or muted grey text (`#5f6368`, `#80868b`, `#9aa0a6`, `text-slate-400`/`text-slate-500`) in CLS ID Hub UI, Google Sheets, or generated review artifacts. Every text-on-background color pair must meet **WCAG AAA (>= 7.0:1)** wherever possible and never drop below **WCAG AA (>= 4.5:1)** for normal text.
    - *Avoid:* Light grey alternating table rows (`#f8f9fc`), grey status pills (`#eff2f7` with `#5f6368` text), or muted grey captions/labels (`#80868b` on `#ffffff` = 3.6:1, fails AA).
    - *Prefer:* Pure white (`#ffffff`) table/card surfaces, deep obsidian ink (`#1f1f24`, 16.4:1 AAA), deep Google Cloud navy for secondary metadata (`#162d6b`, 13.0:1 AAA), deep Google Cloud primary blue for headers and links (`#1a43b8`, 8.3:1 AAA with `#ffffff`), clean blue-slate borders (`#b8cce8`) with `#1a43b8` section dividers, and AAA-verified tonal pills:
      - Critical / P0: `#8c1414` on `#fde8e8` (8.0:1 AAA)
      - Warning / P1 / Needs check: `#6b3400` on `#fef3c7` (8.9:1 AAA)
      - Info / P2 / In progress: `#122c7a` on `#dbeafe` (10.3:1 AAA)
      - Success / Images / Resolved: `#0b5225` on `#dcfce7` (8.5:1 AAA)
      - Writing: `#173da6` on `#e8f0fe` (8.1:1 AAA)
      - Component: `#4c1d95` on `#f3e8ff` (9.3:1 AAA)
      - Technical: `#0f4c45` on `#ccfbf1` (8.7:1 AAA)
      - Open action: `#7c2d12` on `#fff3e0` (8.5:1 AAA)
      - Next revision / Not an issue: `#1e1b4b` on `#e0e7ff` (13.0:1 AAA)

11. **Honest hover affordances (interactive vs. static cards):** Never add hover border highlights, lifts, or pointer cursors to static, non-interactive cards (such as `Before you begin` concept cards or informational summary pills). Conversely, every clickable disclosure card (such as an expandable FAQ card) must make 100% of its collapsed surface clickable edge-to-edge (no dead outer padding ring) with a clear, restrained hover state (crisp blue `1px` border, subtle shadow, and blue interactive icon/title on a clean white/card surface with no washed-out background fill or vertical jump).
