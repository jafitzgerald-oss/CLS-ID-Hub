(() => {
  "use strict";

  const SOURCE_LABELS = {
    existing: "Existing",
    rise: "Articulate Rise",
    gm3: "GM3 Wiz",
  };

  const CATEGORIES = [
    {
      id: "cat-structure",
      title: "1. Page Structure & Lesson Framing",
      subtitle: "Core structural blocks that open, pace, and wrap up a lesson.",
      items: [
        {
          id: "hero-overview",
          name: "Lesson Hero & Overview",
          sources: ["existing"],
          interactive: false,
          what: "Displays the lesson title and a short 1–2 sentence lead summarizing why the topic matters.",
          when: "Use once at the very top of every lesson before diving into concepts or scenarios.",
          limits: "Keep <h1> concise (<= 60 chars) with no scenario or company names and no .track-tag eyebrow above it. Requires a page-unique data-stage-image asset. Inside .lesson-overview-narrative, omit <ul>/<ol> lists and low-level <code> signatures, API hostnames, or wire headers. Google Docs sync mirrors <p> wording and paragraph splits, but not heading or list insertions.",
          keywords: "title header intro lead overview",
          html: `
            <h3 class="demo-hero-title">Enforcing least privilege for cloud workloads</h3>
            <p class="demo-hero-lead">
              Broad service permissions simplify prototypes but turn minor configuration errors into cluster-wide incidents. In this lesson, you scope workload identities, restrict API actions, and audit access decisions.
            </p>
          `,
        },
        {
          id: "opening-scenario-hook",
          name: "Opening Scenario Hook Card",
          sources: ["existing"],
          interactive: false,
          what: "Pairs a brief real-world situation with a concrete artifact card to anchor abstract technical rules.",
          when: "Use right after the overview when a short story or incident helps learners see the stakes immediately.",
          limits: "Narrative <p> paragraphs sync with Google Docs, but the artifact/receipt rows use custom <div> markup and cannot be added or deleted from Markdown bullets. Avoid nesting other Stage-registered components inside the card.",
          keywords: "story hook scenario receipt context card",
          html: `
            <div class="demo-scenario-hook">
              <div>
                <p class="demo-scenario-kicker">Scenario overview</p>
                <h4 class="demo-scenario-headline">One overly broad role. Five exposed buckets.</h4>
                <p class="demo-muted" style="margin:0;">
                  A reporting service only needs read access to daily invoice files, yet its service account inherits project-wide storage admin rights—allowing a single misconfigured script to overwrite archive data.
                </p>
              </div>
              <div class="demo-scenario-artifact">
                <div class="demo-receipt-row"><span>Workload</span><strong>billing-report-job</strong></div>
                <div class="demo-receipt-row"><span>Assigned role</span><span class="demo-mono">Storage Admin</span></div>
                <div class="demo-receipt-row"><span>Needed scope</span><span class="demo-mono">Object Viewer (1 bucket)</span></div>
                <div class="demo-receipt-row"><span>Risk level</span><strong style="color:var(--cat-red);">High</strong></div>
              </div>
            </div>
          `,
        },
        {
          id: "learning-objectives",
          name: "Learning Objectives Card",
          sources: ["existing"],
          interactive: true,
          hint: "Click header to collapse or expand",
          what: "Collapsible card (open by default) showing numbered, action-oriented outcomes for the lesson.",
          when: "Use near the top of a lesson so learners immediately know what skills they will gain.",
          limits: "Render at most 1 per lesson, with plain integers (1, 2, 3...) in .objective-num. Keep each .objective-text <= 26 words and free of low-level <code> signatures, API hostnames, or wire headers. Because objectives use <div class=\"objective-card\"> instead of <li>, Google Docs sync edits wording in place but cannot auto-add or auto-delete objectives.",
          keywords: "objectives outcomes goals collapsible details",
          html: `
            <details class="demo-details" open>
              <summary>
                <span>Learning objectives</span>
                <span class="demo-muted" style="font-size:13px;">4 objectives ▾</span>
              </summary>
              <div class="demo-details-body">
                <div class="demo-obj-list">
                  <div class="demo-obj-item"><span class="demo-num-dot dot-blue">1</span><span>Assign dedicated service accounts to individual workloads.</span></div>
                  <div class="demo-obj-item"><span class="demo-num-dot dot-green">2</span><span>Replace primitive project roles with predefined least-privilege roles.</span></div>
                  <div class="demo-obj-item"><span class="demo-num-dot dot-yellow">3</span><span>Scope data access using resource-level IAM conditions.</span></div>
                  <div class="demo-obj-item"><span class="demo-num-dot dot-red">4</span><span>Audit unused permissions using IAM Recommender.</span></div>
                </div>
              </div>
            </details>
          `,
        },
        {
          id: "prerequisites-card",
          name: "Prerequisites Card",
          sources: ["existing"],
          interactive: true,
          hint: "Defaults closed — click header to open",
          what: "Collapsible card (closed by default) listing external concepts and links to review before starting.",
          when: "Use only for external prerequisite knowledge not taught inside the current lesson.",
          limits: "Reserve strictly for external prerequisites not taught inside the current lesson (omit if none apply); the verifier rejects item titles that overlap lesson section headings. Uses .principles-list > .principle-item (<div> elements), so Google Docs sync cannot auto-add or auto-delete items.",
          keywords: "prerequisites before you begin collapsible foundation",
          html: `
            <details class="demo-details">
              <summary>
                <span>To know before you begin</span>
                <span class="demo-muted" style="font-size:13px;">2 concepts ▾</span>
              </summary>
              <div class="demo-details-body demo-stack">
                <div>
                  <strong>1. Resource Hierarchy</strong>
                  <p class="demo-muted" style="margin:2px 0 0;">IAM policies inherit downward from organizations to folders, projects, and individual resources.</p>
                </div>
                <div>
                  <strong>2. Short-Lived Credentials</strong>
                  <p class="demo-muted" style="margin:2px 0 0;">Workload identity tokens expire automatically, avoiding static private key files.</p>
                </div>
              </div>
            </details>
          `,
        },
        {
          id: "summary-takeaways",
          name: "Summary & Key Takeaways",
          sources: ["existing"],
          interactive: false,
          what: "End-of-lesson recap container highlighting core principles in scannable summary tiles.",
          when: "Use at the close of a lesson to reinforce the 3–5 main ideas learners should remember.",
          limits: "Expects <h2>, lead <p> prose, and .summary-pill-item cards (.summary-check-icon + .summary-pill-text > strong + span); any count of pills is allowed. Multiple <p> tags work in Reader Mode, but <h3> inside .summary-card has no built-in CSS styling. Stage Mode projects only the takeaway pills (not summary paragraphs or <h3>). Google Docs sync skips inserting ### headings and cannot auto-add, delete, or rename pill titles because pills use <div> elements instead of <li> (and Markdown bold titles include a trailing colon).",
          keywords: "summary takeaways recap conclusion pills",
          html: `
            <div class="demo-summary-card">
              <h4 style="margin:0 0 12px; font-family:var(--font-display);">Key takeaways</h4>
              <div class="demo-grid-3">
                <div class="demo-summary-pill"><strong>Separate identities</strong>Give each workload its own identity so blast radius stays contained.</div>
                <div class="demo-summary-pill"><strong>Enforce at boundaries</strong>Validate permissions at both the gateway and the data store.</div>
                <div class="demo-summary-pill"><strong>Review continuously</strong>Use automated recommendations to remove unused permissions.</div>
              </div>
            </div>
          `,
        },
        {
          id: "divider-continue-gate",
          name: "Section Divider & Continue Gate",
          sources: ["rise", "gm3"],
          interactive: true,
          hint: "Click Continue to reveal the next block",
          what: "Separates major ideas with a clean visual divider and an optional pacing button that unlocks the next section.",
          when: "Use when you want learners to pause, finish an interactive exercise, or pace through dense material.",
          keywords: "divider separator spacer continue button pacing gate",
          html: `
            <div class="demo-divider-line"><span>Next topic</span></div>
            <div class="demo-continue-gate">
              <button class="m3-btn m3-btn--filled" type="button" data-action="continue-gate">Continue to next section</button>
              <div class="demo-continue-revealed hidden" data-continue-target>
                <strong>Unlocked:</strong> The next section appears smoothly once the learner clicks Continue.
              </div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-text-callouts",
      title: "2. Text, Callouts & Emphasis",
      subtitle: "Components for spotlighting key ideas, definitions, quotes, warnings, and notifications.",
      items: [
        {
          id: "glossary-citations",
          name: "Inline Glossary Tooltips & Citations",
          sources: ["existing"],
          interactive: true,
          hint: "Hover the underlined term or click [1]",
          what: "Provides quick hover definitions for technical terms and clickable superscript footnotes for primary sources.",
          when: "Use inside body paragraphs when introducing specialized terms or citing verifiable technical facts.",
          limits: "Every inline #cite_ref-N must pair 1-to-1 with #cite_note-N in #references. Paragraphs containing .glossary-term / .glossary-card spans cannot use Google Docs block-replace (formatting or tag-crossing edits skip safely), and hidden .glossary-card tooltip text does not auto-sync from Markdown.",
          keywords: "glossary tooltip hover footnote citation reference popover",
          html: `
            <p style="margin:0;">
              A workload authenticates using
              <span class="demo-glossary-term" tabindex="0">
                short-lived tokens
                <span class="demo-glossary-popover"><strong>Short-lived token:</strong> A temporary credential that expires automatically after a brief window, limiting exposure if intercepted.</span>
              </span>
              instead of static keys, reducing credential rotation overhead
              <button class="demo-cite-btn" type="button" data-action="toggle-cite">[1]</button>.
            </p>
            <div class="demo-cite-box hidden" data-cite-box>
              <strong>[1] Cloud IAM Documentation</strong> — Short-lived credentials default to a 1-hour lifetime and eliminate downloaded key files.
            </div>
          `,
        },
        {
          id: "statement-block",
          name: "Statement Block",
          sources: ["rise"],
          interactive: false,
          what: "Emphasizes a single high-impact rule or takeaway using clean borders and larger display typography.",
          when: "Use sparingly to punctuate a section with a memorable mental model or guiding principle.",
          keywords: "statement highlight emphasis callout takeaway",
          html: `
            <div class="demo-statement">
              <p>Identity determines who is calling; authorization determines what they are allowed to change.</p>
            </div>
          `,
        },
        {
          id: "quote-carousel",
          name: "Pull Quote & Quote Carousel",
          sources: ["rise"],
          interactive: true,
          hint: "Click Next quote to cycle items",
          what: "Spotlights an expert insight or stakeholder quote, with optional controls to cycle through multiple perspectives.",
          when: "Use for practitioner perspectives, customer voice, or contrasting viewpoints from different roles.",
          keywords: "quote testimonial carousel pull quote attribution",
          html: `
            <div class="demo-quote-card" data-quote-carousel>
              <p class="demo-quote-text" data-quote-text>&ldquo;Default-deny network policies take ten minutes to configure and prevent weeks of incident cleanup.&rdquo;</p>
              <div class="demo-row" style="justify-content:space-between;">
                <span class="demo-quote-author" data-quote-author>— Principal Cloud Security Engineer</span>
                <div class="demo-row">
                  <button class="cat-btn" type="button" data-quote-nav="-1">Prev</button>
                  <span class="demo-muted" data-quote-idx>1 / 3</span>
                  <button class="cat-btn" type="button" data-quote-nav="1">Next</button>
                </div>
              </div>
            </div>
          `,
        },
        {
          id: "admonition-boxes",
          name: "Admonition Callout Boxes",
          sources: ["existing"],
          interactive: false,
          what: "Color-coded callout boxes (Note, Security, Warning, Tip) that visually separate important sidebars from prose.",
          when: "Use selectively for architectural nuances, security guardrails, production pitfalls, or practical tips.",
          limits: "Bodies over 60 words must wrap the core 1–2 Stage sentences in <span class=\"stage-excerpt\">. Omit parenthetical CSS class names from .admonition-title. Once a <span class=\"stage-excerpt\"> is present, Google Docs sync skips block-replace and formatting changes on that block (plain in-place wording edits still sync).",
          keywords: "admonition callout note warning security tip alert box",
          html: `
            <div class="demo-grid-2">
              <div class="demo-admonition">
                <div><div class="demo-admonition-title">Note</div>IAM policy changes typically propagate across regions within two minutes.</div>
              </div>
              <div class="demo-admonition demo-admonition--security">
                <div><div class="demo-admonition-title">Security guardrail</div>Never embed service account keys in container images or source repositories.</div>
              </div>
              <div class="demo-admonition demo-admonition--warning">
                <div><div class="demo-admonition-title">Warning</div>Removing a deny rule affects every workload inheriting that folder policy.</div>
              </div>
              <div class="demo-admonition demo-admonition--tip">
                <div><div class="demo-admonition-title">Tip</div>Test new access policies in dry-run audit mode before enforcing them.</div>
              </div>
            </div>
          `,
        },
        {
          id: "pro-tip-card",
          name: "Inline Pro Tip Card",
          sources: ["existing"],
          interactive: false,
          what: "Displays an attributed field insight from a named subject-matter expert alongside their role.",
          when: "Use only when a real SME provides a specific operational tip or gotcha (otherwise use a Tip callout).",
          limits: "Add only when a real SME contributes an attributed tip; never use Unsplash or placeholder avatars (requires a local headshot in reference-assets/). Wrap the 1–2 sentence Stage takeaway in <span class=\"stage-excerpt\">. Uses custom <div> markup, so adding or deleting Pro Tip cards does not auto-sync from Google Docs.",
          keywords: "pro tip sme expert advice attribution",
          html: `
            <div class="demo-protip">
              <span class="demo-avatar" aria-hidden="true">AL</span>
              <div>
                <div class="demo-row" style="gap:8px; margin-bottom:4px;">
                  <strong>Alex Lin</strong>
                  <span class="demo-muted" style="font-size:12.5px;">Cloud Security Architect</span>
                </div>
                <p style="margin:0; font-size:14px;">
                  Start permission reviews by exporting 90 days of audit logs. Removing unused write roles usually shrinks blast radius by more than half with zero service disruption.
                </p>
              </div>
            </div>
          `,
        },
        {
          id: "dual-layer-prose",
          name: "Dual-Layer Prose & Presenter Split",
          sources: ["existing"],
          interactive: false,
          what: "Pairs complete on-demand reading prose with a distilled bulleted slide card for live instruction.",
          when: "Use when a section needs rich narrative explanation for self-paced readers and concise bullets for presenters.",
          limits: "Must use <div> (never <aside>) for .prose-stage-card so the single-<aside> sidebar check passes. Keep .prose-stage-card to 2–4 concise bullets (<= 45 words total) with no eyebrow labels. Google Docs edits to .prose-reader-body <p> paragraphs sync cleanly, but derived .prose-stage-card bullets must be updated separately in HTML.",
          keywords: "prose slide split presenter stage instructor dual layer",
          html: `
            <div class="demo-prose-split">
              <div class="demo-prose-pane">
                <div class="demo-pane-eyebrow">On-demand reader prose</div>
                <p style="margin:0; font-size:14px;">
                  Separating read-only analysis workloads from write-capable execution workloads ensures that a compromised input parser cannot directly trigger billing or fulfillment changes.
                </p>
              </div>
              <div class="demo-prose-pane demo-prose-pane--slide">
                <div class="demo-pane-eyebrow">Presenter slide summary</div>
                <strong style="display:block; margin-bottom:6px; font-family:var(--font-display);">Split read and write workloads</strong>
                <ul style="margin:0; padding-left:18px; font-size:13.5px;">
                  <li>Isolate untrusted input parsing</li>
                  <li>Require separate identity for writes</li>
                  <li>Contain blast radius automatically</li>
                </ul>
              </div>
            </div>
          `,
        },
        {
          id: "references-footnotes",
          name: "Verifiable References & Footnotes",
          sources: ["existing"],
          interactive: false,
          what: "Lists numbered primary documentation sources with badges, links, and short supporting quotes.",
          when: "Use at the bottom of technical lessons so claims and limits can be verified quickly.",
          limits: "Every #cite_note-N must pair 1-to-1 with an inline #cite_ref-N, include a .reference-quote verbatim excerpt, include an external https:// link, and be linked from the TOC (#references). Because each <li> contains nested styled <span> elements, Google Docs sync skips block-replace and structural item edits here.",
          keywords: "references citations footnotes bibliography sources",
          html: `
            <ol class="demo-ref-list">
              <li>
                <span class="demo-ref-source">Cloud Docs</span>
                <strong>IAM Best Practices:</strong> Grant roles at the narrowest resource scope possible.
                <span class="demo-muted">&ldquo;Apply the principle of least privilege by granting only the access required.&rdquo;</span>
              </li>
              <li>
                <span class="demo-ref-source">Architecture Center</span>
                <strong>Workload Identity Federation:</strong> Exchange external tokens for short-lived Google Cloud credentials.
              </li>
            </ol>
          `,
        },
        {
          id: "banners-snackbars",
          name: "Banners & Snackbars",
          sources: ["gm3"],
          interactive: true,
          hint: "Click Show snackbar to trigger the toast",
          what: "Combines a persistent inline page banner for important notices with a brief floating snackbar for action feedback.",
          when: "Use banners for page-wide notices (e.g., preview API status) and snackbars to confirm user interactions.",
          keywords: "banner alert snackbar toast notification feedback",
          html: `
            <div class="demo-stack">
              <div class="demo-banner">
                <span><strong>Preview notice:</strong> Policy dry-run mode requires audit logging enabled on the target project.</span>
                <button class="m3-btn m3-btn--text" type="button" data-action="trigger-snackbar" data-msg="Audit log requirement noted.">Got it</button>
              </div>
              <div class="demo-row">
                <button class="m3-btn m3-btn--tonal" type="button" data-action="trigger-snackbar" data-msg="Sample configuration copied to clipboard.">Show snackbar feedback</button>
              </div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-lists-tables",
      title: "3. Lists, Comparisons & Tables",
      subtitle: "Structured layouts for organizing facts, checklists, properties, and side-by-side trade-offs.",
      items: [
        {
          id: "topic-breakdown-list",
          name: "Topic Breakdown List",
          sources: ["existing"],
          interactive: false,
          what: "Stacks numbered concept cards containing a title, 1-sentence lead, and labeled supporting bullets.",
          when: "Use for 3–5 multi-part concepts that are too detailed for plain bullets and need clear visual chunking.",
          limits: "Keep p.topic-breakdown-lead to 1 sentence (or wrap the Stage sentence in <span class=\"stage-excerpt\">). Bullets in .topic-breakdown-bullets over 40 words must start with <strong>Short Label:</strong> so Stage Mode strips trailing detail. Google Docs sync mirrors <li> edits inside existing items, but adding or removing whole numbered topic cards (<div> + <h4>) requires HTML edits.",
          keywords: "topic breakdown numbered list concept cards",
          html: `
            <div class="demo-stack">
              <div class="demo-topic-item">
                <h4>1. Preventive controls</h4>
                <p class="demo-muted" style="margin:0;">Stop unauthorized requests before they reach backend systems.</p>
                <ul>
                  <li><strong>IAM allowlists:</strong> Restrict which services can invoke sensitive APIs.</li>
                  <li><strong>Schema validation:</strong> Reject malformed arguments at the gateway.</li>
                </ul>
              </div>
              <div class="demo-topic-item">
                <h4>2. Detective controls</h4>
                <p class="demo-muted" style="margin:0;">Surface anomalies and preserve forensic evidence after execution.</p>
                <ul>
                  <li><strong>Audit trails:</strong> Record caller identity, timestamp, and target resource.</li>
                  <li><strong>Policy alerts:</strong> Flag unexpected spikes in denied calls.</li>
                </ul>
              </div>
            </div>
          `,
        },
        {
          id: "reference-card-stack",
          name: "Reference Card Stack",
          sources: ["existing"],
          interactive: false,
          what: "Developer-docs style bordered card organizing structured key-value properties or service attributes.",
          when: "Use for API parameters, configuration fields, or structured capability summaries.",
          limits: "Start .gdoc-ref-card-top directly with .gdoc-ref-title-row > <h3 class=\"gdoc-ref-title\"> and <p class=\"gdoc-ref-desc\"> (no .gdoc-ref-eyebrow or floating API badges). Property tables and sub-items use custom nested markup, so Google Docs sync handles simple in-place wording edits but not adding or deleting property rows or cards.",
          keywords: "reference card stack properties specs key value developer docs",
          html: `
            <div class="demo-ref-card">
              <div class="demo-ref-card-head">Cloud KMS Key Rotation Settings</div>
              <div class="demo-ref-row"><strong>Rotation period</strong><span>90 days (recommended baseline for production keys)</span></div>
              <div class="demo-ref-row"><strong>Protection level</strong><span>Software or Hardware Security Module (HSM)</span></div>
              <div class="demo-ref-row"><strong>Destruction window</strong><span>24 hours minimum before permanent key removal</span></div>
            </div>
          `,
        },
        {
          id: "comparison-boards",
          name: "2-Column & 3-Column Comparison Boards",
          sources: ["existing"],
          interactive: true,
          hint: "Switch between 2-column and 3-column layouts",
          what: "Color-coded side-by-side cards contrasting two or three architectural options across matching dimensions.",
          when: "Use when helping learners compare genuine alternatives (such as deployment models or enforcement modes).",
          limits: "Hard CSS subgrid cap of 2 or 3 option columns (.card-col-1 to .card-col-3) and at most 9 dimension rows (10 children per column including header; row 10+ breaks grid alignment). Card headers must contain only <h3 class=\"product-comp-title\"> (no eyebrows or code badges). Uses <div> cells rather than <table>/<li>, so structural row or column edits do not auto-sync from Google Docs.",
          keywords: "comparison board 2-column 3-column cards versus trade-offs",
          html: `
            <div class="demo-stack" data-comp-demo>
              <div class="demo-row">
                <div class="m3-segmented" role="group" aria-label="Comparison column count">
                  <button class="m3-seg-btn is-selected" type="button" data-comp-cols="2">2-column view</button>
                  <button class="m3-seg-btn" type="button" data-comp-cols="3">3-column view</button>
                </div>
              </div>
              <div class="demo-comp-grid" data-comp-grid>
                <div class="demo-comp-col">
                  <div class="demo-comp-col-head demo-comp-col-head--blue">Static Rules</div>
                  <div class="demo-comp-col-body">
                    <ul>
                      <li><strong>Speed:</strong> Sub-millisecond checks</li>
                      <li><strong>Best for:</strong> Known IDs and exact paths</li>
                    </ul>
                  </div>
                </div>
                <div class="demo-comp-col">
                  <div class="demo-comp-col-head demo-comp-col-head--green">Policy Engine</div>
                  <div class="demo-comp-col-body">
                    <ul>
                      <li><strong>Speed:</strong> Low latency evaluation</li>
                      <li><strong>Best for:</strong> Context and role-based limits</li>
                    </ul>
                  </div>
                </div>
                <div class="demo-comp-col hidden" data-comp-third>
                  <div class="demo-comp-col-head demo-comp-col-head--yellow">Human Approval</div>
                  <div class="demo-comp-col-body">
                    <ul>
                      <li><strong>Speed:</strong> Asynchronous review</li>
                      <li><strong>Best for:</strong> High-value irreversible actions</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          `,
        },
        {
          id: "reference-table",
          name: "Structured Reference Table",
          sources: ["existing", "gm3"],
          interactive: false,
          what: "Clean multi-column data table with clear headers for scanning specs, limits, or matrices side by side.",
          when: "Use when comparing 4+ rows across 3+ consistent attributes where fast lookup matters.",
          limits: "Must use <table class=\"google-table\"> inside .comparison-table-wrapper (never table.comparison-table). Google Docs sync supports 1:1 in-place wording edits inside existing table cells, but adding, deleting, or restructuring rows and columns is skipped and must be updated in HTML.",
          keywords: "table data table matrix reference grid columns",
          html: `
            <div class="demo-table-wrap">
              <table class="demo-table">
                <thead>
                  <tr><th>Control Layer</th><th>Primary Focus</th><th>Enforcement Timing</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>Gateway</strong></td><td>Identity &amp; tool allowlist</td><td>Before tool execution</td></tr>
                  <tr><td><strong>Content Filter</strong></td><td>Prompt &amp; payload inspection</td><td>Request and response</td></tr>
                  <tr><td><strong>Data Store</strong></td><td>Row-level access scope</td><td>During query execution</td></tr>
                </tbody>
              </table>
            </div>
          `,
        },
        {
          id: "checklist-cards",
          name: "Interactive Checklist Cards",
          sources: ["existing", "rise"],
          interactive: true,
          hint: "Check items to update completion progress",
          what: "Actionable checkable items that let learners track readiness tasks or audit steps directly on the page.",
          when: "Use for deployment readiness checks, security review steps, or hands-on verification lists.",
          limits: "Budget at most 1 checklist stack per lesson. Format each <li> inside ul.checklist-mitigation-list with a leading <strong>Action heading</strong> (no trailing colon) plus a separate <p class=\"checklist-bullet-detail\"> (hidden on Stage). Because each <li> wraps nested classed <p> elements, Google Docs sync skips block-replace and structural item changes.",
          keywords: "checklist checkbox list readiness audit tasks",
          html: `
            <div class="demo-stack" data-checklist-demo>
              <div class="demo-row" style="justify-content:space-between;">
                <strong style="font-family:var(--font-display);">Pre-deployment readiness</strong>
                <span class="src-badge src-badge--existing" data-checklist-status>1 of 3 completed</span>
              </div>
              <label class="demo-check-item is-checked">
                <input type="checkbox" checked data-checklist-box />
                <span><strong>Enable audit logs</strong> — Verify data access logs capture caller identity.</span>
              </label>
              <label class="demo-check-item">
                <input type="checkbox" data-checklist-box />
                <span><strong>Scope service account</strong> — Remove broad Editor or Owner bindings.</span>
              </label>
              <label class="demo-check-item">
                <input type="checkbox" data-checklist-box />
                <span><strong>Run dry-run test</strong> — Confirm legitimate traffic passes before enforcing.</span>
              </label>
            </div>
          `,
        },
        {
          id: "gm3-structured-list",
          name: "Structured Lists (1-, 2-, and 3-Line)",
          sources: ["gm3"],
          interactive: false,
          what: "Material 3 list rows combining a leading icon/avatar, title, supporting copy, and trailing status.",
          when: "Use for resource inventories, policy summaries, or compact scannable directories.",
          keywords: "list item m3 gm3 directory rows supporting text",
          html: `
            <div class="demo-m3-list">
              <div class="demo-m3-list-item">
                <span class="demo-m3-list-icon">1</span>
                <div class="demo-m3-list-body">
                  <div class="demo-m3-list-title">Identity Gateway</div>
                  <div class="demo-m3-list-sub">Verifies OIDC tokens and maps caller claims to workload roles.</div>
                </div>
                <span class="demo-m3-list-meta">Required</span>
              </div>
              <div class="demo-m3-list-item">
                <span class="demo-m3-list-icon">2</span>
                <div class="demo-m3-list-body">
                  <div class="demo-m3-list-title">Payload Scanner</div>
                  <div class="demo-m3-list-sub">Detects sensitive fields and redacts PII before logging.</div>
                </div>
                <span class="demo-m3-list-meta">Active</span>
              </div>
            </div>
          `,
        },
        {
          id: "gm3-cards",
          name: "Material 3 Cards (Elevated, Filled, Outlined)",
          sources: ["gm3"],
          interactive: false,
          what: "Displays the three standard GM3 card surface styles used to group related content with clear hierarchy.",
          when: "Use Outlined for peer reference items, Filled for soft grouping, and Elevated for clickable feature tiles.",
          keywords: "card elevated filled outlined surface container gm3",
          html: `
            <div class="demo-grid-3">
              <div class="demo-m3-card demo-m3-card--elevated">
                <h4>Elevated card</h4>
                <p>Subtle shadow separates high-priority actions or featured tiles from the canvas.</p>
              </div>
              <div class="demo-m3-card demo-m3-card--filled">
                <h4>Filled card</h4>
                <p>Tonal surface groups related supporting notes without heavy borders.</p>
              </div>
              <div class="demo-m3-card demo-m3-card--outlined">
                <h4>Outlined card</h4>
                <p>Crisp 1px border keeps peer items structured and clean in dense layouts.</p>
              </div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-interactive-learning",
      title: "4. Interactive Learning Blocks",
      subtitle: "Click-to-reveal, flip, explore, and branch components popularized by Articulate Rise and modern courses.",
      items: [
        {
          id: "accordion",
          name: "Accordion (Multi-Item Expandable Stack)",
          sources: ["rise", "gm3"],
          interactive: true,
          hint: "Click any row to expand or collapse",
          what: "Stacks multiple expandable panels so learners can open one topic at a time without long page scrolling.",
          when: "Use for related sub-topics, troubleshooting steps, or multi-question FAQs.",
          keywords: "accordion expansion panel collapse expand stack disclosure",
          html: `
            <div class="demo-accordion" data-accordion>
              <div class="demo-acc-item is-open">
                <button class="demo-acc-trigger" type="button" aria-expanded="true">
                  <span>1. Authentication vs. authorization</span>
                  <span class="demo-acc-chevron">▾</span>
                </button>
                <div class="demo-acc-panel">Authentication confirms who is making the request; authorization verifies which specific actions they may perform.</div>
              </div>
              <div class="demo-acc-item">
                <button class="demo-acc-trigger" type="button" aria-expanded="false">
                  <span>2. Why avoid long-lived API keys?</span>
                  <span class="demo-acc-chevron">▾</span>
                </button>
                <div class="demo-acc-panel">Static keys rarely expire automatically and are easy to leak in logs, notebooks, or commit history.</div>
              </div>
              <div class="demo-acc-item">
                <button class="demo-acc-trigger" type="button" aria-expanded="false">
                  <span>3. When to apply deny policies</span>
                  <span class="demo-acc-chevron">▾</span>
                </button>
                <div class="demo-acc-panel">Use explicit deny rules for hard organizational guardrails that must override project-level grants.</div>
              </div>
            </div>
          `,
        },
        {
          id: "faq-card",
          name: "Question-First Collapsible FAQ Card",
          sources: ["existing"],
          interactive: true,
          hint: "Click the question to reveal the answer",
          what: "A standalone disclosure card that frames a common architectural question and reveals the answer on demand.",
          when: "Use inline right where learners naturally wonder about an edge case or common misconception.",
          limits: "Uses <p class=\"faq-q\"> and <details class=\"faq-disclosure\"> > <div class=\"faq-a\">; Stage Mode always splits into a 2-slide Question then Answer sequence. In-place wording edits sync when uniquely matched, but adding or deleting FAQ cards or restructuring multi-paragraph answers requires HTML edits.",
          keywords: "faq question answer disclosure collapsible",
          html: `
            <details class="demo-details">
              <summary>
                <span>FAQ: Does enabling dry-run mode block any live requests?</span>
                <span class="demo-muted" style="font-size:13px;">Show answer ▾</span>
              </summary>
              <div class="demo-details-body">
                No. Dry-run mode evaluates every request against the policy and logs what would have been denied while allowing all traffic to proceed normally.
              </div>
            </details>
          `,
        },
        {
          id: "horizontal-tabs",
          name: "Horizontal Tabbed Switcher",
          sources: ["existing", "rise", "gm3"],
          interactive: true,
          hint: "Click tabs to switch panels",
          what: "Organizes 2–5 sibling modes, environments, or perspectives into clickable tabs within one compact frame.",
          when: "Use when learners only need to read one option at a time (e.g., Dev vs. Staging vs. Production).",
          limits: "Best kept to 2–5 tabs; Stage Mode generates 1 slide per [role=\"tab\"] panel (requires >= 2 tabs). Standard <p> and <li> edits inside a panel can sync if text matches uniquely, but adding, removing, or renaming tab buttons requires HTML edits.",
          keywords: "tabs tabbed switcher panels primary secondary",
          html: `
            <div data-tabs>
              <div class="demo-tabs-bar" role="tablist">
                <button class="demo-tab-btn is-active" type="button" role="tab" data-tab="0" aria-selected="true">Audit mode</button>
                <button class="demo-tab-btn" type="button" role="tab" data-tab="1" aria-selected="false">Alert mode</button>
                <button class="demo-tab-btn" type="button" role="tab" data-tab="2" aria-selected="false">Enforce mode</button>
              </div>
              <div class="demo-tab-panel is-active" data-tab-panel="0">Records policy matches to Cloud Logging without interrupting callers—ideal during initial rollout.</div>
              <div class="demo-tab-panel" data-tab-panel="1">Logs matches and sends real-time notifications to security teams while traffic continues flowing.</div>
              <div class="demo-tab-panel" data-tab-panel="2">Actively blocks requests that violate the policy and returns an authorization error to the caller.</div>
            </div>
          `,
        },
        {
          id: "flashcards",
          name: "Flashcards (Flip Deck)",
          sources: ["rise"],
          interactive: true,
          hint: "Click any card to flip it over",
          what: "Two-sided interactive cards showing a term or prompt on the front and its definition or answer on the back.",
          when: "Use for vocabulary reinforcement, quick self-testing, or pairing short concepts with examples.",
          keywords: "flashcards flip cards terms definitions recall memory",
          html: `
            <div class="demo-flashcard-grid">
              <button class="demo-flashcard" type="button" data-action="flip-card">
                <div class="demo-flashcard-inner">
                  <div class="demo-flashcard-face demo-flashcard-front">
                    <span class="demo-flashcard-tag">Term · Click to flip</span>
                    <span class="demo-flashcard-term">Least Privilege</span>
                    <span class="demo-muted" style="font-size:12px;">Front</span>
                  </div>
                  <div class="demo-flashcard-face demo-flashcard-back">
                    <span class="demo-flashcard-tag">Definition</span>
                    <span class="demo-flashcard-def">Granting only the minimum permissions needed to complete a specific task.</span>
                    <span class="demo-muted" style="font-size:12px;">Click to flip back</span>
                  </div>
                </div>
              </button>
              <button class="demo-flashcard" type="button" data-action="flip-card">
                <div class="demo-flashcard-inner">
                  <div class="demo-flashcard-face demo-flashcard-front">
                    <span class="demo-flashcard-tag">Term · Click to flip</span>
                    <span class="demo-flashcard-term">Blast Radius</span>
                    <span class="demo-muted" style="font-size:12px;">Front</span>
                  </div>
                  <div class="demo-flashcard-face demo-flashcard-back">
                    <span class="demo-flashcard-tag">Definition</span>
                    <span class="demo-flashcard-def">The maximum set of systems or data affected if a single component is compromised.</span>
                    <span class="demo-muted" style="font-size:12px;">Click to flip back</span>
                  </div>
                </div>
              </button>
              <button class="demo-flashcard" type="button" data-action="flip-card">
                <div class="demo-flashcard-inner">
                  <div class="demo-flashcard-face demo-flashcard-front">
                    <span class="demo-flashcard-tag">Term · Click to flip</span>
                    <span class="demo-flashcard-term">Dry-Run Mode</span>
                    <span class="demo-muted" style="font-size:12px;">Front</span>
                  </div>
                  <div class="demo-flashcard-face demo-flashcard-back">
                    <span class="demo-flashcard-tag">Definition</span>
                    <span class="demo-flashcard-def">Evaluating a new rule in shadow mode to verify impact before blocking live traffic.</span>
                    <span class="demo-muted" style="font-size:12px;">Click to flip back</span>
                  </div>
                </div>
              </button>
            </div>
          `,
        },
        {
          id: "labeled-graphic",
          name: "Labeled Graphic (Interactive Hotspots)",
          sources: ["rise"],
          interactive: true,
          hint: "Click numbered pins 1, 2, or 3 on the diagram",
          what: "Places clickable numbered pins directly over a visual or architecture diagram to reveal focused callouts.",
          when: "Use to let learners explore parts of an architecture, UI screen, or workflow without cluttering the visual with walls of text.",
          keywords: "labeled graphic hotspots pins markers annotated image diagram",
          html: `
            <div data-hotspot-demo>
              <div class="demo-hotspot-stage">
                <svg class="demo-hotspot-diagram" viewBox="0 0 640 160" aria-label="Sample request architecture">
                  <rect x="20" y="45" width="140" height="70" rx="12" fill="var(--cat-surface)" stroke="var(--cat-border)" stroke-width="2" />
                  <text x="90" y="85" text-anchor="middle" fill="var(--cat-ink)" font-family="Google Sans, sans-serif" font-size="14" font-weight="600">Client App</text>
                  <line x1="160" y1="80" x2="250" y2="80" stroke="var(--cat-blue)" stroke-width="2.5" stroke-dasharray="5 4" />
                  <rect x="250" y="45" width="140" height="70" rx="12" fill="var(--cat-surface)" stroke="var(--cat-blue)" stroke-width="2" />
                  <text x="320" y="85" text-anchor="middle" fill="var(--cat-ink)" font-family="Google Sans, sans-serif" font-size="14" font-weight="600">Policy Gateway</text>
                  <line x1="390" y1="80" x2="480" y2="80" stroke="var(--cat-green)" stroke-width="2.5" />
                  <rect x="480" y="45" width="140" height="70" rx="12" fill="var(--cat-surface)" stroke="var(--cat-green)" stroke-width="2" />
                  <text x="550" y="85" text-anchor="middle" fill="var(--cat-ink)" font-family="Google Sans, sans-serif" font-size="14" font-weight="600">Data Service</text>
                </svg>
                <button class="demo-hotspot-pin is-active" type="button" style="left:16%; top:34%;" data-pin="0" aria-label="Inspect Client App">1</button>
                <button class="demo-hotspot-pin" type="button" style="left:50%; top:34%;" data-pin="1" aria-label="Inspect Policy Gateway">2</button>
                <button class="demo-hotspot-pin" type="button" style="left:84%; top:34%;" data-pin="2" aria-label="Inspect Data Service">3</button>
              </div>
              <div class="demo-hotspot-detail" data-hotspot-detail>
                <strong>1. Client App:</strong> Attaches a short-lived user identity token to every outbound API request.
              </div>
            </div>
          `,
        },
        {
          id: "process-carousel",
          name: "Process Carousel (Step-by-Step Slides)",
          sources: ["rise"],
          interactive: true,
          hint: "Click Previous or Next step",
          what: "Guides learners horizontally through sequential stages one card at a time with step progress controls.",
          when: "Use for clear linear workflows (3–6 steps) where learners should focus on one stage at a time.",
          keywords: "process carousel stepper slides workflow procedure",
          html: `
            <div class="demo-process-card" data-process-demo>
              <div class="demo-process-bar">
                <span data-process-label>Step 1 of 4</span>
                <span class="src-badge src-badge--rise" data-process-phase>Discover</span>
              </div>
              <div class="demo-process-body">
                <h4 style="margin:0 0 6px; font-family:var(--font-display);" data-process-title>Inventory active workloads</h4>
                <p class="demo-muted" style="margin:0;" data-process-desc>List every service account, connected tool, and external endpoint currently in use.</p>
              </div>
              <div class="demo-process-footer">
                <button class="cat-btn" type="button" data-process-nav="-1">← Previous</button>
                <button class="cat-btn cat-btn-primary" type="button" data-process-nav="1">Next step →</button>
              </div>
            </div>
          `,
        },
        {
          id: "progressive-step-through",
          name: "Progressive Step-Through List",
          sources: ["existing"],
          interactive: true,
          hint: "Click Next step or Show all",
          what: "Reveals sequential steps vertically one at a time while keeping prior steps visible for context.",
          when: "Use when each step builds directly on the previous step and learners benefit from seeing the full chain accumulate.",
          limits: "Requires >= 2 .progressive-step-item entries for Stage Mode's 1-slide-per-step reveal. Each step wraps <h5> and <p> inside <li class=\"progressive-step-item\">, so wording edits inside step <p> tags sync, while adding or deleting steps requires HTML edits.",
          keywords: "progressive reveal step through list sequential",
          html: `
            <div class="demo-stack" data-prog-demo>
              <div class="demo-prog-list">
                <div class="demo-prog-step" data-prog-item="0"><span class="demo-num-dot dot-blue">1</span><span><strong>Authenticate caller</strong> — Validate the signed workload identity token.</span></div>
                <div class="demo-prog-step is-locked" data-prog-item="1"><span class="demo-num-dot dot-green">2</span><span><strong>Check tool policy</strong> — Confirm the requested action is allowlisted for this role.</span></div>
                <div class="demo-prog-step is-locked" data-prog-item="2"><span class="demo-num-dot dot-yellow">3</span><span><strong>Inspect payload</strong> — Scan inputs for sensitive data or policy violations.</span></div>
              </div>
              <div class="demo-row">
                <button class="cat-btn cat-btn-primary" type="button" data-prog-next>Next step</button>
                <button class="cat-btn" type="button" data-prog-all>Show all</button>
                <button class="cat-btn" type="button" data-prog-reset>Reset</button>
              </div>
            </div>
          `,
        },
        {
          id: "timeline",
          name: "Timeline",
          sources: ["rise"],
          interactive: false,
          what: "Arranges milestones, rollout phases, or incident events chronologically along a vertical or horizontal axis.",
          when: "Use for phased rollouts, lifecycle evolution, or incident response sequences over time.",
          keywords: "timeline milestones chronology history phases roadmap",
          html: `
            <div class="demo-timeline">
              <div class="demo-timeline-node">
                <div class="demo-timeline-date">Phase 1 · Week 1</div>
                <strong>Baseline discovery</strong>
                <p class="demo-muted" style="margin:2px 0 0;">Enable read-only telemetry and map existing service-to-service calls.</p>
              </div>
              <div class="demo-timeline-node">
                <div class="demo-timeline-date">Phase 2 · Week 2</div>
                <strong>Shadow policy validation</strong>
                <p class="demo-muted" style="margin:2px 0 0;">Deploy candidate rules in dry-run mode and inspect false positives.</p>
              </div>
              <div class="demo-timeline-node">
                <div class="demo-timeline-date">Phase 3 · Week 3</div>
                <strong>Enforced production rollout</strong>
                <p class="demo-muted" style="margin:2px 0 0;">Switch rules to active enforcement with automated rollback monitors.</p>
              </div>
            </div>
          `,
        },
        {
          id: "branching-and-toggle-scenario",
          name: "Branching Scenario & Before/After Toggle",
          sources: ["rise", "existing"],
          interactive: true,
          hint: "Try choosing a response or switching Guardrail OFF / ON",
          what: "Lets learners either choose an action in a branching situation or toggle a defense OFF vs. ON to compare outcomes.",
          when: "Use to practice real judgment calls (Branching) or clearly demonstrate how a control changes an attack outcome (Before/After).",
          limits: "For Foiled Again! (#scenario-with-without), budget 1 per core numbered lesson, close </section> right after it, default the toggle OFF, and use 1 .scenario-impact-box per state (no .foiled-status-pill, .scenario-impact-subtitle, or Attempt #N labels). Inside .scenario-prompt-text, only plain monospace text and .glossary-term/.glossary-card spans are allowed (no <code>, <strong>, or <em>). Toggle panels do not auto-sync structurally from Google Docs.",
          keywords: "branching scenario decision tree foiled again toggle before after",
          html: `
            <div class="demo-grid-2">
              <div class="demo-branch-box" data-branch-demo>
                <div class="demo-pane-eyebrow">Articulate Rise · Branching scenario</div>
                <p style="margin:0; font-size:14px;" data-branch-prompt><strong>Situation:</strong> A team asks for Owner access on a shared project to debug a failing API call. What do you recommend?</p>
                <div class="demo-branch-choices" data-branch-choices>
                  <button class="demo-branch-choice" type="button" data-branch-pick="bad">Grant Project Owner for 24 hours so they are unblocked fast.</button>
                  <button class="demo-branch-choice" type="button" data-branch-pick="good">Grant Logs Viewer and inspect the failed request trace together.</button>
                </div>
                <div class="demo-kc-feedback hidden" data-branch-result></div>
              </div>

              <div class="demo-branch-box" data-defense-demo>
                <div class="demo-pane-eyebrow">Existing · Before / after toggle</div>
                <div class="demo-row" style="justify-content:space-between;">
                  <strong style="font-size:14px;">Row-level policy</strong>
                  <div class="m3-segmented">
                    <button class="m3-seg-btn is-selected" type="button" data-def-mode="off">OFF</button>
                    <button class="m3-seg-btn" type="button" data-def-mode="on">ON</button>
                  </div>
                </div>
                <div class="demo-toggle-impact demo-toggle-impact--off" data-def-panel>
                  <strong>Guardrail OFF:</strong> Query returns all 12,000 customer rows across every region.
                </div>
              </div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-media-code",
      title: "5. Media, Visuals & Code",
      subtitle: "Visual blocks, media players, downloadable resources, code walkthroughs, and simulated consoles.",
      items: [
        {
          id: "image-text-split",
          name: "Image + Text Split & Spot Illustration",
          sources: ["rise", "existing"],
          interactive: false,
          what: "Places a clean visual beside short explanatory text (or standalone between paragraphs) to break up dense copy.",
          when: "Use to pair a simple conceptual illustration with a concise explanation without heavy card chrome.",
          limits: "Spot illustrations (<figure class=\"spot-illustration\">) must contain only an <img> (no <figcaption>, <p>, or headings), keep alt text <= 125 chars, ban looping .gif files, and never sit between a colon-ending paragraph and the block it introduces. Media markers ([Image: ...]) are skipped by Google Docs sync.",
          keywords: "image text split spot illustration visual media layout",
          html: `
            <div class="demo-img-split">
              <div class="demo-visual-box" aria-hidden="true">
                <svg width="110" height="72" viewBox="0 0 110 72" fill="none">
                  <rect x="6" y="12" width="42" height="48" rx="8" fill="var(--cat-surface)" stroke="var(--cat-blue)" stroke-width="2" />
                  <rect x="62" y="12" width="42" height="48" rx="8" fill="var(--cat-surface)" stroke="var(--cat-green)" stroke-width="2" />
                  <path d="M48 36H62" stroke="var(--cat-blue)" stroke-width="2.5" stroke-linecap="round" />
                  <circle cx="27" cy="36" r="10" fill="var(--cat-blue-tonal)" />
                  <circle cx="83" cy="36" r="10" fill="var(--cat-green-tonal)" />
                </svg>
              </div>
              <div>
                <h4 style="margin:0 0 6px; font-family:var(--font-display);">Isolate trusted and untrusted zones</h4>
                <p class="demo-muted" style="margin:0;">
                  Pairing a lightweight vector illustration beside 2–3 lines of copy gives learners a quick visual anchor before introducing detailed configuration steps.
                </p>
              </div>
            </div>
          `,
        },
        {
          id: "gallery-carousel",
          name: "Image Gallery & Card Carousel",
          sources: ["rise", "gm3"],
          interactive: true,
          hint: "Click Prev / Next to browse slides",
          what: "Displays multiple visuals or highlight cards in a sliding carousel rather than stacking them vertically.",
          when: "Use to showcase 3–5 related visual examples, UI screens, or architecture snapshots in compact vertical space.",
          keywords: "gallery carousel slider multi-browse images cards",
          html: `
            <div class="demo-stack" data-carousel-demo>
              <div class="demo-carousel-viewport">
                <div class="demo-carousel-slide is-active" data-slide="0">
                  <strong>Slide 1 of 3 · Dashboard overview</strong>
                  <p class="demo-muted" style="margin:4px 0 0;">Summarizes active services, policy coverage percentage, and recent alerts.</p>
                </div>
                <div class="demo-carousel-slide" data-slide="1">
                  <strong>Slide 2 of 3 · Rule editor</strong>
                  <p class="demo-muted" style="margin:4px 0 0;">Defines source identities, destination tools, and enforcement mode.</p>
                </div>
                <div class="demo-carousel-slide" data-slide="2">
                  <strong>Slide 3 of 3 · Audit log view</strong>
                  <p class="demo-muted" style="margin:4px 0 0;">Filters allowed vs. denied invocations by caller and timestamp.</p>
                </div>
              </div>
              <div class="demo-row" style="justify-content:space-between;">
                <button class="cat-btn" type="button" data-car-nav="-1">← Prev</button>
                <span class="demo-muted" data-car-status>Slide 1 of 3</span>
                <button class="cat-btn" type="button" data-car-nav="1">Next →</button>
              </div>
            </div>
          `,
        },
        {
          id: "before-after-slider",
          name: "Before / After Comparison Slider",
          sources: ["rise"],
          interactive: true,
          hint: "Drag the slider left or right to compare states",
          what: "Overlays two visual states with a draggable divider so learners can scrub directly between before and after.",
          when: "Use for architectural refactors, UI improvements, or comparing unhardened vs. hardened topologies.",
          keywords: "before after slider scrub visual comparison overlay",
          html: `
            <div data-ba-demo>
              <div class="demo-ba-wrap">
                <div class="demo-ba-layer demo-ba-before">
                  <strong style="color:var(--cat-red-on-tonal); font-family:var(--font-display);">BEFORE · Flat network</strong>
                  <p style="margin:4px 0 0; font-size:14px;">Every service reaches every database directly over shared credentials.</p>
                </div>
                <div class="demo-ba-layer demo-ba-after" data-ba-after>
                  <strong style="color:var(--cat-green-on-tonal); font-family:var(--font-display);">AFTER · Segmented gateway</strong>
                  <p style="margin:4px 0 0; font-size:14px;">Scoped workload tokens pass through policy checks before reaching data.</p>
                </div>
                <div class="demo-ba-divider" data-ba-divider></div>
              </div>
              <input class="demo-ba-range" type="range" min="0" max="100" value="50" aria-label="Before and after split position" data-ba-range />
            </div>
          `,
        },
        {
          id: "video-audio-transcript",
          name: "Video & Audio Player with Transcript",
          sources: ["rise", "existing"],
          interactive: true,
          hint: "Toggle Play/Pause or open the transcript",
          what: "Embeds narrated audio or short video clips with captions indicator and an accessible expandable transcript.",
          when: "Use for brief 30–90 second conceptual explainers, scenario introductions, or narrated walkthroughs.",
          limits: "Provide captions and an accessible transcript, and avoid continuously looping .gif files. Media placeholders ([Video: ...]) are skipped by Google Docs sync, so embed sources and transcript blocks must be edited in HTML.",
          keywords: "video audio media player transcript captions embed",
          html: `
            <div class="demo-stack" data-player-demo>
              <div class="demo-player">
                <div class="demo-player-row">
                  <button class="m3-btn m3-btn--filled" type="button" data-player-toggle style="height:34px; padding:0 14px;">▶ Play</button>
                  <div class="demo-player-bar"><div class="demo-player-fill" data-player-fill></div></div>
                  <span class="demo-mono" data-player-time>0:18 / 0:45</span>
                  <span class="src-badge src-badge--existing">CC</span>
                </div>
              </div>
              <details class="demo-details">
                <summary><span>Show transcript</span><span class="demo-muted" style="font-size:13px;">▾</span></summary>
                <div class="demo-details-body demo-muted">
                  &ldquo;When a workload requests data across service boundaries, short-lived identity tokens let the gateway verify both who initiated the request and which dataset scope applies.&rdquo;
                </div>
              </details>
            </div>
          `,
        },
        {
          id: "attachment-resource-card",
          name: "Downloadable Attachment & Resource Card",
          sources: ["rise"],
          interactive: true,
          hint: "Click Download sample to preview feedback",
          what: "Presents a downloadable job aid, template, checklist PDF, or starter pack with file metadata.",
          when: "Use when learners need a takeaway reference sheet, Terraform template, or worksheet they can keep.",
          keywords: "attachment download pdf file resource job aid",
          html: `
            <div class="demo-attachment">
              <div>
                <strong style="font-family:var(--font-display);">IAM Least-Privilege Review Worksheet</strong>
                <div class="demo-muted" style="font-size:13px;">PDF · 240 KB · Updated reference checklist for project audits</div>
              </div>
              <button class="m3-btn m3-btn--outlined" type="button" data-action="trigger-snackbar" data-msg="Sample attachment download triggered.">Download PDF</button>
            </div>
          `,
        },
        {
          id: "code-walkthrough",
          name: "Code Snippet & Chunked Walkthrough",
          sources: ["existing", "rise"],
          interactive: true,
          hint: "Click step cards to highlight matching lines of code",
          what: "Displays syntax-formatted code with a Copy button and synchronized explanation cards tied to specific lines.",
          when: "Use for CLI commands, YAML/Terraform policies, or SDK snippets that require line-by-line explanation.",
          limits: "Keep every line inside <pre class=\"code-block\"> <= 70 chars so it never clips on Stage. Blocks >= 20 lines need .code-chunk spans paired with numbered inline .code-walkthrough-card items (1., 2., ...; no .code-walkthrough-header pill). Document only imported external SDK symbols in .code-ref-card. Fenced code blocks do not auto-sync structurally from Google Docs.",
          keywords: "code block snippet walkthrough syntax copy cli yaml python",
          html: `
            <div class="demo-stack" data-code-demo>
              <div class="demo-code-shell">
                <div class="demo-code-bar">
                  <span>policy.yaml</span>
                  <button class="cat-btn" type="button" style="padding:3px 10px; font-size:12px;" data-action="trigger-snackbar" data-msg="Sample code snippet copied.">Copy</button>
                </div>
                <pre class="demo-code-pre"><span class="demo-code-chunk is-hl" data-chunk="0">mode: DRY_RUN
target: projects/demo-prod/locations/global</span><span class="demo-code-chunk" data-chunk="1">allowTools:
  - read_invoice_summary</span><span class="demo-code-chunk" data-chunk="2">denyTools:
  - issue_refund</span></pre>
              </div>
              <div class="demo-grid-3">
                <button class="demo-walk-btn is-active" type="button" data-chunk-btn="0"><strong>1. Rollout mode</strong><br><span class="demo-muted">Logs matches safely first.</span></button>
                <button class="demo-walk-btn" type="button" data-chunk-btn="1"><strong>2. Allowlist</strong><br><span class="demo-muted">Permits read-only lookup.</span></button>
                <button class="demo-walk-btn" type="button" data-chunk-btn="2"><strong>3. Explicit deny</strong><br><span class="demo-muted">Blocks write actions.</span></button>
              </div>
            </div>
          `,
        },
        {
          id: "console-walkthrough",
          name: "Embedded Console Walkthrough",
          sources: ["existing"],
          interactive: true,
          hint: "Click Step 1 or Step 2 to move the UI highlight",
          what: "Simulated cloud console view that highlights exact navigation menus and controls step by step.",
          when: "Add only by request when showing exact console clicks and a maintenance plan exists to keep screenshots fresh.",
          limits: "Add only by request when a Playwright trace recording or simulated-lab excerpt and a maintenance plan exist—never fabricate console UI from documentation. Refresh embedded bundles via the exporter script rather than hand-editing JS; does not sync from Google Docs.",
          keywords: "console walkthrough simulation ui steps cloud console",
          html: `
            <div class="demo-console-mock" data-console-demo>
              <div class="demo-console-chrome">
                <span>Cloud Console · IAM &amp; Admin</span>
                <div class="demo-row">
                  <button class="cat-btn" type="button" style="padding:3px 10px; font-size:12px;" data-con-step="0">Step 1</button>
                  <button class="cat-btn" type="button" style="padding:3px 10px; font-size:12px;" data-con-step="1">Step 2</button>
                </div>
              </div>
              <div class="demo-console-screen">
                <div class="demo-stack" style="gap:6px;">
                  <div class="demo-m3-card demo-m3-card--filled demo-console-highlight" style="padding:8px 10px;" data-con-target="0"><strong>Service Accounts</strong></div>
                  <div class="demo-m3-card demo-m3-card--filled" style="padding:8px 10px;">Audit Logs</div>
                </div>
                <div class="demo-stack" style="gap:8px;">
                  <div class="demo-m3-card demo-m3-card--outlined" style="padding:10px 12px;" data-con-target="1">
                    <strong>Grant Access</strong>
                    <p class="demo-muted" style="margin:2px 0 0;">Assign predefined Viewer role scoped to one bucket.</p>
                  </div>
                  <p class="demo-muted" style="margin:0; font-size:13px;" data-con-caption>Step 1: Open Service Accounts from the left console menu.</p>
                </div>
              </div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-diagrams-data",
      title: "6. Interactive Diagrams & Data Visualizations",
      subtitle: "Dynamic visual explainers for protocols, request hops, lifecycles, simulations, and charts.",
      items: [
        {
          id: "architecture-flowchart",
          name: "Interactive Architecture Flowchart",
          sources: ["existing"],
          interactive: true,
          hint: "Step through hops with Prev / Next",
          what: "Spatial actor flowchart paired with step navigation and a focused explanation of what happens at each hop.",
          when: "Use for authentication handshakes, multi-service request routing, or trust-boundary flows.",
          limits: "Every .diagram-container requires .diagram-title-group, an upper-right .diagram-expand-btn, and #diagramExpandModal on the page; keep long <code> enums out of <h3> titles. Inline <svg> labels and window.oauthFlowsConfig JS step data are ignored by Google Docs sync.",
          keywords: "flowchart architecture protocol steps diagram interactive",
          html: `
            <div class="demo-stack" data-flow-demo>
              <div class="demo-flow-nodes">
                <div class="demo-flow-node is-active" data-flow-node="0"><strong>1. User</strong><br><span class="demo-muted">Submits request</span></div>
                <div class="demo-flow-node" data-flow-node="1"><strong>2. Gateway</strong><br><span class="demo-muted">Checks identity</span></div>
                <div class="demo-flow-node" data-flow-node="2"><strong>3. Policy</strong><br><span class="demo-muted">Evaluates rule</span></div>
                <div class="demo-flow-node" data-flow-node="3"><strong>4. Backend</strong><br><span class="demo-muted">Returns scoped data</span></div>
              </div>
              <div class="demo-row" style="justify-content:space-between;">
                <span class="demo-muted" data-flow-desc><strong>Step 1:</strong> User initiates an authenticated request through the web client.</span>
                <div class="demo-row">
                  <button class="cat-btn" type="button" data-flow-nav="-1">Prev</button>
                  <button class="cat-btn cat-btn-primary" type="button" data-flow-nav="1">Next</button>
                </div>
              </div>
            </div>
          `,
        },
        {
          id: "sequence-diagram",
          name: "Sequence Diagram",
          sources: ["existing"],
          interactive: true,
          hint: "Click a hop to inspect the message exchange",
          what: "Visualizes back-and-forth calls across actors over time so learners can trace request and response order.",
          when: "Use when exact call ordering across 3+ systems (e.g., Client → Gateway → Token Service → API) matters.",
          limits: "Requires .scrollable-sequence-diagram + .sequence-sticky-top-deck above .sequence-scroll-viewport (no tabindex=\"0\" on the viewport, no .badge-production or .seq-entity-col boxes). Allocate 144px height per hop (20px gap) with refX=\"10\" arrowheads and lifeline endpoint dots. Inline <svg> text and window.routesConfig JS do not sync from Google Docs.",
          keywords: "sequence diagram lifelines hops calls messages",
          html: `
            <div class="demo-stack" data-seq-demo>
              <div class="demo-row">
                <button class="demo-state-pill is-active" type="button" data-seq-step="0">1. Request token</button>
                <button class="demo-state-pill" type="button" data-seq-step="1">2. Verify claims</button>
                <button class="demo-state-pill" type="button" data-seq-step="2">3. Return response</button>
              </div>
              <div class="demo-m3-card demo-m3-card--filled" data-seq-detail>
                <strong>Client → Identity Provider:</strong> Exchanges workload identity for a short-lived scoped access token.
              </div>
            </div>
          `,
        },
        {
          id: "span-waterfall",
          name: "Horizontal Span Waterfall Chart",
          sources: ["existing"],
          interactive: true,
          hint: "Click any execution span to inspect timing details",
          what: "Cloud Trace style timeline showing parent and child latency bars across sequential or parallel operations.",
          when: "Use to teach observability, latency bottlenecks, or where security checks run during request execution.",
          limits: "Requires .diagram-expand-btn and #diagramExpandModal, plus outcomeTheme on window.routesConfig routes so summary bar colors stay synchronized. Inline <svg> labels and JS route definitions are skipped by Google Docs sync.",
          keywords: "waterfall trace span latency timeline observability",
          html: `
            <div class="demo-stack" data-wf-demo>
              <div>
                <div class="demo-waterfall-row is-active" data-wf="0">
                  <span><strong>Total Request</strong></span>
                  <div class="demo-wf-track"><div class="demo-wf-bar" style="left:0%; width:100%;"></div></div>
                  <span class="demo-mono">142 ms</span>
                </div>
                <div class="demo-waterfall-row" data-wf="1">
                  <span>↳ Policy Check</span>
                  <div class="demo-wf-track"><div class="demo-wf-bar demo-wf-bar--green" style="left:4%; width:18%;"></div></div>
                  <span class="demo-mono">24 ms</span>
                </div>
                <div class="demo-waterfall-row" data-wf="2">
                  <span>↳ Model Inference</span>
                  <div class="demo-wf-track"><div class="demo-wf-bar demo-wf-bar--yellow" style="left:24%; width:68%;"></div></div>
                  <span class="demo-mono">98 ms</span>
                </div>
              </div>
              <div class="demo-muted" data-wf-detail><strong>Total Request (142 ms):</strong> End-to-end duration from gateway ingress to response return.</div>
            </div>
          `,
        },
        {
          id: "state-machine",
          name: "Interactive State Machine Explorer",
          sources: ["existing"],
          interactive: true,
          hint: "Click a lifecycle state to inspect valid transitions",
          what: "Displays clickable lifecycle states and explains which transitions are allowed or blocked from each state.",
          when: "Use for rollout lifecycles, approval workflows, or job status transitions.",
          limits: "Stateful transition panels and custom JS/SVG state graphs do not auto-sync structurally from Google Docs; update state labels, allowed/blocked transitions, and diagrams directly in HTML/JS.",
          keywords: "state machine lifecycle transitions workflow explorer",
          html: `
            <div class="demo-stack" data-sm-demo>
              <div class="demo-row">
                <button class="demo-state-pill is-active" type="button" data-sm="0">Draft</button>
                <span class="demo-muted">→</span>
                <button class="demo-state-pill" type="button" data-sm="1">Dry-run</button>
                <span class="demo-muted">→</span>
                <button class="demo-state-pill" type="button" data-sm="2">Enforced</button>
                <span class="demo-muted">→</span>
                <button class="demo-state-pill" type="button" data-sm="3">Rolled back</button>
              </div>
              <div class="demo-m3-card demo-m3-card--outlined" data-sm-detail>
                <strong>Draft state:</strong> Rule is editable and not attached to any gateway. Next valid step: <em>Dry-run</em>.
              </div>
            </div>
          `,
        },
        {
          id: "role-architecture-grid",
          name: "Interactive Multi-Agent / Role Grid",
          sources: ["existing"],
          interactive: true,
          hint: "Click any role card to view its permissions and boundaries",
          what: "Clickable grid of system roles or agents connected to a detail summary panel.",
          when: "Use to introduce 3–4 cooperating services or agents without overwhelming learners with all details at once.",
          limits: "Render #warranty-agents-flashcards only in the introductory lesson where the multi-agent architecture is first introduced. Omit .agent-arch-top-meta inside #decompSingleSummaryCard and keep SVG nodes free of banner or tools=[...] rows. Inline <svg> and interactive card data do not sync from Google Docs.",
          keywords: "agent grid architecture roles decomposition cards interactive",
          html: `
            <div class="demo-stack" data-role-demo>
              <div class="demo-grid-3">
                <button class="demo-role-card is-active" type="button" data-role="0"><strong>Intake Agent</strong><br><span class="demo-muted">Untrusted input</span></button>
                <button class="demo-role-card" type="button" data-role="1"><strong>Data Agent</strong><br><span class="demo-muted">Read-only lookup</span></button>
                <button class="demo-role-card" type="button" data-role="2"><strong>Action Agent</strong><br><span class="demo-muted">Scoped writes</span></button>
              </div>
              <div class="demo-m3-card demo-m3-card--filled" data-role-detail>
                <strong>Intake Agent:</strong> Parses user requests and documents. Holds zero write permissions to backend APIs.
              </div>
            </div>
          `,
        },
        {
          id: "parameter-simulator",
          name: "Parameter & Threshold Simulator",
          sources: ["existing"],
          interactive: true,
          hint: "Adjust the confidence slider or strictness switch",
          what: "Provides interactive sliders and toggles so learners can experiment with settings and see immediate outcomes.",
          when: "Use when teaching thresholds, scoring cutoffs, rate limits, or policy trade-offs.",
          limits: "Slider ranges, verdict thresholds, and dynamic readout text live in component JS and HTML attributes and do not auto-sync from Google Docs; edit simulator labels and logic directly in HTML.",
          keywords: "simulator threshold slider parameter sandbox interactive",
          html: `
            <div class="demo-stack" data-sim-demo>
              <div class="demo-grid-2">
                <div>
                  <label for="sim-score" style="display:flex; justify-content:space-between; font-size:14px; font-weight:600;">
                    <span>Risk score</span><span class="demo-mono" data-sim-val>55 / 100</span>
                  </label>
                  <input id="sim-score" type="range" min="0" max="100" value="55" style="width:100%; accent-color:var(--cat-blue);" data-sim-slider />
                </div>
                <div style="display:flex; align-items:center;">
                  <label class="m3-switch">
                    <input type="checkbox" data-sim-strict />
                    <span>Strict mode (lower block cutoff)</span>
                  </label>
                </div>
              </div>
              <div class="demo-sim-verdict demo-sim-verdict--review" data-sim-verdict>Verdict: Route for human review (score 55)</div>
            </div>
          `,
        },
        {
          id: "data-charts",
          name: "Data Charts (Bar, Line & Donut)",
          sources: ["rise"],
          interactive: true,
          hint: "Switch between Bar, Line, and Donut chart views",
          what: "Clean, lightweight visual charts presenting quantitative comparisons, trends, or proportions.",
          when: "Use when showing metrics, adoption trends, or category breakdowns more clearly than a raw table.",
          keywords: "chart bar line pie donut graph data visualization metrics",
          html: `
            <div class="demo-stack" data-chart-demo>
              <div class="demo-row">
                <div class="m3-segmented">
                  <button class="m3-seg-btn is-selected" type="button" data-chart-type="bar">Bar chart</button>
                  <button class="m3-seg-btn" type="button" data-chart-type="line">Line chart</button>
                  <button class="m3-seg-btn" type="button" data-chart-type="donut">Donut chart</button>
                </div>
              </div>
              <div data-chart-canvas></div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-assessments",
      title: "7. Assessments & Knowledge Checks",
      subtitle: "Ungraded formative checks to reinforce understanding and verify recall inline.",
      items: [
        {
          id: "kc-multiple-choice",
          name: "Multiple-Choice & Multi-Select Check",
          sources: ["existing", "rise"],
          interactive: true,
          hint: "Select an answer and click Check answer",
          what: "Scenario-based question supporting single-answer or multi-select choices with instant explanatory feedback.",
          when: "Use after teaching a core decision rule to test whether learners can apply it to a fresh scenario.",
          limits: "Answers and rationales must stay hidden until submitted in learner UI. Options use custom .kc-choice-option controls rather than plain <li> elements, so in-place prompt or rationale wording may sync when uniquely matched, while adding, deleting, or re-keying options requires HTML edits.",
          keywords: "knowledge check quiz multiple choice multi-select formative assessment",
          html: `
            <div class="demo-stack" data-mc-demo>
              <strong>Which credential strategy best minimizes key-leakage risk for automated workloads?</strong>
              <label class="demo-kc-option"><input type="radio" name="demo-mc" value="a" /> Download a shared JSON key file and store it in environment variables.</label>
              <label class="demo-kc-option"><input type="radio" name="demo-mc" value="b" /> Issue short-lived tokens tied to a dedicated workload identity.</label>
              <label class="demo-kc-option"><input type="radio" name="demo-mc" value="c" /> Reuse a developer&rsquo;s personal login token in CI pipelines.</label>
              <div class="demo-row">
                <button class="cat-btn cat-btn-primary" type="button" data-mc-check>Check answer</button>
              </div>
              <div class="demo-kc-feedback hidden" data-mc-feedback></div>
            </div>
          `,
        },
        {
          id: "kc-category-sort",
          name: "Category Sorting Activity",
          sources: ["existing", "rise"],
          interactive: true,
          hint: "Assign each item to Preventive or Detective, then check",
          what: "Classification exercise where learners group statements or controls into the correct buckets.",
          when: "Use when learners must distinguish between two or three conceptual categories (e.g., Preventive vs. Detective).",
          limits: "Sorting chips, target buckets, and answer keys live in custom widget markup and data attributes; structural item or bucket changes do not auto-sync from Google Docs and must be edited in HTML.",
          keywords: "sorting activity classify buckets categories drag drop knowledge check",
          html: `
            <div class="demo-stack" data-sort-demo>
              <div class="demo-sort-item">
                <span>Explicit IAM deny policy on production buckets</span>
                <select class="m3-select" style="height:34px;" data-sort-ans="preventive">
                  <option value="">Choose category...</option>
                  <option value="preventive">Preventive</option>
                  <option value="detective">Detective</option>
                </select>
              </div>
              <div class="demo-sort-item">
                <span>Weekly alert on unusual denied-request spikes</span>
                <select class="m3-select" style="height:34px;" data-sort-ans="detective">
                  <option value="">Choose category...</option>
                  <option value="preventive">Preventive</option>
                  <option value="detective">Detective</option>
                </select>
              </div>
              <div class="demo-row">
                <button class="cat-btn cat-btn-primary" type="button" data-sort-check>Check sorting</button>
              </div>
              <div class="demo-kc-feedback hidden" data-sort-feedback></div>
            </div>
          `,
        },
        {
          id: "kc-sequence-order",
          name: "Sequence Ordering Check",
          sources: ["existing"],
          interactive: true,
          hint: "Use ↑ / ↓ buttons to put steps in rollout order",
          what: "Lets learners arrange steps into the right execution or rollout sequence and verify accuracy.",
          when: "Use when step order directly determines safety or system correctness.",
          limits: "Orderable step rows and expected sequence keys live in custom widget markup and data attributes; adding, removing, or reordering steps does not auto-sync from Google Docs and must be edited in HTML.",
          keywords: "ordering sequence steps rank arrange knowledge check",
          html: `
            <div class="demo-stack" data-order-demo>
              <div class="demo-stack" style="gap:8px;" data-order-list>
                <div class="demo-order-row" data-order-id="2"><span>Enable active enforcement on the gateway</span><div class="demo-row"><button class="cat-btn" type="button" data-move="-1" style="padding:3px 9px;">↑</button><button class="cat-btn" type="button" data-move="1" style="padding:3px 9px;">↓</button></div></div>
                <div class="demo-order-row" data-order-id="0"><span>Inventory workloads and required API scopes</span><div class="demo-row"><button class="cat-btn" type="button" data-move="-1" style="padding:3px 9px;">↑</button><button class="cat-btn" type="button" data-move="1" style="padding:3px 9px;">↓</button></div></div>
                <div class="demo-order-row" data-order-id="1"><span>Validate candidate policy in dry-run mode</span><div class="demo-row"><button class="cat-btn" type="button" data-move="-1" style="padding:3px 9px;">↑</button><button class="cat-btn" type="button" data-move="1" style="padding:3px 9px;">↓</button></div></div>
              </div>
              <div class="demo-row">
                <button class="cat-btn cat-btn-primary" type="button" data-order-check>Check order</button>
              </div>
              <div class="demo-kc-feedback hidden" data-order-feedback></div>
            </div>
          `,
        },
        {
          id: "kc-matching-pairs",
          name: "Matching Pairs Check",
          sources: ["rise"],
          interactive: true,
          hint: "Click a term on the left, then its matching definition on the right",
          what: "Interactive pairing exercise connecting terms, tools, or threats with their matching definitions or controls.",
          when: "Use to check comprehension of 3–5 paired concepts without writing repetitive multiple-choice questions.",
          keywords: "matching pairs connect terms definitions quiz",
          html: `
            <div class="demo-stack" data-match-demo>
              <div class="demo-grid-2">
                <div class="demo-stack" style="gap:8px;">
                  <button class="demo-match-btn" type="button" data-match-left="a">Row-Level Security</button>
                  <button class="demo-match-btn" type="button" data-match-left="b">Dry-Run Mode</button>
                </div>
                <div class="demo-stack" style="gap:8px;">
                  <button class="demo-match-btn" type="button" data-match-right="b">Logs policy verdicts without blocking traffic</button>
                  <button class="demo-match-btn" type="button" data-match-right="a">Restricts query results to the signed-in user&rsquo;s records</button>
                </div>
              </div>
              <div class="demo-row" style="justify-content:space-between;">
                <span class="demo-muted" data-match-status>Select a left item, then its match on the right.</span>
                <button class="cat-btn" type="button" data-match-reset>Reset</button>
              </div>
            </div>
          `,
        },
        {
          id: "kc-fill-blank",
          name: "Fill-in-the-Blank Check",
          sources: ["rise"],
          interactive: true,
          hint: "Type the missing word (try: dry-run) and click Check",
          what: "Active-recall prompt asking learners to type a key term or flag value rather than recognizing it from a list.",
          when: "Use for must-remember terminology, commands, or short exact concepts.",
          keywords: "fill in the blank short answer recall input quiz",
          html: `
            <div class="demo-stack" data-fib-demo>
              <div class="demo-row" style="font-size:14.5px;">
                <span>Before blocking live traffic, validate a new access policy in</span>
                <input class="m3-input" type="text" placeholder="Type term..." style="width:160px; height:34px;" data-fib-input />
                <span>mode.</span>
                <button class="cat-btn cat-btn-primary" type="button" data-fib-check>Check</button>
              </div>
              <div class="demo-kc-feedback hidden" data-fib-feedback></div>
            </div>
          `,
        },
      ],
    },
    {
      id: "cat-gm3-controls",
      title: "8. GM3 Wiz Core UI Controls & Navigation",
      subtitle: "Standard Google Material 3 Wiz building blocks for actions, filters, inputs, overlays, and navigation.",
      items: [
        {
          id: "gm3-buttons",
          name: "Buttons & Segmented Buttons",
          sources: ["gm3"],
          interactive: true,
          hint: "Click segmented buttons to switch selection",
          what: "Provides the standard Material 3 button emphasis ladder plus segmented toggle button groups.",
          when: "Use Filled for the primary CTA, Tonal/Outlined for secondary actions, Text for low-emphasis links, and Segmented for view modes.",
          keywords: "buttons filled tonal outlined elevated text segmented toggle gm3",
          html: `
            <div class="demo-stack">
              <div class="demo-row">
                <button class="m3-btn m3-btn--filled" type="button" data-action="trigger-snackbar" data-msg="Filled primary button clicked.">Filled</button>
                <button class="m3-btn m3-btn--tonal" type="button" data-action="trigger-snackbar" data-msg="Tonal button clicked.">Filled tonal</button>
                <button class="m3-btn m3-btn--outlined" type="button" data-action="trigger-snackbar" data-msg="Outlined button clicked.">Outlined</button>
                <button class="m3-btn m3-btn--elevated" type="button" data-action="trigger-snackbar" data-msg="Elevated button clicked.">Elevated</button>
                <button class="m3-btn m3-btn--text" type="button" data-action="trigger-snackbar" data-msg="Text button clicked.">Text</button>
                <button class="m3-btn m3-btn--tonal" type="button" style="border-radius:14px; box-shadow:var(--cat-shadow-sm);" data-action="trigger-snackbar" data-msg="Extended FAB clicked.">+ Extended FAB</button>
                <button class="cat-icon-btn" type="button" title="Icon button" aria-label="Sample icon button" data-action="trigger-snackbar" data-msg="Icon button clicked.">★</button>
              </div>
              <div class="demo-row" data-seg-demo>
                <span class="demo-muted">Segmented button:</span>
                <div class="m3-segmented" role="group" aria-label="Sample view switcher">
                  <button class="m3-seg-btn is-selected" type="button" data-seg-opt>Day</button>
                  <button class="m3-seg-btn" type="button" data-seg-opt>Week</button>
                  <button class="m3-seg-btn" type="button" data-seg-opt>Month</button>
                </div>
              </div>
            </div>
          `,
        },
        {
          id: "gm3-chips",
          name: "Chips (Filter, Assist, Input & Suggestion)",
          sources: ["gm3"],
          interactive: true,
          hint: "Toggle filter chips or remove an input chip",
          what: "Compact pill elements used to filter datasets, trigger smart actions, or represent removable tags.",
          when: "Use for multi-facet filtering, quick topic tags, or selectable metadata badges.",
          keywords: "chips filter assist input suggestion tags pills gm3",
          html: `
            <div class="demo-row" data-chip-demo>
              <button class="m3-chip is-selected" type="button" data-filter-chip>✓ Security</button>
              <button class="m3-chip" type="button" data-filter-chip>Networking</button>
              <button class="m3-chip" type="button" data-filter-chip>Observability</button>
              <button class="m3-chip" type="button" data-removable-chip>Tag: L300 &times;</button>
            </div>
          `,
        },
        {
          id: "gm3-selection-controls",
          name: "Selection Controls (Switch, Checkbox, Radio & Slider)",
          sources: ["gm3"],
          interactive: true,
          hint: "Toggle controls to see live state updates",
          what: "Core binary and range controls for configuring options, toggling modes, or adjusting continuous values.",
          when: "Use Switch for immediate on/off settings, Checkbox for multi-select lists, Radio for single choice, and Slider for ranges.",
          keywords: "switch toggle checkbox radio slider selection controls gm3",
          html: `
            <div class="demo-grid-2" data-ctrl-demo>
              <div class="demo-stack" style="gap:10px;">
                <label class="m3-switch"><input type="checkbox" checked data-ctrl-switch /><span>Enforce policy immediately</span></label>
                <label class="demo-row" style="font-size:14px;"><input type="checkbox" checked style="accent-color:var(--cat-blue);" /><span>Include audit payload metadata</span></label>
                <div class="demo-row" style="font-size:14px;">
                  <label><input type="radio" name="gm3-rad" checked style="accent-color:var(--cat-blue);" /> Regional</label>
                  <label><input type="radio" name="gm3-rad" style="accent-color:var(--cat-blue);" /> Global</label>
                </div>
              </div>
              <div class="demo-stack" style="gap:8px;">
                <label style="font-size:14px; font-weight:600; display:flex; justify-content:space-between;">
                  <span>Token lifetime</span><span class="demo-mono" data-ctrl-range-val>60 min</span>
                </label>
                <input type="range" min="15" max="120" step="15" value="60" style="width:100%; accent-color:var(--cat-blue);" data-ctrl-range />
                <span class="demo-muted" style="font-size:13px;" data-ctrl-status>Enforcement switch is ON.</span>
              </div>
            </div>
          `,
        },
        {
          id: "gm3-text-fields",
          name: "Text Fields, Dropdown Select & Search Bar",
          sources: ["gm3"],
          interactive: true,
          hint: "Type or pick a dropdown option",
          what: "Standard Material 3 form inputs for entering short text, choosing from a list, or filtering content live.",
          when: "Use in interactive sandboxes, policy builders, search bars, or learner feedback forms.",
          keywords: "text field input select dropdown search bar form gm3",
          html: `
            <div class="demo-grid-3">
              <div class="m3-field">
                <label for="m3-demo-input">Service account name</label>
                <input id="m3-demo-input" class="m3-input" type="text" value="report-reader-sa" />
              </div>
              <div class="m3-field">
                <label for="m3-demo-select">Environment</label>
                <select id="m3-demo-select" class="m3-select">
                  <option>Staging</option>
                  <option>Production</option>
                  <option>Sandbox</option>
                </select>
              </div>
              <div class="m3-field">
                <label for="m3-demo-search">Quick filter</label>
                <input id="m3-demo-search" class="m3-input" type="search" placeholder="Search permissions..." />
              </div>
            </div>
          `,
        },
        {
          id: "gm3-dialogs-sidesheets",
          name: "Dialogs & Side Sheets",
          sources: ["gm3"],
          interactive: true,
          hint: "Click either button to launch a real overlay",
          what: "Modal Dialogs focus attention on a critical confirmation; Side Sheets slide in from the right for deep reference.",
          when: "Use Dialogs for irreversible confirmations and Side Sheets for glossaries, inspector panels, or supporting docs.",
          keywords: "dialog modal side sheet drawer overlay panel gm3",
          html: `
            <div class="demo-row">
              <button class="m3-btn m3-btn--filled" type="button" data-action="open-dialog">Open modal dialog</button>
              <button class="m3-btn m3-btn--outlined" type="button" data-action="open-sidesheet">Open side sheet</button>
            </div>
          `,
        },
        {
          id: "gm3-progress-badges",
          name: "Progress Indicators & Badges",
          sources: ["gm3"],
          interactive: true,
          hint: "Drag the slider to update both indicators live",
          what: "Shows completion status via linear or circular progress indicators and highlights counts using status badges.",
          when: "Use for lesson progress bars, quiz completion meters, and unread notification or queue counters.",
          keywords: "progress indicator linear circular badge counter status gm3",
          html: `
            <div class="demo-stack" data-prog-ind-demo>
              <div class="demo-row" style="justify-content:space-between;">
                <span style="font-size:14px; font-weight:600;">Module completion: <span class="demo-mono" data-pi-pct>65%</span></span>
                <input type="range" min="0" max="100" value="65" style="width:180px; accent-color:var(--cat-blue);" data-pi-slider aria-label="Progress percentage" />
              </div>
              <div class="m3-linear-track"><div class="m3-linear-fill" style="width:65%;" data-pi-bar></div></div>
              <div class="demo-row" style="gap:18px; margin-top:4px;">
                <svg width="44" height="44" viewBox="0 0 44 44" aria-label="Circular progress">
                  <circle cx="22" cy="22" r="18" fill="none" stroke="var(--cat-blue-tonal)" stroke-width="4" />
                  <circle cx="22" cy="22" r="18" fill="none" stroke="var(--cat-blue)" stroke-width="4" stroke-dasharray="113.1" stroke-dashoffset="39.6" transform="rotate(-90 22 22)" data-pi-ring />
                </svg>
                <div class="m3-badge-wrap">Open review items<span class="m3-badge-count">4</span></div>
                <div class="m3-badge-wrap">Policy alerts<span class="m3-badge-count" style="background:var(--cat-green);">0</span></div>
              </div>
            </div>
          `,
        },
        {
          id: "gm3-tooltips",
          name: "Plain & Rich Tooltips",
          sources: ["gm3"],
          interactive: true,
          hint: "Click Toggle rich tooltip to inspect the structured popover",
          what: "Plain tooltips label icons briefly; Rich Tooltips add a heading, short explanation, and optional action link.",
          when: "Use Plain tooltips for icon-only buttons and Rich Tooltips for nuanced UI controls or inline metrics.",
          keywords: "tooltip plain rich popover help hint gm3",
          html: `
            <div class="demo-stack" data-tooltip-demo>
              <div class="demo-row">
                <button class="m3-btn m3-btn--outlined" type="button" title="Plain tooltip: Resets sample defaults">Hover for plain tooltip</button>
                <button class="m3-btn m3-btn--tonal" type="button" data-action="toggle-rich-tip">Toggle rich tooltip</button>
              </div>
              <div class="m3-rich-tooltip-card" data-rich-tip>
                <strong style="display:block; margin-bottom:4px; font-family:var(--font-display);">Dry-run evaluation</strong>
                <p class="demo-muted" style="margin:0 0 8px;">Simulates enforcement decisions in audit logs without interrupting live requests.</p>
                <button class="m3-btn m3-btn--text" type="button" style="height:28px; padding:0;" data-action="trigger-snackbar" data-msg="Opened rich tooltip reference link.">Learn more →</button>
              </div>
            </div>
          `,
        },
        {
          id: "gm3-navigation",
          name: "Navigation Patterns (Breadcrumbs, Stepper & Nav Rail)",
          sources: ["gm3"],
          interactive: true,
          hint: "Click stepper steps or rail icons to switch views",
          what: "Core Material 3 orientation components helping users track location across paths, steps, and top-level destinations.",
          when: "Use Breadcrumbs for course hierarchy, Horizontal Stepper for multi-step setup, and Nav Rail for compact app layouts.",
          keywords: "navigation breadcrumbs stepper nav rail drawer orientation gm3",
          html: `
            <div class="demo-stack">
              <nav aria-label="Sample breadcrumbs" style="font-size:13.5px; color:var(--cat-ink-secondary);">
                <span>Security Path</span> &rsaquo; <span>Agent Governance</span> &rsaquo; <strong style="color:var(--cat-ink);">Access Policies</strong>
              </nav>
              <div class="m3-stepper" data-stepper-demo>
                <button class="m3-step-btn is-done" type="button" data-step-btn="0">✓ 1. Select scope</button>
                <span class="demo-muted">—</span>
                <button class="m3-step-btn is-active" type="button" data-step-btn="1">2. Configure rules</button>
                <span class="demo-muted">—</span>
                <button class="m3-step-btn" type="button" data-step-btn="2">3. Verify &amp; publish</button>
              </div>
              <div class="m3-rail-demo" data-rail-demo>
                <div class="m3-rail">
                  <button class="m3-rail-item is-active" type="button" data-rail="0"><span>◉</span><span>Home</span></button>
                  <button class="m3-rail-item" type="button" data-rail="1"><span>▤</span><span>Lessons</span></button>
                  <button class="m3-rail-item" type="button" data-rail="2"><span>✓</span><span>Checks</span></button>
                </div>
                <div style="padding:14px 16px;" data-rail-panel>
                  <strong style="font-family:var(--font-display);">Home overview</strong>
                  <p class="demo-muted" style="margin:4px 0 0;">Compact navigation rail works well on tablet and desktop layouts without taking full sidebar width.</p>
                </div>
              </div>
            </div>
          `,
        },
      ],
    },
  ];

  /* ----------------------------------------------------------------
     State & DOM Elements
     ---------------------------------------------------------------- */
  const state = {
    source: "all",
    query: "",
  };

  const dom = {
    search: document.getElementById("cat-search"),
    searchClear: document.getElementById("cat-search-clear"),
    themeBtn: document.getElementById("cat-theme-btn"),
    toc: document.getElementById("cat-toc"),
    totalBadge: document.getElementById("cat-total-badge"),
    content: document.getElementById("cat-content"),
    empty: document.getElementById("cat-empty"),
    resetBtn: document.getElementById("cat-reset-filters-btn"),
    filterGroup: document.getElementById("cat-source-filters"),
    filterStatus: document.getElementById("cat-filter-status"),
    countAll: document.getElementById("count-all"),
    countExisting: document.getElementById("count-existing"),
    countRise: document.getElementById("count-rise"),
    countGm3: document.getElementById("count-gm3"),
    dialog: document.getElementById("cat-demo-dialog"),
    dialogCancel: document.getElementById("cat-dialog-cancel"),
    dialogConfirm: document.getElementById("cat-dialog-confirm"),
    sidesheet: document.getElementById("cat-demo-sidesheet"),
    sheetClose: document.getElementById("cat-sheet-close"),
    sheetDone: document.getElementById("cat-sheet-done"),
    snackbar: document.getElementById("cat-demo-snackbar"),
    snackbarMsg: document.getElementById("cat-snackbar-msg"),
    snackbarDismiss: document.getElementById("cat-snackbar-dismiss"),
  };

  let snackbarTimer = null;

  function showSnackbar(message) {
    dom.snackbarMsg.textContent = message || "Done.";
    dom.snackbar.classList.remove("hidden");
    if (snackbarTimer) window.clearTimeout(snackbarTimer);
    snackbarTimer = window.setTimeout(() => {
      dom.snackbar.classList.add("hidden");
    }, 3200);
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateSourceCounts() {
    let total = 0;
    let existing = 0;
    let rise = 0;
    let gm3 = 0;
    for (const cat of CATEGORIES) {
      for (const item of cat.items) {
        total += 1;
        if (item.sources.includes("existing")) existing += 1;
        if (item.sources.includes("rise")) rise += 1;
        if (item.sources.includes("gm3")) gm3 += 1;
      }
    }
    dom.countAll.textContent = String(total);
    dom.countExisting.textContent = String(existing);
    dom.countRise.textContent = String(rise);
    dom.countGm3.textContent = String(gm3);
  }

  function itemMatches(item, catTitle) {
    if (state.source !== "all" && !item.sources.includes(state.source)) {
      return false;
    }
    if (!state.query) return true;
    const hay = [
      item.name,
      item.what,
      item.when,
      item.limits || "",
      item.keywords || "",
      catTitle,
      item.sources.map((s) => SOURCE_LABELS[s] || s).join(" "),
    ]
      .join(" ")
      .toLowerCase();
    return state.query
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((tok) => hay.includes(tok));
  }

  function renderBadges(item) {
    const srcBadges = item.sources
      .map(
        (s) =>
          `<span class="src-badge src-badge--${escapeHtml(s)}">${escapeHtml(SOURCE_LABELS[s] || s)}</span>`
      )
      .join("");
    const inter = item.interactive
      ? `<span class="src-badge src-badge--interactive">Interactive</span>`
      : "";
    return srcBadges + inter;
  }

  function renderCatalog() {
    const tocParts = [];
    const bodyParts = [];
    let visibleCount = 0;

    for (const cat of CATEGORIES) {
      const matched = cat.items.filter((item) => itemMatches(item, cat.title));
      if (!matched.length) continue;
      visibleCount += matched.length;

      tocParts.push(`
        <div class="cat-nav-group">
          <a class="cat-nav-cat-link" href="#${escapeHtml(cat.id)}">
            <span>${escapeHtml(cat.title)}</span>
            <span class="cat-nav-cat-count">${matched.length}</span>
          </a>
          <ul class="cat-nav-items">
            ${matched
              .map(
                (item) =>
                  `<li><a class="cat-nav-item-link" href="#comp-${escapeHtml(item.id)}" data-toc-id="comp-${escapeHtml(item.id)}">${escapeHtml(item.name)}</a></li>`
              )
              .join("")}
          </ul>
        </div>
      `);

      const cardsHtml = matched
        .map(
          (item) => `
          <article class="comp-card" id="comp-${escapeHtml(item.id)}">
            <header class="comp-spec">
              <div class="comp-spec-top">
                <div class="comp-title-row">
                  <h3 class="comp-name">${escapeHtml(item.name)}</h3>
                  <div class="comp-badges">${renderBadges(item)}</div>
                </div>
              </div>
              <div class="comp-meta-grid">
                <div class="comp-meta-item"><span class="comp-meta-label">What it does:</span>${escapeHtml(item.what)}</div>
                <div class="comp-meta-item"><span class="comp-meta-label">When to use it:</span>${escapeHtml(item.when)}</div>
                ${item.limits ? `<div class="comp-meta-item comp-meta-item--full"><span class="comp-meta-label">Limitations:</span>${escapeHtml(item.limits)}</div>` : ""}
              </div>
            </header>
            <div class="comp-example-wrap">
              <div class="comp-example-frame">
                <div class="comp-example-bar">
                  <span>Live example · Sample text</span>
                  ${item.hint ? `<span class="comp-example-hint">${escapeHtml(item.hint)}</span>` : ""}
                </div>
                <div class="comp-example-body">${item.html}</div>
              </div>
            </div>
          </article>
        `
        )
        .join("");

      bodyParts.push(`
        <section class="cat-section" id="${escapeHtml(cat.id)}">
          <div class="cat-section-header">
            <div>
              <h2 class="cat-section-title">${escapeHtml(cat.title)}</h2>
              <p class="cat-section-sub">${escapeHtml(cat.subtitle)}</p>
            </div>
            <span class="cat-sidebar-count">${matched.length}</span>
          </div>
          <div class="cat-cards-stack">${cardsHtml}</div>
        </section>
      `);
    }

    dom.toc.innerHTML = tocParts.join("");
    dom.content.innerHTML = bodyParts.join("");
    dom.totalBadge.textContent = String(visibleCount);
    dom.empty.classList.toggle("hidden", visibleCount > 0);
    dom.filterStatus.textContent = `Showing ${visibleCount} component${visibleCount === 1 ? "" : "s"}`;

    initInteractiveDemos();
    setupScrollSpy();
  }

  /* ----------------------------------------------------------------
     Interactive Demo Initializers
     ---------------------------------------------------------------- */
  function renderChartSvg(type) {
    if (type === "line") {
      return `
        <svg viewBox="0 0 540 150" style="width:100%; max-height:150px; display:block;" aria-label="Sample line chart">
          <line x1="40" y1="125" x2="510" y2="125" stroke="var(--cat-border)" stroke-width="1.5" />
          <polyline fill="none" stroke="var(--cat-blue)" stroke-width="3" points="60,105 165,86 270,62 375,44 480,26" />
          <circle cx="60" cy="105" r="5" fill="var(--cat-blue)" /><text x="60" y="142" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">W1 (22%)</text>
          <circle cx="165" cy="86" r="5" fill="var(--cat-blue)" /><text x="165" y="142" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">W2 (41%)</text>
          <circle cx="270" cy="62" r="5" fill="var(--cat-blue)" /><text x="270" y="142" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">W3 (64%)</text>
          <circle cx="375" cy="44" r="5" fill="var(--cat-blue)" /><text x="375" y="142" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">W4 (81%)</text>
          <circle cx="480" cy="26" r="5" fill="var(--cat-green)" /><text x="480" y="142" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">W5 (96%)</text>
        </svg>`;
    }
    if (type === "donut") {
      return `
        <div class="demo-row" style="gap:24px;">
          <svg width="130" height="130" viewBox="0 0 130 130" aria-label="Sample donut chart">
            <circle cx="65" cy="65" r="46" fill="none" stroke="var(--cat-blue)" stroke-width="18" stroke-dasharray="173 289" transform="rotate(-90 65 65)" />
            <circle cx="65" cy="65" r="46" fill="none" stroke="var(--cat-green)" stroke-width="18" stroke-dasharray="78 289" stroke-dashoffset="-173" transform="rotate(-90 65 65)" />
            <circle cx="65" cy="65" r="46" fill="none" stroke="var(--cat-yellow)" stroke-width="18" stroke-dasharray="38 289" stroke-dashoffset="-251" transform="rotate(-90 65 65)" />
            <text x="65" y="70" text-anchor="middle" font-size="15" font-weight="700" fill="var(--cat-ink)">100%</text>
          </svg>
          <div class="demo-stack" style="gap:6px; font-size:13.5px;">
            <div><strong style="color:var(--cat-blue);">● 60%</strong> Scoped read-only calls</div>
            <div><strong style="color:var(--cat-green);">● 27%</strong> Approved write calls</div>
            <div><strong style="color:var(--cat-yellow);">● 13%</strong> Blocked by policy</div>
          </div>
        </div>`;
    }
    return `
      <svg viewBox="0 0 540 150" style="width:100%; max-height:150px; display:block;" aria-label="Sample bar chart">
        <line x1="40" y1="125" x2="510" y2="125" stroke="var(--cat-border)" stroke-width="1.5" />
        <rect x="70" y="32" width="76" height="93" rx="6" fill="var(--cat-blue)" />
        <text x="108" y="25" text-anchor="middle" font-size="12" font-weight="700" fill="var(--cat-ink)">88%</text>
        <text x="108" y="143" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">Gateway</text>
        <rect x="225" y="54" width="76" height="71" rx="6" fill="var(--cat-green)" />
        <text x="263" y="47" text-anchor="middle" font-size="12" font-weight="700" fill="var(--cat-ink)">68%</text>
        <text x="263" y="143" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">Data Layer</text>
        <rect x="380" y="78" width="76" height="47" rx="6" fill="var(--cat-yellow)" />
        <text x="418" y="71" text-anchor="middle" font-size="12" font-weight="700" fill="var(--cat-ink)">45%</text>
        <text x="418" y="143" text-anchor="middle" font-size="12" fill="var(--cat-ink-secondary)">Audit Alerts</text>
      </svg>`;
  }

  function initInteractiveDemos() {
    // 1. Continue gate
    document.querySelectorAll('[data-action="continue-gate"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.parentElement.querySelector("[data-continue-target]");
        if (!target) return;
        const hidden = target.classList.toggle("hidden");
        btn.textContent = hidden ? "Continue to next section" : "Hide revealed section";
      });
    });

    // 2. Citation toggle
    document.querySelectorAll('[data-action="toggle-cite"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = btn.closest(".comp-example-body").querySelector("[data-cite-box]");
        if (box) box.classList.toggle("hidden");
      });
    });

    // 3. Quote carousel
    const quotes = [
      { text: "“Default-deny network policies take ten minutes to configure and prevent weeks of incident cleanup.”", author: "— Principal Cloud Security Engineer" },
      { text: "“Short, isolated lessons with clear examples let partners apply new controls the same afternoon.”", author: "— Technical Enablement Lead" },
      { text: "“Dry-run logging turns policy rollout from a risky switch flip into a predictable verification step.”", author: "— Platform Reliability Architect" },
    ];
    document.querySelectorAll("[data-quote-carousel]").forEach((el) => {
      let idx = 0;
      const tEl = el.querySelector("[data-quote-text]");
      const aEl = el.querySelector("[data-quote-author]");
      const iEl = el.querySelector("[data-quote-idx]");
      el.querySelectorAll("[data-quote-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          idx = (idx + Number(btn.dataset.quoteNav) + quotes.length) % quotes.length;
          tEl.textContent = quotes[idx].text;
          aEl.textContent = quotes[idx].author;
          iEl.textContent = `${idx + 1} / ${quotes.length}`;
        });
      });
    });

    // 4. Snackbar buttons
    document.querySelectorAll('[data-action="trigger-snackbar"]').forEach((btn) => {
      btn.addEventListener("click", () => showSnackbar(btn.dataset.msg || "Action completed."));
    });

    // 5. 2-col / 3-col comparison toggle
    document.querySelectorAll("[data-comp-demo]").forEach((wrap) => {
      const grid = wrap.querySelector("[data-comp-grid]");
      const third = wrap.querySelector("[data-comp-third]");
      const btns = wrap.querySelectorAll("[data-comp-cols]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const is3 = btn.dataset.compCols === "3";
          grid.classList.toggle("is-3col", is3);
          third.classList.toggle("hidden", !is3);
          btns.forEach((b) => b.classList.toggle("is-selected", b === btn));
        });
      });
    });

    // 6. Checklist demo
    document.querySelectorAll("[data-checklist-demo]").forEach((wrap) => {
      const boxes = Array.from(wrap.querySelectorAll("[data-checklist-box]"));
      const badge = wrap.querySelector("[data-checklist-status]");
      const sync = () => {
        const done = boxes.filter((b) => b.checked).length;
        badge.textContent = `${done} of ${boxes.length} completed`;
        boxes.forEach((b) => b.closest(".demo-check-item").classList.toggle("is-checked", b.checked));
      };
      boxes.forEach((b) => b.addEventListener("change", sync));
    });

    // 7. Accordion
    document.querySelectorAll("[data-accordion]").forEach((acc) => {
      acc.querySelectorAll(".demo-acc-trigger").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = btn.closest(".demo-acc-item");
          const open = item.classList.toggle("is-open");
          btn.setAttribute("aria-expanded", String(open));
        });
      });
    });

    // 8. Horizontal tabs
    document.querySelectorAll("[data-tabs]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-tab]");
      const panels = wrap.querySelectorAll("[data-tab-panel]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = btn.dataset.tab;
          btns.forEach((b) => {
            const active = b === btn;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-selected", String(active));
          });
          panels.forEach((p) => p.classList.toggle("is-active", p.dataset.tabPanel === idx));
        });
      });
    });

    // 9. Flashcards
    document.querySelectorAll('[data-action="flip-card"]').forEach((card) => {
      card.addEventListener("click", () => card.classList.toggle("is-flipped"));
    });

    // 10. Labeled graphic hotspots
    const hotspotData = [
      "<strong>1. Client App:</strong> Attaches a short-lived user identity token to every outbound API request.",
      "<strong>2. Policy Gateway:</strong> Validates caller identity and enforces tool allowlists before forwarding.",
      "<strong>3. Data Service:</strong> Applies row-level filters so only authorized records are returned.",
    ];
    document.querySelectorAll("[data-hotspot-demo]").forEach((wrap) => {
      const pins = wrap.querySelectorAll("[data-pin]");
      const detail = wrap.querySelector("[data-hotspot-detail]");
      pins.forEach((pin) => {
        pin.addEventListener("click", () => {
          const idx = Number(pin.dataset.pin);
          pins.forEach((p) => p.classList.toggle("is-active", p === pin));
          detail.innerHTML = hotspotData[idx] || "";
        });
      });
    });

    // 11. Process carousel
    const processSteps = [
      { phase: "Discover", title: "Inventory active workloads", desc: "List every service account, connected tool, and external endpoint currently in use." },
      { phase: "Scope", title: "Define least-privilege roles", desc: "Replace broad project roles with task-specific permissions scoped to individual resources." },
      { phase: "Verify", title: "Test in dry-run mode", desc: "Observe audit logs to confirm legitimate workflows pass without unexpected denials." },
      { phase: "Enforce", title: "Enable active enforcement", desc: "Turn on blocking policies and monitor exception alerts during rollout." },
    ];
    document.querySelectorAll("[data-process-demo]").forEach((wrap) => {
      let idx = 0;
      const label = wrap.querySelector("[data-process-label]");
      const phase = wrap.querySelector("[data-process-phase]");
      const title = wrap.querySelector("[data-process-title]");
      const desc = wrap.querySelector("[data-process-desc]");
      const render = () => {
        const s = processSteps[idx];
        label.textContent = `Step ${idx + 1} of ${processSteps.length}`;
        phase.textContent = s.phase;
        title.textContent = s.title;
        desc.textContent = s.desc;
      };
      wrap.querySelectorAll("[data-process-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          idx = (idx + Number(btn.dataset.processNav) + processSteps.length) % processSteps.length;
          render();
        });
      });
    });

    // 12. Progressive step-through
    document.querySelectorAll("[data-prog-demo]").forEach((wrap) => {
      const items = Array.from(wrap.querySelectorAll("[data-prog-item]"));
      let shown = 1;
      const sync = () => items.forEach((el, i) => el.classList.toggle("is-locked", i >= shown));
      wrap.querySelector("[data-prog-next]").addEventListener("click", () => {
        shown = Math.min(items.length, shown + 1);
        sync();
      });
      wrap.querySelector("[data-prog-all]").addEventListener("click", () => {
        shown = items.length;
        sync();
      });
      wrap.querySelector("[data-prog-reset]").addEventListener("click", () => {
        shown = 1;
        sync();
      });
    });

    // 13. Branching scenario + Defense toggle
    document.querySelectorAll("[data-branch-demo]").forEach((wrap) => {
      const res = wrap.querySelector("[data-branch-result]");
      wrap.querySelectorAll("[data-branch-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const good = btn.dataset.branchPick === "good";
          res.className = `demo-kc-feedback ${good ? "demo-kc-feedback--ok" : "demo-kc-feedback--err"}`;
          res.innerHTML = good
            ? "<strong>Good choice:</strong> Read-only log access resolves debugging without exposing destructive write permissions."
            : "<strong>Risky path:</strong> Temporary Owner grants often linger and expose unrelated services in the same project.";
        });
      });
    });
    document.querySelectorAll("[data-defense-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-def-mode]");
      const panel = wrap.querySelector("[data-def-panel]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const on = btn.dataset.defMode === "on";
          btns.forEach((b) => b.classList.toggle("is-selected", b === btn));
          panel.className = `demo-toggle-impact ${on ? "demo-toggle-impact--on" : "demo-toggle-impact--off"}`;
          panel.innerHTML = on
            ? "<strong>Guardrail ON:</strong> Query filters automatically to the signed-in caller&rsquo;s 14 assigned rows."
            : "<strong>Guardrail OFF:</strong> Query returns all 12,000 customer rows across every region.";
        });
      });
    });

    // 14. Image gallery / card carousel
    document.querySelectorAll("[data-carousel-demo]").forEach((wrap) => {
      const slides = Array.from(wrap.querySelectorAll("[data-slide]"));
      const status = wrap.querySelector("[data-car-status]");
      let idx = 0;
      wrap.querySelectorAll("[data-car-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          idx = (idx + Number(btn.dataset.carNav) + slides.length) % slides.length;
          slides.forEach((s, i) => s.classList.toggle("is-active", i === idx));
          status.textContent = `Slide ${idx + 1} of ${slides.length}`;
        });
      });
    });

    // 15. Before / after slider
    document.querySelectorAll("[data-ba-demo]").forEach((wrap) => {
      const range = wrap.querySelector("[data-ba-range]");
      const after = wrap.querySelector("[data-ba-after]");
      const div = wrap.querySelector("[data-ba-divider]");
      range.addEventListener("input", () => {
        const pct = Number(range.value);
        after.style.clipPath = `inset(0 0 0 ${pct}%)`;
        div.style.left = `${pct}%`;
      });
    });

    // 16. Media player simulation
    document.querySelectorAll("[data-player-demo]").forEach((wrap) => {
      const btn = wrap.querySelector("[data-player-toggle]");
      const fill = wrap.querySelector("[data-player-fill]");
      const time = wrap.querySelector("[data-player-time]");
      let playing = false;
      btn.addEventListener("click", () => {
        playing = !playing;
        btn.textContent = playing ? "❚❚ Pause" : "▶ Play";
        fill.style.width = playing ? "68%" : "38%";
        time.textContent = playing ? "0:31 / 0:45" : "0:18 / 0:45";
      });
    });

    // 17. Code walkthrough chunk highlight
    document.querySelectorAll("[data-code-demo]").forEach((wrap) => {
      const chunks = wrap.querySelectorAll("[data-chunk]");
      const btns = wrap.querySelectorAll("[data-chunk-btn]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = btn.dataset.chunkBtn;
          btns.forEach((b) => b.classList.toggle("is-active", b === btn));
          chunks.forEach((c) => c.classList.toggle("is-hl", c.dataset.chunk === idx));
        });
      });
    });

    // 18. Console walkthrough step highlight
    const conCaptions = [
      "Step 1: Open Service Accounts from the left console menu.",
      "Step 2: Select Grant Access and bind a resource-scoped Viewer role.",
    ];
    document.querySelectorAll("[data-console-demo]").forEach((wrap) => {
      const targets = wrap.querySelectorAll("[data-con-target]");
      const cap = wrap.querySelector("[data-con-caption]");
      wrap.querySelectorAll("[data-con-step]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = btn.dataset.conStep;
          targets.forEach((t) => t.classList.toggle("demo-console-highlight", t.dataset.conTarget === idx));
          cap.textContent = conCaptions[Number(idx)] || "";
        });
      });
    });

    // 19. Architecture flowchart stepper
    const flowDescs = [
      "<strong>Step 1:</strong> User initiates an authenticated request through the web client.",
      "<strong>Step 2:</strong> Policy Gateway verifies the token signature and expiration timestamp.",
      "<strong>Step 3:</strong> Policy engine checks allowed tools and payload compliance rules.",
      "<strong>Step 4:</strong> Backend service returns only records scoped to the caller.",
    ];
    document.querySelectorAll("[data-flow-demo]").forEach((wrap) => {
      let idx = 0;
      const nodes = wrap.querySelectorAll("[data-flow-node]");
      const desc = wrap.querySelector("[data-flow-desc]");
      wrap.querySelectorAll("[data-flow-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          idx = (idx + Number(btn.dataset.flowNav) + nodes.length) % nodes.length;
          nodes.forEach((n, i) => n.classList.toggle("is-active", i === idx));
          desc.innerHTML = flowDescs[idx];
        });
      });
    });

    // 20. Sequence diagram steps
    const seqTexts = [
      "<strong>Client → Identity Provider:</strong> Exchanges workload identity for a short-lived scoped access token.",
      "<strong>Gateway → Policy Service:</strong> Validates token claims and checks tool allowlist rules.",
      "<strong>API → Client:</strong> Returns filtered response and writes an immutable audit log entry.",
    ];
    document.querySelectorAll("[data-seq-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-seq-step]");
      const det = wrap.querySelector("[data-seq-detail]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-active", b === btn));
          det.innerHTML = seqTexts[Number(btn.dataset.seqStep)] || "";
        });
      });
    });

    // 21. Span waterfall inspector
    const wfTexts = [
      "<strong>Total Request (142 ms):</strong> End-to-end duration from gateway ingress to response return.",
      "<strong>Policy Check (24 ms):</strong> Evaluates identity claims and destination allowlists inline.",
      "<strong>Model Inference (98 ms):</strong> Generates response using scoped context after policy approval.",
    ];
    document.querySelectorAll("[data-wf-demo]").forEach((wrap) => {
      const rows = wrap.querySelectorAll("[data-wf]");
      const det = wrap.querySelector("[data-wf-detail]");
      rows.forEach((row) => {
        row.addEventListener("click", () => {
          rows.forEach((r) => r.classList.toggle("is-active", r === row));
          det.innerHTML = wfTexts[Number(row.dataset.wf)] || "";
        });
      });
    });

    // 22. State machine explorer
    const smTexts = [
      "<strong>Draft state:</strong> Rule is editable and not attached to any gateway. Next valid step: <em>Dry-run</em>.",
      "<strong>Dry-run state:</strong> Evaluates live traffic in shadow mode and records matches. Next valid step: <em>Enforced</em>.",
      "<strong>Enforced state:</strong> Actively blocks violating calls. Emergency fallback: <em>Rolled back</em>.",
      "<strong>Rolled back state:</strong> Reverts to previous verified policy revision while preserving audit logs.",
    ];
    document.querySelectorAll("[data-sm-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-sm]");
      const det = wrap.querySelector("[data-sm-detail]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-active", b === btn));
          det.innerHTML = smTexts[Number(btn.dataset.sm)] || "";
        });
      });
    });

    // 23. Role grid
    const roleTexts = [
      "<strong>Intake Agent:</strong> Parses user requests and documents. Holds zero write permissions to backend APIs.",
      "<strong>Data Agent:</strong> Runs parameterized read-only lookups scoped to the signed-in caller.",
      "<strong>Action Agent:</strong> Executes approved state changes only after gateway policy validation.",
    ];
    document.querySelectorAll("[data-role-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-role]");
      const det = wrap.querySelector("[data-role-detail]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-active", b === btn));
          det.innerHTML = roleTexts[Number(btn.dataset.role)] || "";
        });
      });
    });

    // 24. Parameter simulator
    document.querySelectorAll("[data-sim-demo]").forEach((wrap) => {
      const slider = wrap.querySelector("[data-sim-slider]");
      const strict = wrap.querySelector("[data-sim-strict]");
      const val = wrap.querySelector("[data-sim-val]");
      const verdict = wrap.querySelector("[data-sim-verdict]");
      const update = () => {
        const s = Number(slider.value);
        const cutoffBlock = strict.checked ? 55 : 75;
        const cutoffReview = strict.checked ? 30 : 45;
        val.textContent = `${s} / 100`;
        if (s >= cutoffBlock) {
          verdict.className = "demo-sim-verdict demo-sim-verdict--block";
          verdict.textContent = `Verdict: Block automatically (score ${s} ≥ ${cutoffBlock})`;
        } else if (s >= cutoffReview) {
          verdict.className = "demo-sim-verdict demo-sim-verdict--review";
          verdict.textContent = `Verdict: Route for human review (score ${s})`;
        } else {
          verdict.className = "demo-sim-verdict demo-sim-verdict--allow";
          verdict.textContent = `Verdict: Allow automatically (score ${s} < ${cutoffReview})`;
        }
      };
      slider.addEventListener("input", update);
      strict.addEventListener("change", update);
      update();
    });

    // 25. Data charts switcher
    document.querySelectorAll("[data-chart-demo]").forEach((wrap) => {
      const canvas = wrap.querySelector("[data-chart-canvas]");
      const btns = wrap.querySelectorAll("[data-chart-type]");
      canvas.innerHTML = renderChartSvg("bar");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-selected", b === btn));
          canvas.innerHTML = renderChartSvg(btn.dataset.chartType);
        });
      });
    });

    // 26. Multiple-choice check
    document.querySelectorAll("[data-mc-demo]").forEach((wrap) => {
      const btn = wrap.querySelector("[data-mc-check]");
      const fb = wrap.querySelector("[data-mc-feedback]");
      btn.addEventListener("click", () => {
        const picked = wrap.querySelector('input[name="demo-mc"]:checked');
        if (!picked) {
          fb.className = "demo-kc-feedback demo-kc-feedback--err";
          fb.textContent = "Select an option first.";
          return;
        }
        const ok = picked.value === "b";
        fb.className = `demo-kc-feedback ${ok ? "demo-kc-feedback--ok" : "demo-kc-feedback--err"}`;
        fb.textContent = ok
          ? "Correct! Short-lived tokens expire automatically and avoid static key management."
          : "Not quite—static or shared personal keys widen blast radius and rarely expire automatically.";
      });
    });

    // 27. Category sort check
    document.querySelectorAll("[data-sort-demo]").forEach((wrap) => {
      const btn = wrap.querySelector("[data-sort-check]");
      const fb = wrap.querySelector("[data-sort-feedback]");
      const sels = Array.from(wrap.querySelectorAll("[data-sort-ans]"));
      btn.addEventListener("click", () => {
        if (sels.some((s) => !s.value)) {
          fb.className = "demo-kc-feedback demo-kc-feedback--err";
          fb.textContent = "Choose a category for every item first.";
          return;
        }
        const ok = sels.every((s) => s.value === s.dataset.sortAns);
        fb.className = `demo-kc-feedback ${ok ? "demo-kc-feedback--ok" : "demo-kc-feedback--err"}`;
        fb.textContent = ok
          ? "All sorted correctly! Deny policies prevent actions; anomaly alerts detect patterns."
          : "One or more items are in the wrong bucket—hint: preventive stops actions before they run.";
      });
    });

    // 28. Sequence ordering check
    document.querySelectorAll("[data-order-demo]").forEach((wrap) => {
      const list = wrap.querySelector("[data-order-list]");
      const fb = wrap.querySelector("[data-order-feedback]");
      list.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-move]");
        if (!btn) return;
        const row = btn.closest(".demo-order-row");
        const dir = Number(btn.dataset.move);
        if (dir < 0 && row.previousElementSibling) {
          list.insertBefore(row, row.previousElementSibling);
        } else if (dir > 0 && row.nextElementSibling) {
          list.insertBefore(row.nextElementSibling, row);
        }
      });
      wrap.querySelector("[data-order-check]").addEventListener("click", () => {
        const ids = Array.from(list.querySelectorAll(".demo-order-row")).map((r) => r.dataset.orderId);
        const ok = ids.join(",") === "0,1,2";
        fb.className = `demo-kc-feedback ${ok ? "demo-kc-feedback--ok" : "demo-kc-feedback--err"}`;
        fb.textContent = ok
          ? "Correct order! Inventory first, validate in dry-run second, enforce third."
          : "Not in rollout order yet—start with Inventory, then Dry-run, then Enforcement.";
      });
    });

    // 29. Matching pairs
    document.querySelectorAll("[data-match-demo]").forEach((wrap) => {
      let pickedLeft = null;
      let matched = 0;
      const status = wrap.querySelector("[data-match-status]");
      const leftBtns = wrap.querySelectorAll("[data-match-left]");
      const rightBtns = wrap.querySelectorAll("[data-match-right]");
      leftBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          if (btn.classList.contains("is-matched")) return;
          pickedLeft = btn;
          leftBtns.forEach((b) => b.classList.toggle("is-selected", b === btn));
          status.textContent = `Selected "${btn.textContent}". Now click its matching definition.`;
        });
      });
      rightBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!pickedLeft || btn.classList.contains("is-matched")) return;
          if (pickedLeft.dataset.matchLeft === btn.dataset.matchRight) {
            pickedLeft.classList.remove("is-selected");
            pickedLeft.classList.add("is-matched");
            btn.classList.add("is-matched");
            pickedLeft = null;
            matched += 1;
            status.textContent = matched === leftBtns.length ? "All pairs matched!" : "Nice match! Pick the next term.";
          } else {
            status.textContent = "That pair doesn’t match—try the other definition.";
          }
        });
      });
      wrap.querySelector("[data-match-reset]").addEventListener("click", () => {
        pickedLeft = null;
        matched = 0;
        leftBtns.forEach((b) => b.classList.remove("is-selected", "is-matched"));
        rightBtns.forEach((b) => b.classList.remove("is-matched"));
        status.textContent = "Select a left item, then its match on the right.";
      });
    });

    // 30. Fill-in-the-blank
    document.querySelectorAll("[data-fib-demo]").forEach((wrap) => {
      const inp = wrap.querySelector("[data-fib-input]");
      const fb = wrap.querySelector("[data-fib-feedback]");
      wrap.querySelector("[data-fib-check]").addEventListener("click", () => {
        const norm = inp.value.trim().toLowerCase().replace(/\s+/g, "-");
        const ok = norm === "dry-run" || norm === "dryrun" || norm === "audit";
        fb.className = `demo-kc-feedback ${ok ? "demo-kc-feedback--ok" : "demo-kc-feedback--err"}`;
        fb.textContent = ok
          ? "Correct! Dry-run (or audit) mode lets you validate rules safely before enforcing."
          : "Try typing 'dry-run' (or 'audit').";
      });
    });

    // 31. GM3 Segmented button
    document.querySelectorAll("[data-seg-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-seg-opt]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-selected", b === btn));
        });
      });
    });

    // 32. GM3 Chips
    document.querySelectorAll("[data-chip-demo]").forEach((wrap) => {
      wrap.querySelectorAll("[data-filter-chip]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const sel = chip.classList.toggle("is-selected");
          const label = chip.textContent.replace(/^✓\s*/, "");
          chip.textContent = sel ? `✓ ${label}` : label;
        });
      });
      wrap.querySelectorAll("[data-removable-chip]").forEach((chip) => {
        chip.addEventListener("click", () => {
          chip.classList.add("hidden");
          showSnackbar("Removed sample tag chip.");
        });
      });
    });

    // 33. GM3 Selection controls
    document.querySelectorAll("[data-ctrl-demo]").forEach((wrap) => {
      const sw = wrap.querySelector("[data-ctrl-switch]");
      const range = wrap.querySelector("[data-ctrl-range]");
      const rVal = wrap.querySelector("[data-ctrl-range-val]");
      const status = wrap.querySelector("[data-ctrl-status]");
      sw.addEventListener("change", () => {
        status.textContent = `Enforcement switch is ${sw.checked ? "ON" : "OFF"}.`;
      });
      range.addEventListener("input", () => {
        rVal.textContent = `${range.value} min`;
      });
    });

    // 34. GM3 Dialog & Side Sheet openers
    document.querySelectorAll('[data-action="open-dialog"]').forEach((btn) => {
      btn.addEventListener("click", () => dom.dialog.classList.remove("hidden"));
    });
    document.querySelectorAll('[data-action="open-sidesheet"]').forEach((btn) => {
      btn.addEventListener("click", () => dom.sidesheet.classList.remove("hidden"));
    });

    // 35. GM3 Progress slider
    document.querySelectorAll("[data-prog-ind-demo]").forEach((wrap) => {
      const slider = wrap.querySelector("[data-pi-slider]");
      const pct = wrap.querySelector("[data-pi-pct]");
      const bar = wrap.querySelector("[data-pi-bar]");
      const ring = wrap.querySelector("[data-pi-ring]");
      const circum = 113.1;
      slider.addEventListener("input", () => {
        const v = Number(slider.value);
        pct.textContent = `${v}%`;
        bar.style.width = `${v}%`;
        ring.setAttribute("stroke-dashoffset", (circum * (1 - v / 100)).toFixed(1));
      });
    });

    // 36. Rich tooltip toggle
    document.querySelectorAll("[data-tooltip-demo]").forEach((wrap) => {
      const card = wrap.querySelector("[data-rich-tip]");
      wrap.querySelector('[data-action="toggle-rich-tip"]').addEventListener("click", () => {
        card.classList.toggle("hidden");
      });
    });

    // 37. Horizontal stepper & Navigation rail
    document.querySelectorAll("[data-stepper-demo]").forEach((wrap) => {
      const btns = Array.from(wrap.querySelectorAll("[data-step-btn]"));
      btns.forEach((btn, idx) => {
        btn.addEventListener("click", () => {
          btns.forEach((b, i) => {
            b.classList.toggle("is-done", i < idx);
            b.classList.toggle("is-active", i === idx);
          });
        });
      });
    });
    const railPanels = [
      "<strong style=\"font-family:var(--font-display);\">Home overview</strong><p class=\"demo-muted\" style=\"margin:4px 0 0;\">Compact navigation rail works well on tablet and desktop layouts without taking full sidebar width.</p>",
      "<strong style=\"font-family:var(--font-display);\">Lesson directory</strong><p class=\"demo-muted\" style=\"margin:4px 0 0;\">Lists modules and completion badges in one scannable destination.</p>",
      "<strong style=\"font-family:var(--font-display);\">Knowledge checks</strong><p class=\"demo-muted\" style=\"margin:4px 0 0;\">Collects formative quizzes and readiness checks across the course.</p>",
    ];
    document.querySelectorAll("[data-rail-demo]").forEach((wrap) => {
      const btns = wrap.querySelectorAll("[data-rail]");
      const panel = wrap.querySelector("[data-rail-panel]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.toggle("is-active", b === btn));
          panel.innerHTML = railPanels[Number(btn.dataset.rail)] || "";
        });
      });
    });
  }

  /* ----------------------------------------------------------------
     Scroll-Spy for Left TOC
     ---------------------------------------------------------------- */
  let spyObserver = null;
  function setupScrollSpy() {
    if (spyObserver) spyObserver.disconnect();
    const cards = document.querySelectorAll(".comp-card");
    if (!cards.length || typeof IntersectionObserver === "undefined") return;
    spyObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (!visible) return;
        const id = visible.target.id;
        dom.toc.querySelectorAll(".cat-nav-item-link").forEach((link) => {
          link.classList.toggle("is-active", link.dataset.tocId === id);
        });
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0.05 }
    );
    cards.forEach((c) => spyObserver.observe(c));
  }

  /* ----------------------------------------------------------------
     Top-Level Event Wiring
     ---------------------------------------------------------------- */
  dom.themeBtn.addEventListener("click", () => {
    const isDark = document.documentElement.classList.toggle("dark-mode");
    window.localStorage.setItem("crh-theme", isDark ? "dark" : "light");
  });

  dom.search.addEventListener("input", () => {
    state.query = dom.search.value.trim();
    dom.searchClear.classList.toggle("hidden", !state.query);
    renderCatalog();
  });

  dom.searchClear.addEventListener("click", () => {
    dom.search.value = "";
    state.query = "";
    dom.searchClear.classList.add("hidden");
    renderCatalog();
    dom.search.focus();
  });

  dom.filterGroup.querySelectorAll("[data-source]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.source = btn.dataset.source;
      dom.filterGroup.querySelectorAll("[data-source]").forEach((b) => {
        const sel = b === btn;
        b.classList.toggle("is-selected", sel);
        b.setAttribute("aria-pressed", String(sel));
      });
      renderCatalog();
    });
  });

  dom.resetBtn.addEventListener("click", () => {
    state.source = "all";
    state.query = "";
    dom.search.value = "";
    dom.searchClear.classList.add("hidden");
    dom.filterGroup.querySelectorAll("[data-source]").forEach((b) => {
      const sel = b.dataset.source === "all";
      b.classList.toggle("is-selected", sel);
      b.setAttribute("aria-pressed", String(sel));
    });
    renderCatalog();
  });

  // Dialog & Side Sheet close handlers
  const closeDialog = () => dom.dialog.classList.add("hidden");
  const closeSheet = () => dom.sidesheet.classList.add("hidden");
  dom.dialogCancel.addEventListener("click", closeDialog);
  dom.dialogConfirm.addEventListener("click", () => {
    closeDialog();
    showSnackbar("Sample policy mode updated.");
  });
  dom.dialog.addEventListener("click", (e) => {
    if (e.target === dom.dialog) closeDialog();
  });
  dom.sheetClose.addEventListener("click", closeSheet);
  dom.sheetDone.addEventListener("click", closeSheet);
  dom.sidesheet.addEventListener("click", (e) => {
    if (e.target === dom.sidesheet) closeSheet();
  });
  dom.snackbarDismiss.addEventListener("click", () => dom.snackbar.classList.add("hidden"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDialog();
      closeSheet();
    }
  });

  updateSourceCounts();
  renderCatalog();
})();
