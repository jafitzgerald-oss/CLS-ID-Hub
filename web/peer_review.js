(() => {
  "use strict";

  const SECTIONS = [
    {
      key: "p0",
      title: "P0: High priority",
      desc: "Correctness, accessibility, localization, broken visuals, or critical product naming",
    },
    {
      key: "p1",
      title: "P1: Medium priority",
      desc: "Clarity, OneCLS reusability, consistency, and moderate visual polish",
    },
    {
      key: "p2",
      title: "P2: Low priority",
      desc: "Optional nice-to-have polish",
    },
    {
      key: "tech",
      title: "TA check: Technical accuracy",
      desc: "Verified technical findings backed by at most 1 official docs.cloud.google.com link",
    },
  ];

  const ID_SUBCATEGORIES = [
    "localization",
    "accessibility",
    "pedagogy",
    "style & clarity",
    "visual",
    "alt text",
    "text",
    "UI",
    "graphics",
  ];
  const ID_STATUSES = ["Open", "In progress", "Resolved", "Won't fix"];
  const TA_STATUSES = ["Needs TA check", "Confirmed", "Not an issue", "Fixed"];

  const state = {
    reviews: [],
    activeRepoBranch: "",
    remoteBranchesLoaded: false,
    remoteBranches: [],
    dashFilter: "active",

    currentReview: null,
    currentPageSlug: "",
    leftTab: "preview",
    leftHidden: false,
    rightTab: "p0",
    catFilter: "all",
    hideResolved: false,
    warningsOnly: false,
    showCut: true,
    editingFindingId: null,
    selectedIds: new Set(),
    expandedSolutionIds: new Set(),
    pendingHighlight: null,
    iframeReadyUrl: "",
    lastApplyPreview: null,
    assetsCache: new Map(),
    lastAuditPrompt: "",
    pollTimer: null,
    pendingActionSaves: new Set(),
    splitSourceFinding: null,
    splitDraftItems: [],
  };

  const ICON_PROMPT_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c.7 4.4 2.6 6.3 7 7-4.4.7-6.3 2.6-7 7-.7-4.4-2.6-6.3-7-7 4.4-.7 6.3-2.6 7-7Z"/><path d="M18.5 14.5c.35 2.1 1.3 3.05 3.5 3.4-2.2.35-3.15 1.3-3.5 3.4-.35-2.1-1.3-3.05-3.5-3.4 2.2-.35 3.15-1.3 3.5-3.4Z"/><path d="M5.5 15.5c.25 1.5.9 2.15 2.5 2.4-1.6.25-2.25.9-2.5 2.4-.25-1.5-.9-2.15-2.5-2.4 1.6-.25 2.25-.9 2.5-2.4Z"/></svg>`;
  const ICON_SPLIT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.17-2.83L3 3"/><path d="m15 9 6-6"/></svg>`;
  const ICON_EDIT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>`;
  const ICON_CUT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>`;
  const ICON_RESTORE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`;
  const ICON_UNDO_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
  const ICON_CHEVRON_SVG = `<svg class="pr-solution-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`;

  const SOLUTION_ACTION_VERBS_RE = /^(?:adapt|add|align|apply|ask|bold|break|change|check|clarify|confirm|convert|create|cut|define|delete|describe|display|document|edit|enforce|ensure|expand|explain|expose|fix|grant|group|hide|hyphenate|include|inject|introduce|keep|link|list|make|mark|match|merge|move|name|narrow|nest|note|open|order|pair|parameterize|pass|pin|place|provide|put|register|remove|rename|reorder|replace|require|restrict|revise|rewrite|route|scope|separate|set|shorten|show|specify|spell|split|state|swap|switch|tighten|trim|turn|unexpand|update|use|validate|verify|wrap|write)\b/i;

  function capActionFirst(text) {
    const s = String(text || "").trim();
    if (!s) return "";
    return s[0] === s[0].toLowerCase() && s[0] !== s[0].toUpperCase()
      ? s[0].toUpperCase() + s.slice(1)
      : s;
  }

  function ensureActionPeriod(text) {
    const s = String(text || "").trim().replace(/;+$/, "").trim();
    if (!s) return "";
    if (/[.?!:]$/.test(s)) return s;
    if (s.length >= 2 && /["\u201d']$/.test(s) && /[.?!:]/.test(s[s.length - 2])) return s;
    return s + ".";
  }

  function splitSolutionActionsText(rawText) {
    const raw = String(rawText || "").trim();
    if (!raw) return [];

    const lines = raw.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
    const bulletLines = lines.filter((ln) => /^(?:[\u2022\-*]|\d+\.)\s+/.test(ln));
    if (bulletLines.length >= 2) {
      const header = /^(?:[\u2022\-*]|\d+\.)\s+/.test(lines[0]) ? "" : lines[0];
      if (!/\bfor example\b\s*:?\s*$/i.test(header)) {
        const cleaned = bulletLines
          .map((bl) => ensureActionPeriod(capActionFirst(bl.replace(/^(?:[\u2022\-*]|\d+\.)\s+/, ""))))
          .filter(Boolean);
        if (cleaned.length >= 2) return cleaned;
      }
    }

    const mParen = raw.match(/\(\s*or\s+([^()]{6,})\)/i);
    if (mParen) {
      const idx = mParen.index;
      const before = raw.slice(0, idx).trim();
      const alt = mParen[1].trim();
      const after = raw.slice(idx + mParen[0].length).trim();
      const isVerbAlt = SOLUTION_ACTION_VERBS_RE.test(alt);
      const isQuotedAlt = alt.startsWith('"') || alt.startsWith("\u201c");
      const quotedBefore = before.match(/["\u201c][^"\u201d]+["\u201d]/g) || [];
      if (!(quotedBefore.length >= 3 && !isVerbAlt)) {
        if (isVerbAlt) {
          if (/^,?\s*and\s+/i.test(after)) {
            const sharedAnd = " " + after.replace(/^,?\s*/, "");
            const o1 = ensureActionPeriod(capActionFirst(before + sharedAnd));
            const o2 = ensureActionPeriod(capActionFirst(alt + sharedAnd));
            if (o1 && o2 && o1 !== o2) return [o1, o2];
          } else {
            const tail = after && !after.startsWith(".") ? (after.startsWith(",") ? after : " " + after) : "";
            const o1 = ensureActionPeriod(capActionFirst(before + tail));
            const o2 = ensureActionPeriod(capActionFirst(alt + tail));
            if (o1 && o2 && o1 !== o2) return [o1, o2];
          }
        } else if (isQuotedAlt || /^(?:main|the|a|an|all)\b/i.test(alt)) {
          const mPrefix = before.match(/^((?:.*?\b)?(?:points\s+directly\s+to|to|with|as|specify|use)\s+)/i);
          if (mPrefix) {
            const prefix = mPrefix[1];
            const tail = after && !after.startsWith(".") ? (after.startsWith(",") ? after : " " + after) : "";
            const o1 = ensureActionPeriod(capActionFirst(before + tail));
            const o2 = ensureActionPeriod(capActionFirst(prefix + alt + tail));
            if (o1 && o2 && o1 !== o2) return [o1, o2];
          }
        }
      }
    }

    const mEither = raw.match(/\beither\s+(.+?)\s+or\s+(.+)$/i);
    if (mEither) {
      const prefix = raw.slice(0, mEither.index).trim();
      const optA = mEither[1].trim().replace(/,$/, "");
      const optB = mEither[2].trim();
      const o1 = ensureActionPeriod(capActionFirst(prefix ? `${prefix} ${optA}` : optA));
      const o2 = ensureActionPeriod(capActionFirst(prefix ? `${prefix} ${optB}` : optB));
      if (o1 && o2 && o1 !== o2) return [o1, o2];
    }

    const mCommaOr = raw.match(/(?:,|\))\s+or\s+((?:adapt|add|align|apply|ask|bold|break|change|check|clarify|confirm|convert|create|cut|define|delete|describe|display|document|edit|enforce|ensure|expand|explain|expose|fix|grant|group|hide|hyphenate|include|inject|introduce|keep|link|list|make|mark|match|merge|move|name|narrow|nest|note|open|order|pair|parameterize|pass|pin|place|provide|put|register|remove|rename|reorder|replace|require|restrict|revise|rewrite|route|scope|separate|set|shorten|show|specify|spell|split|state|swap|switch|tighten|trim|turn|unexpand|update|use|validate|verify|wrap|write)\b.+)$/i);
    if (mCommaOr) {
      const cutEnd = mCommaOr.index + (raw[mCommaOr.index] === ")" ? 1 : 0);
      const before = raw.slice(0, cutEnd).trim();
      const alt = mCommaOr[1].trim();
      const isAdjSeparate = /^separate\s+sentences?\b/i.test(alt);
      const isExampleList = /\b(?:such as|for example)\b[^.)]*$/i.test(before);
      if (!isAdjSeparate && !isExampleList) {
        const o1 = ensureActionPeriod(capActionFirst(before));
        const o2 = ensureActionPeriod(capActionFirst(alt));
        if (o1 && o2 && o1 !== o2) return [o1, o2];
      }
    }

    const mQlist = raw.match(/^(.+?\b(?:to|with|as)\s+)((?:["\u201c][^"\u201d]{2,80}["\u201d](?:,\s*|\s+))+or\s+["\u201c][^"\u201d]{2,80}["\u201d])(.*)$/i);
    if (mQlist) {
      const prefix = mQlist[1];
      const qgroup = mQlist[2];
      const tail = mQlist[3].trim();
      const quotedOpts = qgroup.match(/["\u201c][^"\u201d]{2,80}["\u201d]/g) || [];
      if (quotedOpts.length >= 2 && quotedOpts.length <= 4 && !/\b(?:such as|for example)\b/i.test(prefix)) {
        const tailS = !tail || tail === "." ? "" : tail.startsWith(",") ? tail : " " + tail;
        const opts = quotedOpts.map((q) => ensureActionPeriod(capActionFirst(prefix + q + tailS)));
        if (new Set(opts).size >= 2) return opts;
      }
    }

    return [];
  }

  function getDisplaySolutionActions(f) {
    if (!f) return [];
    const acts = Array.isArray(f.solution_actions) ? f.solution_actions.filter((a) => a && String(a.text || "").trim()) : [];
    if (f.solution_actions_custom && acts.length >= 1) return acts;
    if (acts.length >= 2) return acts;
    return [];
  }

  async function flushPendingActionSaves() {
    if (state.pendingActionSaves.size === 0) return;
    await Promise.allSettled(Array.from(state.pendingActionSaves));
  }

  function isFindingResolved(f) {
    if (!f) return false;
    return f.section === "tech" ? f.status === "Fixed" : f.status === "Resolved";
  }

  function isFindingOpenForTabCount(f) {
    if (!f || f.cut) return false;
    if (isFindingResolved(f)) return false;
    if (f.section === "tech") return f.status !== "Not an issue";
    return f.status !== "Won't fix";
  }

  function extractQuotedPhrases(issueText, solutionText) {
    const out = [];
    const seen = new Set();
    const sources = [String(issueText || ""), String(solutionText || "")];
    const dqRe = /["\u201c]([^"\u201d\n]{3,120})["\u201d]/g;
    const sqRe = /(?:^|[\s(])'([^'\n]{4,80})'(?:[\s.,:;)]|$)/g;
    sources.forEach((src) => {
      let m;
      dqRe.lastIndex = 0;
      while ((m = dqRe.exec(src)) !== null) {
        const phrase = m[1].trim();
        const key = phrase.toLowerCase();
        if (phrase.length >= 3 && !seen.has(key)) {
          seen.add(key);
          out.push(phrase);
        }
      }
      sqRe.lastIndex = 0;
      while ((m = sqRe.exec(src)) !== null) {
        const phrase = m[1].trim();
        const key = phrase.toLowerCase();
        if (phrase.length >= 4 && !seen.has(key)) {
          seen.add(key);
          out.push(phrase);
        }
      }
    });
    return out.slice(0, 8);
  }

  function extractSectionNum(locationText) {
    const m = String(locationText || "").match(/\bsection\s+(\d+)\b/i);
    return m ? parseInt(m[1], 10) : null;
  }

  const els = {
    dashboardView: document.getElementById("pr-dashboard-view"),
    studioView: document.getElementById("pr-studio-view"),
    dashError: document.getElementById("pr-dash-error"),
    dashRefreshBtn: document.getElementById("pr-dash-refresh-btn"),
    startNewBtn: document.getElementById("pr-start-new-btn"),
    emptyStartBtn: document.getElementById("pr-empty-start-btn"),
    kpiActive: document.getElementById("pr-kpi-active"),
    kpiPages: document.getElementById("pr-kpi-pages"),
    kpiFindings: document.getElementById("pr-kpi-findings"),
    kpiWorktrees: document.getElementById("pr-kpi-worktrees"),
    countActive: document.getElementById("pr-count-active"),
    countArchived: document.getElementById("pr-count-archived"),
    countAll: document.getElementById("pr-count-all"),
    dashTableWrap: document.getElementById("pr-dash-table-wrap"),
    dashTbody: document.getElementById("pr-dash-tbody"),
    dashEmpty: document.getElementById("pr-dash-empty"),
    activeRepoBranch: document.getElementById("pr-active-repo-branch"),

    studioBackBtn: document.getElementById("pr-studio-back-btn"),
    studioTitle: document.getElementById("pr-studio-title"),
    studioCode: document.getElementById("pr-studio-code"),
    studioWtStatus: document.getElementById("pr-studio-wt-status"),
    studioGsheetLink: document.getElementById("pr-studio-gsheet-link"),
    studioExportBtn: document.getElementById("pr-studio-export-btn"),
    studioPrecheckBtn: document.getElementById("pr-studio-precheck-btn"),
    studioJetskiBtn: document.getElementById("pr-studio-jetski-btn"),
    studioToggleLeftBtn: document.getElementById("pr-studio-toggle-left-btn"),

    pageSelect: document.getElementById("pr-page-select"),
    pagePrevBtn: document.getElementById("pr-page-prev-btn"),
    pageNextBtn: document.getElementById("pr-page-next-btn"),
    pagePosition: document.getElementById("pr-page-position"),
    addManualTabBtn: document.getElementById("pr-add-manual-tab-btn"),
    fixModeSelect: document.getElementById("pr-fix-mode-select"),
    undoApplyBtn: document.getElementById("pr-undo-apply-btn"),
    modePill: document.getElementById("pr-mode-pill"),

    studioBanner: document.getElementById("pr-studio-banner"),
    studioBannerContent: document.getElementById("pr-studio-banner-content"),
    studioBannerClose: document.getElementById("pr-studio-banner-close"),

    splitShell: document.getElementById("pr-split-shell"),
    leftPane: document.getElementById("pr-left-pane"),
    splitDivider: document.getElementById("pr-split-divider"),
    rightPane: document.getElementById("pr-right-pane"),
    assetsCount: document.getElementById("pr-assets-count"),
    prechecksCount: document.getElementById("pr-prechecks-count"),
    ltabPreview: document.getElementById("pr-ltab-preview"),
    ltabAssets: document.getElementById("pr-ltab-assets"),
    ltabParity: document.getElementById("pr-ltab-parity"),
    previewFilename: document.getElementById("pr-preview-filename"),
    previewReloadBtn: document.getElementById("pr-preview-reload-btn"),
    previewNewtabLink: document.getElementById("pr-preview-newtab-link"),
    previewEmpty: document.getElementById("pr-preview-empty"),
    previewEmptyTitle: document.getElementById("pr-preview-empty-title"),
    previewEmptyDesc: document.getElementById("pr-preview-empty-desc"),
    remountWtBtn: document.getElementById("pr-remount-wt-btn"),
    previewIframe: document.getElementById("pr-preview-iframe"),
    assetsList: document.getElementById("pr-assets-list"),
    recheckParityBtn: document.getElementById("pr-recheck-parity-btn"),
    paritySummary: document.getElementById("pr-parity-summary"),
    parityWarnings: document.getElementById("pr-parity-warnings"),
    parityPages: document.getElementById("pr-parity-pages"),
    runPagePrecheckBtn: document.getElementById("pr-run-page-precheck-btn"),
    precheckMeta: document.getElementById("pr-precheck-meta"),
    prechecksList: document.getElementById("pr-prechecks-list"),

    catFilterGroup: document.getElementById("pr-cat-filter-group"),
    filterHideResolved: document.getElementById("pr-filter-hide-resolved"),
    filterWarningsOnly: document.getElementById("pr-filter-warnings-only"),
    filterShowCut: document.getElementById("pr-filter-show-cut"),
    guardrailSummary: document.getElementById("pr-guardrail-summary"),
    addFindingBtn: document.getElementById("pr-add-finding-btn"),
    selectAllBtn: document.getElementById("pr-select-all-btn"),
    selectAutofixBtn: document.getElementById("pr-select-autofix-btn"),
    selectClearBtn: document.getElementById("pr-select-clear-btn"),
    selectedCount: document.getElementById("pr-selected-count"),
    bulkPromptBtn: document.getElementById("pr-bulk-prompt-btn"),
    bulkApplyBtn: document.getElementById("pr-bulk-apply-btn"),
    findingsScroll: document.getElementById("pr-findings-scroll"),
    currentPageTitle: document.getElementById("pr-current-page-title"),
    currentPageMeta: document.getElementById("pr-current-page-meta"),
    removeManualTabBtn: document.getElementById("pr-remove-manual-tab-btn"),
    sectionsContainer: document.getElementById("pr-sections-container"),
    rtabCounts: {
      p0: document.getElementById("pr-rtab-count-p0"),
      p1: document.getElementById("pr-rtab-count-p1"),
      p2: document.getElementById("pr-rtab-count-p2"),
      tech: document.getElementById("pr-rtab-count-tech"),
      all: document.getElementById("pr-rtab-count-all"),
    },

    newModal: document.getElementById("pr-new-modal"),
    newForm: document.getElementById("pr-new-form"),
    newError: document.getElementById("pr-new-error"),
    inputCmUrl: document.getElementById("pr-input-cm-url"),
    inputCode: document.getElementById("pr-input-code"),
    inputBranch: document.getElementById("pr-input-branch"),
    inputGdoc: document.getElementById("pr-input-gdoc"),
    newSubmitBtn: document.getElementById("pr-new-submit-btn"),

    auditModal: document.getElementById("pr-audit-modal"),
    auditError: document.getElementById("pr-audit-error"),
    auditPageName: document.getElementById("pr-audit-page-name"),
    auditCourseCount: document.getElementById("pr-audit-course-count"),
    auditResultBox: document.getElementById("pr-audit-result-box"),
    auditResultMsg: document.getElementById("pr-audit-result-msg"),
    auditOpenLink: document.getElementById("pr-audit-open-link"),
    auditCopyBtn: document.getElementById("pr-audit-copy-btn"),
    auditLaunchBtn: document.getElementById("pr-audit-launch-btn"),

    applyModal: document.getElementById("pr-apply-modal"),
    applyError: document.getElementById("pr-apply-error"),
    applyLockBanner: document.getElementById("pr-apply-lock-banner"),
    applyAutoSec: document.getElementById("pr-apply-auto-sec"),
    applyAutoCount: document.getElementById("pr-apply-auto-count"),
    applyTargetPath: document.getElementById("pr-apply-target-path"),
    applyAutoList: document.getElementById("pr-apply-auto-list"),
    applyJetskiSec: document.getElementById("pr-apply-jetski-sec"),
    applyJetskiCount: document.getElementById("pr-apply-jetski-count"),
    applyJetskiList: document.getElementById("pr-apply-jetski-list"),
    applyPromptText: document.getElementById("pr-apply-prompt-text"),
    applyCopyPromptBtn: document.getElementById("pr-apply-copy-prompt-btn"),
    applyOpenJetskiLink: document.getElementById("pr-apply-open-jetski-link"),
    applyExecuteBtn: document.getElementById("pr-apply-execute-btn"),

    promptModal: document.getElementById("pr-prompt-modal"),
    promptModalTitle: document.getElementById("pr-prompt-modal-title"),
    promptModalSub: document.getElementById("pr-prompt-modal-sub"),
    promptTextarea: document.getElementById("pr-prompt-textarea"),
    promptOpenLink: document.getElementById("pr-prompt-open-link"),
    promptCopyBtn: document.getElementById("pr-prompt-copy-btn"),

    exportModal: document.getElementById("pr-export-modal"),
    exportForm: document.getElementById("pr-export-form"),
    exportError: document.getElementById("pr-export-error"),
    exportSummary: document.getElementById("pr-export-summary"),
    exportTitleWrap: document.getElementById("pr-export-title-wrap"),
    exportTitleInput: document.getElementById("pr-export-title-input"),
    exportIdWrap: document.getElementById("pr-export-id-wrap"),
    exportIdInput: document.getElementById("pr-export-id-input"),
    exportResult: document.getElementById("pr-export-result"),
    exportSubmitBtn: document.getElementById("pr-export-submit-btn"),

    manualTabModal: document.getElementById("pr-manual-tab-modal"),
    manualTabForm: document.getElementById("pr-manual-tab-form"),
    manualTabInput: document.getElementById("pr-manual-tab-input"),

    splitModal: document.getElementById("pr-split-modal"),
    splitForm: document.getElementById("pr-split-form"),
    splitError: document.getElementById("pr-split-error"),
    splitSourceDetails: document.getElementById("pr-split-source-details"),
    splitSourceLoc: document.getElementById("pr-split-source-loc"),
    splitSourceBody: document.getElementById("pr-split-source-body"),
    splitCountLabel: document.getElementById("pr-split-count-label"),
    splitAutosplitBtn: document.getElementById("pr-split-autosplit-btn"),
    splitAddRowBtn: document.getElementById("pr-split-add-row-btn"),
    splitItemsList: document.getElementById("pr-split-items-list"),
    splitFootNote: document.getElementById("pr-split-foot-note"),
    splitSubmitBtn: document.getElementById("pr-split-submit-btn"),

    imgModal: document.getElementById("pr-img-modal"),
    imgModalTitle: document.getElementById("pr-img-modal-title"),
    imgModalSrc: document.getElementById("pr-img-modal-src"),
    imgModalImg: document.getElementById("pr-img-modal-img"),
    imgModalAlt: document.getElementById("pr-img-modal-alt"),
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isInJetskiSidecar() {
    return Boolean(window.sidecar && window.sidecar.ui);
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function showModal(el) {
    if (el) el.classList.remove("hidden");
  }

  function hideModal(el) {
    if (el) el.classList.add("hidden");
  }

  function showStudioBanner(htmlContent) {
    els.studioBannerContent.innerHTML = htmlContent;
    els.studioBanner.classList.remove("hidden");
  }

  function hideStudioBanner() {
    els.studioBanner.classList.add("hidden");
  }

  async function copyTextToClipboard(text, btnEl, defaultLabel = "Copy prompt") {
    try {
      await navigator.clipboard.writeText(text);
      if (btnEl) {
        btnEl.textContent = "Copied";
        setTimeout(() => { btnEl.textContent = defaultLabel; }, 1800);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function checkClientGuardrails(finding) {
    if (finding.cut) return [];
    const warns = [];
    const section = finding.section || "p1";
    const category = finding.category || "Writing";
    const loc = String(finding.location || "");
    const issue = String(finding.issue || "");
    const sol = String(finding.suggested_solution || "");
    const links = Array.isArray(finding.issue_links) ? finding.issue_links : [];
    const combined = [loc, issue, sol, ...links.map((l) => l.label || "")].join("\n");

    if (combined.includes("\u2014")) {
      warns.push("Em dash found. Replace with a comma, colon, parentheses, or separate sentence.");
    }
    if (/\bconsider\b/i.test(sol)) {
      warns.push("Uses 'Consider'. Rewrite as a direct imperative instruction (for example, 'Replace...' or 'Update...').");
    }
    if (category !== "Technical accuracy" && section !== "tech") {
      if (/\b\d+px\b|<\/?(?:div|span|p|button|svg|details|summary|table)\b|border-radius|cursor:\s*pointer|font-size|background-color/i.test(issue + "\n" + sol)) {
        warns.push("Technical CSS/HTML/px jargon detected in ID review feedback. Use plain English instead.");
      }
    }
    const validLinks = links.filter((l) => l && String(l.url || "").trim());
    if (section === "tech" && validLinks.length > 1) {
      warns.push("TA check rows should have at most 1 official docs.cloud.google.com link.");
    }
    validLinks.forEach((l) => {
      const u = String(l.url || "").trim();
      if (!u.startsWith("https://docs.cloud.google.com/")) {
        warns.push(`Source link must start with https://docs.cloud.google.com/ (got: ${u}).`);
      }
    });
    return warns;
  }

  function pillClassForCategory(cat) {
    if (cat === "Images") return "pr-pill pr-pill--images";
    if (cat === "Component") return "pr-pill pr-pill--component";
    if (cat === "Technical accuracy") return "pr-pill pr-pill--blue";
    return "pr-pill pr-pill--writing";
  }

  function pillClassForStatus(st) {
    if (st === "Resolved" || st === "Fixed") return "pr-pill pr-pill--images";
    if (st === "In progress") return "pr-pill pr-pill--blue";
    if (st === "Confirmed") return "pr-pill pr-pill--red";
    if (st === "Needs TA check") return "pr-pill pr-pill--amber";
    if (st === "Won't fix" || st === "Not an issue") return "pr-pill pr-pill--closed";
    return "pr-pill pr-pill--open";
  }

  function pillClassForPriority(prio) {
    if (prio === "P0") return "pr-pill pr-pill--red";
    if (prio === "P1") return "pr-pill pr-pill--amber";
    return "pr-pill pr-pill--blue";
  }

  // -------------------------------------------------------------------------
  // Dashboard
  // -------------------------------------------------------------------------

  async function loadDashboard() {
    els.dashError.classList.add("hidden");
    try {
      const data = await apiJson("/api/peer-reviews");
      state.reviews = data.reviews || [];
      state.activeRepoBranch = data.active_repo_branch || "unknown";
      renderDashboard();
    } catch (err) {
      els.dashError.textContent = err.message;
      els.dashError.classList.remove("hidden");
    }
  }

  function renderDashboard() {
    const active = state.reviews.filter((r) => r.status === "active");
    const archived = state.reviews.filter((r) => r.status === "archived");

    els.countActive.textContent = String(active.length);
    els.countArchived.textContent = String(archived.length);
    els.countAll.textContent = String(state.reviews.length);
    els.activeRepoBranch.textContent = state.activeRepoBranch || "local checkout";

    const totalPages = active.reduce((acc, r) => acc + (r.page_count || 0), 0);
    const auditedPages = active.reduce((acc, r) => acc + (r.audited_pages || 0), 0);
    const openFindings = active.reduce((acc, r) => acc + ((r.counts && r.counts.total) || 0), 0);
    const mountedWts = state.reviews.filter((r) => r.worktree && r.worktree.exists).length;

    els.kpiActive.textContent = String(active.length);
    els.kpiPages.textContent = `${auditedPages} / ${totalPages}`;
    els.kpiFindings.textContent = String(openFindings);
    els.kpiWorktrees.textContent = String(mountedWts);

    document.querySelectorAll("[data-dash-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.dashFilter === state.dashFilter);
    });

    const filtered = state.reviews.filter((r) => {
      if (state.dashFilter === "all") return true;
      return r.status === state.dashFilter;
    });

    els.dashTbody.innerHTML = "";
    if (filtered.length === 0) {
      els.dashTableWrap.classList.add("hidden");
      els.dashEmpty.classList.remove("hidden");
      return;
    }

    els.dashTableWrap.classList.remove("hidden");
    els.dashEmpty.classList.add("hidden");

    filtered.forEach((r) => {
      const tr = document.createElement("tr");
      const parity = r.parity || {};
      const counts = r.counts || {};
      const wt = r.worktree || {};
      const gs = r.google_sheet || {};
      const fm = r.fix_mode || {};

      let parityHtml = `<span class="pr-status-inline pr-text-navy"><span class="pr-dot pr-dot--blue"></span>Branch preview</span>`;
      if (parity.mode === "gcs_vs_github") {
        if (parity.all_matched) {
          parityHtml = `<span class="pr-status-inline pr-text-green"><span class="pr-dot pr-dot--green"></span>${parity.matched_count}/${parity.total_gcs} GCS matched</span>`;
        } else {
          parityHtml = `<span class="pr-status-inline pr-text-amber"><span class="pr-dot pr-dot--amber"></span>${parity.matched_count}/${parity.total_gcs} matched</span>`;
        }
      }
      const hygieneLine =
        parity.hygiene_warnings && parity.hygiene_warnings.length > 0
          ? `<div class="pr-cell-sub pr-text-amber">${escapeHtml(parity.hygiene_warnings[0])}</div>`
          : "";

      let sourceCell = "";
      if (fm.desk_path) {
        sourceCell = `<code class="pr-code">${escapeHtml(fm.desk_path)}</code><div class="pr-cell-sub">${fm.mode === "desk" ? "Fix mode unlocked" : "Desk linked (Read-only default)"}</div>`;
      } else if (wt.exists) {
        sourceCell = `<code class="pr-code">${escapeHtml(wt.path)}</code><div class="pr-cell-sub">Detached, read-only</div>`;
      } else {
        sourceCell = `<span class="pr-text-navy">Worktree removed</span><div class="pr-cell-sub">Saved findings intact</div>`;
      }

      const wtBtnLabel = wt.exists ? "Remove /tmp" : "Mount /tmp";
      const wtBtnAction = wt.exists ? "remove-wt" : "ensure-wt";
      const archiveLabel = r.status === "archived" ? "Restore" : "Archive";

      tr.innerHTML = `
        <td>
          <div class="pr-course-name">${escapeHtml(r.course_title)}</div>
          <div class="pr-course-sub">
            <code class="pr-code-pill">${escapeHtml(r.course_code)}</code>
            <span class="tabular-nums">${r.page_count} lesson${r.page_count === 1 ? "" : "s"}</span>
            ${gs.spreadsheet_url ? `<a class="pr-btn-link" href="${escapeHtml(gs.spreadsheet_url)}" target="_blank" rel="noopener">Google Sheet</a>` : ""}
            ${r.google_doc && r.google_doc.doc_url ? `<a class="pr-btn-link" href="${escapeHtml(r.google_doc.doc_url)}" target="_blank" rel="noopener">Google Doc</a>` : ""}
          </div>
        </td>
        <td>
          ${parityHtml}
          <div class="pr-cell-sub"><code class="pr-code">${escapeHtml(parity.matched_branch || wt.branch || "unknown")}</code></div>
          ${hygieneLine}
        </td>
        <td class="tabular-nums">
          <div>${r.audited_pages} / ${r.page_count} pages audited</div>
          ${counts.guardrail_warnings > 0 ? `<div class="pr-cell-sub pr-text-amber">${counts.guardrail_warnings} guardrail warning${counts.guardrail_warnings === 1 ? "" : "s"}</div>` : `<div class="pr-cell-sub pr-text-green">0 guardrail warnings</div>`}
        </td>
        <td class="tabular-nums">
          <div>${counts.p0 || 0} P0 · ${counts.p1 || 0} P1 · ${counts.p2 || 0} P2</div>
          <div class="pr-cell-sub">${counts.tech || 0} TA check${counts.cut ? ` · ${counts.cut} cut` : ""}</div>
        </td>
        <td>${sourceCell}</td>
        <td class="pr-col-right">
          <div class="pr-row-actions">
            <button class="pr-btn pr-btn-primary pr-btn-xs" type="button" data-row-action="open" data-code="${escapeHtml(r.course_code)}">Open studio</button>
            <button class="pr-btn pr-btn-outlined pr-btn-xs" type="button" data-row-action="${wtBtnAction}" data-code="${escapeHtml(r.course_code)}">${wtBtnLabel}</button>
            <button class="pr-btn pr-btn-outlined pr-btn-xs" type="button" data-row-action="toggle-archive" data-code="${escapeHtml(r.course_code)}" data-status="${escapeHtml(r.status)}">${archiveLabel}</button>
          </div>
        </td>
      `;
      els.dashTbody.appendChild(tr);
    });
  }

  async function loadRemoteBranchesOnce() {
    if (state.remoteBranchesLoaded) return;
    try {
      const data = await apiJson("/api/peer-reviews/branches");
      state.remoteBranches = data.branches || [];
      state.remoteBranchesLoaded = true;
      const cur = els.inputBranch.value;
      els.inputBranch.innerHTML = `<option value="">Auto-match against GCS (recommended)</option>`;
      state.remoteBranches.forEach((b) => {
        const opt = document.createElement("option");
        opt.value = b.name;
        opt.textContent = `origin/${b.name}`;
        els.inputBranch.appendChild(opt);
      });
      if (cur) els.inputBranch.value = cur;
    } catch (_) {
      // Keep auto-match option if offline
    }
  }

  function openNewReviewModal() {
    els.newError.classList.add("hidden");
    showModal(els.newModal);
    loadRemoteBranchesOnce();
    els.inputCmUrl.focus();
  }

  // -------------------------------------------------------------------------
  // Studio View
  // -------------------------------------------------------------------------

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      if (!state.currentReview || els.studioView.classList.contains("hidden") || state.editingFindingId) {
        return;
      }
      try {
        const code = state.currentReview.course_code;
        const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(code)}`);
        if (data.review && data.review.file_mtime !== state.currentReview.file_mtime) {
          state.currentReview = data.review;
          state.assetsCache.clear();
          renderStudio({ reloadIframe: true });
        }
      } catch (_) {
        // Ignore transient poll errors
      }
    }, 5000);
  }

  async function openStudio(courseCode, preferredSlug = "") {
    stopPolling();
    try {
      const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(courseCode)}`);
      state.currentReview = data.review;
      const pages = state.currentReview.pages || [];
      if (preferredSlug && pages.some((p) => p.slug === preferredSlug)) {
        state.currentPageSlug = preferredSlug;
      } else {
        state.currentPageSlug = pages.length > 0 ? pages[0].slug : "";
      }
      state.editingFindingId = null;
      state.selectedIds.clear();
      els.dashboardView.classList.add("hidden");
      els.studioView.classList.remove("hidden");
      hideStudioBanner();
      renderStudio({ reloadIframe: true });
      startPolling();

      const ja = state.currentReview.jetski_audit;
      if (ja && ja.open_url && ja.started_at) {
        const ageMs = Date.now() - new Date(ja.started_at).getTime();
        if (ageMs < 30 * 60 * 1000) {
          showStudioBanner(
            `<span>Jetski audit session linked (${escapeHtml(ja.scope === "course" ? "Full course" : ja.page_slug || "page")}). Newly written findings appear automatically.</span>` +
            `<a class="pr-btn-link" href="${escapeHtml(ja.open_url)}" target="_blank" rel="noopener">Open Jetski chat</a>`
          );
        }
      }
    } catch (err) {
      window.location.hash = "#/";
      els.dashError.textContent = err.message;
      els.dashError.classList.remove("hidden");
    }
  }

  function getCurrentPage() {
    if (!state.currentReview) return null;
    const pages = state.currentReview.pages || [];
    return pages.find((p) => p.slug === state.currentPageSlug) || pages[0] || null;
  }

  function navigateToPageSlug(slug) {
    const rev = state.currentReview;
    if (!rev || !slug || state.currentPageSlug === slug) return;
    state.currentPageSlug = slug;
    state.editingFindingId = null;
    state.selectedIds.clear();
    state.pendingHighlight = null;
    window.location.hash = `#/${encodeURIComponent(rev.course_code)}/${encodeURIComponent(slug)}`;
    renderStudio({ reloadIframe: true });
    if (els.findingsScroll) els.findingsScroll.scrollTop = 0;
  }

  function renderStudio({ reloadIframe = false } = {}) {
    const rev = state.currentReview;
    if (!rev) return;

    document.title = `${rev.course_code} Peer Review | CLS ID Hub`;
    els.studioTitle.textContent = rev.course_title || rev.course_code;
    els.studioCode.textContent = rev.course_code;

    const wt = rev.worktree || {};
    const fm = rev.fix_mode || { mode: "readonly" };
    if (fm.mode === "desk" && fm.desk_label) {
      els.studioWtStatus.innerHTML = `<span class="pr-dot pr-dot--blue"></span><span class="pr-text-blue">Fix mode: ${escapeHtml(fm.desk_label)}</span>`;
      els.modePill.textContent = `Fix mode: ${fm.desk_label}`;
      els.modePill.className = "pr-ro-label pr-ro-label--fix";
    } else if (wt.source_available || wt.exists) {
      const srcLabel = fm.desk_label || wt.branch || "/tmp";
      els.studioWtStatus.innerHTML = `<span class="pr-dot pr-dot--green"></span><span class="pr-text-green">Read-only: ${escapeHtml(srcLabel)}</span>`;
      els.modePill.textContent = "Read-only";
      els.modePill.className = "pr-ro-label";
    } else {
      els.studioWtStatus.innerHTML = `<span class="pr-dot pr-dot--amber"></span><span class="pr-text-amber">Source unmounted</span>`;
      els.modePill.textContent = "Unmounted";
      els.modePill.className = "pr-ro-label";
    }

    const gs = rev.google_sheet || {};
    if (gs.spreadsheet_url) {
      els.studioGsheetLink.href = gs.spreadsheet_url;
      els.studioGsheetLink.classList.remove("hidden");
    } else {
      els.studioGsheetLink.classList.add("hidden");
    }

    renderLessonNav();
    renderFixModeSelector();
    renderLeftPane({ reloadIframe });
    renderRightPane();
  }

  function renderLessonNav() {
    const rev = state.currentReview;
    const pages = (rev && rev.pages) || [];
    els.pageSelect.innerHTML = "";
    let curIdx = 0;

    pages.forEach((p, idx) => {
      const activeCount = (p.findings || []).filter((f) => !f.cut).length;
      const opt = document.createElement("option");
      opt.value = p.slug;
      opt.textContent = `${p.tab_title} (${activeCount})`;
      if (p.slug === state.currentPageSlug) {
        opt.selected = true;
        curIdx = idx;
      }
      els.pageSelect.appendChild(opt);
    });

    els.pagePrevBtn.disabled = pages.length === 0 || curIdx <= 0;
    els.pageNextBtn.disabled = pages.length === 0 || curIdx >= pages.length - 1;
    els.pagePosition.textContent = pages.length > 0 ? `${curIdx + 1} of ${pages.length}` : "0 of 0";
  }

  function renderFixModeSelector() {
    const rev = state.currentReview;
    if (!rev) return;
    const fm = rev.fix_mode || {};
    const mode = fm.mode || "readonly";
    const desks = fm.matching_desks || [];

    els.fixModeSelect.innerHTML = "";
    const roOpt = document.createElement("option");
    roOpt.value = "readonly";
    roOpt.textContent = "Read-only review";
    els.fixModeSelect.appendChild(roOpt);

    desks.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = `desk::${d.path}`;
      opt.textContent = `Fix mode: ${d.short_label} (${d.branch || "branch"})`;
      els.fixModeSelect.appendChild(opt);
    });

    if (mode === "desk" && fm.desk_path) {
      els.fixModeSelect.value = `desk::${fm.desk_path}`;
    } else {
      els.fixModeSelect.value = "readonly";
    }

    const undoAvailable = Boolean(fm.undo && fm.undo.available);
    els.undoApplyBtn.classList.toggle("hidden", !undoAvailable);
    if (undoAvailable) {
      els.undoApplyBtn.textContent = `Undo last apply (${fm.undo.applied_count || 1})`;
    }
  }

  function setLeftTab(tab) {
    state.leftTab = tab;
    document.querySelectorAll(".pr-ltab").forEach((b) => {
      const active = b.dataset.ltab === tab;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    els.ltabPreview.classList.toggle("hidden", tab !== "preview");
    els.ltabAssets.classList.toggle("hidden", tab !== "assets");
    els.ltabParity.classList.toggle("hidden", tab !== "parity");
    if (tab === "assets") {
      loadAndRenderAssets();
    }
  }

  function renderLeftPane({ reloadIframe = false } = {}) {
    const rev = state.currentReview;
    const page = getCurrentPage();
    const wt = (rev && rev.worktree) || {};
    const hasSource = Boolean(wt.source_available || wt.exists);

    const preItems = (page && page.prechecks && page.prechecks.items) || [];
    els.prechecksCount.textContent = `(${preItems.length})`;

    if (!page || !page.filename) {
      els.previewFilename.textContent = page && page.is_manual ? "Manual review tab (no HTML file)" : "No HTML file";
      els.previewNewtabLink.classList.add("hidden");
      els.previewReloadBtn.classList.add("hidden");
      els.previewIframe.classList.add("hidden");
      els.previewEmpty.classList.remove("hidden");
      els.previewEmptyTitle.textContent = page && page.is_manual ? `${page.tab_title} (manual tab)` : "No HTML file linked";
      els.previewEmptyDesc.textContent = page && page.is_manual
        ? "Use the right pane to log findings for this manual tab (such as a hands-on lab or Knowledge Check)."
        : "This page does not have a local HTML file in the linked Desk or worktree.";
      els.remountWtBtn.classList.add("hidden");
    } else if (!hasSource) {
      els.previewFilename.textContent = page.filename;
      els.previewNewtabLink.classList.add("hidden");
      els.previewReloadBtn.classList.add("hidden");
      els.previewIframe.classList.add("hidden");
      els.previewEmpty.classList.remove("hidden");
      els.previewEmptyTitle.textContent = "Preview source is not mounted";
      els.previewEmptyDesc.textContent = `Remount ${wt.path || "/tmp/review-" + rev.course_code} from ${wt.branch || "origin"} to inspect the live HTML and images.`;
      els.remountWtBtn.classList.remove("hidden");
    } else {
      const frameUrl = `/peer-review-frame/${encodeURIComponent(rev.course_code)}/${encodeURIComponent(page.filename)}`;
      els.previewFilename.textContent = page.filename;
      els.previewNewtabLink.href = frameUrl;
      els.previewNewtabLink.classList.remove("hidden");
      els.previewReloadBtn.classList.remove("hidden");
      els.previewEmpty.classList.add("hidden");
      els.previewIframe.classList.remove("hidden");
      if (reloadIframe || els.previewIframe.dataset.loadedUrl !== frameUrl) {
        if (els.previewIframe.dataset.loadedUrl !== frameUrl) {
          state.pendingHighlight = null;
        }
        state.iframeReadyUrl = "";
        els.previewIframe.dataset.loadedUrl = frameUrl;
        els.previewIframe.src = frameUrl + `?t=${Date.now()}`;
      }
    }

    renderParityAndPrechecks();
    loadAndRenderAssets();
  }

  async function loadAndRenderAssets() {
    const rev = state.currentReview;
    const page = getCurrentPage();
    const wt = (rev && rev.worktree) || {};
    if (!rev || !page || !page.filename || !(wt.source_available || wt.exists)) {
      els.assetsCount.textContent = "(0)";
      els.assetsList.innerHTML = `<div class="pr-asset-row"><span class="pr-text-navy">No HTML images available for this tab.</span></div>`;
      return;
    }
    const cacheKey = `${rev.course_code}::${page.filename}`;
    let payload = state.assetsCache.get(cacheKey);
    if (!payload) {
      try {
        payload = await apiJson(
          `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/assets?file=${encodeURIComponent(page.filename)}`
        );
        state.assetsCache.set(cacheKey, payload);
      } catch (err) {
        els.assetsCount.textContent = "(0)";
        els.assetsList.innerHTML = `<div class="pr-asset-row"><span class="pr-text-red">${escapeHtml(err.message)}</span></div>`;
        return;
      }
    }

    const images = payload.images || [];
    els.assetsCount.textContent = `(${images.length})`;
    els.assetsList.innerHTML = "";
    if (images.length === 0) {
      els.assetsList.innerHTML = `<div class="pr-asset-row"><span class="pr-text-navy">No &lt;img&gt; elements found on this page.</span></div>`;
      return;
    }

    images.forEach((img) => {
      const row = document.createElement("div");
      row.className = "pr-asset-row";
      const lenClass = img.alt_length > 125 ? "pr-text-red" : "pr-text-navy";
      const warnsHtml = (img.warnings || [])
        .map((w) => `<div class="pr-asset-warn">${escapeHtml(w)}</div>`)
        .join("");

      const thumbHtml = img.preview_url
        ? `<button class="pr-asset-thumb-btn" type="button" title="Inspect image full size"><img src="${escapeHtml(img.preview_url)}" alt="" /></button>`
        : `<div class="pr-asset-thumb-btn"><span class="pr-text-navy">Missing</span></div>`;

      row.innerHTML = `
        ${thumbHtml}
        <div class="pr-asset-body">
          <div class="pr-asset-head">
            <span class="pr-asset-sec">${escapeHtml(img.section_heading)}</span>
            <span class="tabular-nums ${lenClass}">${img.is_decorative ? "Decorative" : `${img.alt_length} / 125 chars`}</span>
          </div>
          <div><code class="pr-code">${escapeHtml(img.src)}</code>${img.file_size_kb ? ` <span class="pr-text-navy tabular-nums">(${img.file_size_kb} KB)</span>` : ""}</div>
          <div class="pr-asset-alt"><strong>Alt text:</strong> ${img.alt ? escapeHtml(img.alt) : "<em class='pr-text-navy'>Empty (decorative)</em>"}</div>
          ${warnsHtml}
        </div>
      `;

      const thumbBtn = row.querySelector(".pr-asset-thumb-btn");
      if (thumbBtn && img.preview_url) {
        thumbBtn.addEventListener("click", () => {
          els.imgModalTitle.textContent = img.section_heading || "Inspect image";
          els.imgModalSrc.textContent = img.src;
          els.imgModalImg.src = img.preview_url;
          els.imgModalAlt.innerHTML = `<strong>Alt text (${img.alt_length} / 125 chars):</strong> ${img.alt ? escapeHtml(img.alt) : "Empty (decorative)"}`;
          showModal(els.imgModal);
        });
      }
      els.assetsList.appendChild(row);
    });
  }

  function renderParityAndPrechecks() {
    const rev = state.currentReview;
    const page = getCurrentPage();
    const parity = (rev && rev.parity) || {};
    const pPages = parity.pages || [];
    const matched = pPages.filter((p) => p.status === "matched").length;

    if (parity.mode === "gcs_vs_github") {
      els.paritySummary.innerHTML = `
        <div class="pr-alert ${parity.all_matched ? "pr-alert--success" : "pr-alert--warning"}">
          <strong>${parity.all_matched ? `All ${matched}/${pPages.length} live GCS pages match` : `${matched}/${pPages.length} GCS pages matched`}</strong>
          <code class="pr-code">${escapeHtml(parity.matched_branch || "")}</code>
          ${parity.commit_sha ? `(<code class="pr-code">${escapeHtml(parity.commit_sha.slice(0, 8))}</code>)` : ""}
        </div>
      `;
    } else {
      els.paritySummary.innerHTML = `
        <div class="pr-alert pr-alert--warning">
          Branch-only preview on <code class="pr-code">${escapeHtml(parity.matched_branch || (rev.worktree && rev.worktree.branch) || "")}</code> (no GCS URLs checked yet).
        </div>
      `;
    }

    const warns = parity.hygiene_warnings || [];
    els.parityWarnings.innerHTML = warns
      .map((w) => `<div class="pr-alert pr-alert--warning"><strong>Course Map hygiene:</strong> ${escapeHtml(w)}</div>`)
      .join("");

    els.parityPages.innerHTML = "";
    if (pPages.length === 0) {
      els.parityPages.classList.add("hidden");
    } else {
      els.parityPages.classList.remove("hidden");
      pPages.forEach((pp) => {
        const row = document.createElement("div");
        row.className = "pr-parity-page-row";
        const ok = pp.status === "matched";
        row.innerHTML = `
          <code class="pr-code">${escapeHtml(pp.filename)}</code>
          <span class="${ok ? "pr-text-green" : "pr-text-amber"} tabular-nums">${ok ? "0 diff lines" : escapeHtml(pp.error || `${pp.diff_lines} diff lines`)}</span>
        `;
        els.parityPages.appendChild(row);
      });
    }

    const pre = (page && page.prechecks) || {};
    const items = pre.items || [];
    els.prechecksList.innerHTML = "";
    if (!page || !page.filename) {
      els.prechecksList.innerHTML = `<div class="pr-precheck-row"><span class="pr-text-navy">Pre-checks run on HTML pages only.</span></div>`;
      return;
    }
    if (items.length === 0) {
      els.prechecksList.innerHTML = `<div class="pr-precheck-row"><span class="pr-text-green">0 deterministic pre-check hits on this page.</span></div>`;
      return;
    }

    const existingFindingIds = new Set((page.findings || []).map((f) => f.id));
    items.forEach((hit) => {
      const row = document.createElement("div");
      row.className = "pr-precheck-row";
      const promoted = Boolean(hit.promoted_finding_id && existingFindingIds.has(hit.promoted_finding_id));
      const sevClass = hit.severity === "error" ? "pr-text-red" : "pr-text-amber";

      row.innerHTML = `
        <div class="pr-precheck-info">
          <div class="pr-precheck-title">${escapeHtml(hit.title)} <span class="${sevClass} tabular-nums">(${hit.count})</span></div>
          <div class="pr-precheck-detail">${escapeHtml(hit.detail)}</div>
        </div>
        <div>
          <button class="pr-btn ${promoted ? "pr-btn-outlined" : "pr-btn-primary"} pr-btn-xs" type="button" ${promoted ? "disabled" : ""}>
            ${promoted ? "Promoted" : "Promote to findings"}
          </button>
        </div>
      `;

      const btn = row.querySelector("button");
      if (btn && !promoted) {
        btn.addEventListener("click", () => promotePrecheck(hit.id, btn));
      }
      els.prechecksList.appendChild(row);
    });
  }

  function setRightTab(tab) {
    if (!tab) return;
    state.rightTab = tab;
    renderRightPane();
    if (els.findingsScroll) {
      els.findingsScroll.scrollTop = 0;
    }
  }

  function findingMatchesActiveFilters(f) {
    if (!state.showCut && f.cut) return false;
    if (state.hideResolved && isFindingResolved(f)) return false;
    if (state.rightTab !== "tech" && state.catFilter !== "all" && f.category !== state.catFilter) return false;
    if (state.warningsOnly && checkClientGuardrails(f).length === 0) return false;
    return true;
  }

  function getVisibleFindingsOnCurrentPage() {
    const page = getCurrentPage();
    const all = (page && page.findings) || [];
    return all.filter((f) => {
      if (state.rightTab !== "all" && f.section !== state.rightTab) return false;
      return findingMatchesActiveFilters(f);
    });
  }

  function updateBulkBar() {
    const page = getCurrentPage();
    const validIds = new Set(
      ((page && page.findings) || [])
        .filter((f) => !f.cut && !isFindingResolved(f))
        .map((f) => f.id)
    );
    Array.from(state.selectedIds).forEach((id) => {
      if (!validIds.has(id)) state.selectedIds.delete(id);
    });
    const n = state.selectedIds.size;
    els.selectedCount.textContent = `${n} selected`;
    els.bulkApplyBtn.disabled = n === 0;
    els.bulkPromptBtn.disabled = n === 0;
    els.bulkApplyBtn.textContent = n > 0 ? `Apply selected (${n})` : "Apply selected";
  }

  function renderRightPane() {
    const rev = state.currentReview;
    const page = getCurrentPage();
    if (!rev || !page) return;

    els.currentPageTitle.textContent = page.page_title || page.tab_title;
    const allFindings = page.findings || [];
    const activeCount = allFindings.filter((f) => !f.cut).length;
    const resolvedCount = allFindings.filter((f) => !f.cut && isFindingResolved(f)).length;
    const autoCount = allFindings.filter((f) => !f.cut && !isFindingResolved(f) && f.autofix && f.autofix.auto_fixable).length;
    const cutCount = allFindings.filter((f) => f.cut).length;
    els.currentPageMeta.textContent = `${page.tab_title} · ${activeCount} active finding${activeCount === 1 ? "" : "s"}${resolvedCount ? ` · ${resolvedCount} resolved` : ""} · ${autoCount} auto-fixable in Hub${cutCount ? ` (${cutCount} cut)` : ""}`;
    els.removeManualTabBtn.classList.toggle("hidden", !page.is_manual);

    document.querySelectorAll("[data-cat-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.catFilter === state.catFilter);
    });
    if (els.catFilterGroup) {
      els.catFilterGroup.classList.toggle("hidden", state.rightTab === "tech");
    }

    // Update right-pane priority tabs and open/total counts
    const tabBuckets = [
      { key: "p0", label: "P0: High priority" },
      { key: "p1", label: "P1: Medium priority" },
      { key: "p2", label: "P2: Low priority" },
      { key: "tech", label: "TA check: Technical accuracy" },
      { key: "all", label: "All findings" },
    ];
    tabBuckets.forEach((b) => {
      const subset = b.key === "all" ? allFindings : allFindings.filter((f) => f.section === b.key);
      const totalActive = subset.filter((f) => !f.cut).length;
      const openCount = subset.filter((f) => isFindingOpenForTabCount(f)).length;
      const countEl = els.rtabCounts && els.rtabCounts[b.key];
      if (countEl) {
        countEl.textContent = `${openCount}/${totalActive}`;
        countEl.classList.toggle("has-open", openCount > 0);
        countEl.classList.toggle("is-all-done", totalActive > 0 && openCount === 0);
        countEl.classList.toggle("is-empty", totalActive === 0);
      }
      const tabBtn = document.querySelector(`.pr-rtab[data-rtab="${b.key}"]`);
      if (tabBtn) {
        const active = state.rightTab === b.key;
        tabBtn.classList.toggle("is-active", active);
        tabBtn.setAttribute("aria-selected", active ? "true" : "false");
        tabBtn.title = `${b.label}: ${openCount} open of ${totalActive} active finding${totalActive === 1 ? "" : "s"}`;
      }
    });

    let totalWarnings = 0;
    allFindings.forEach((f) => {
      if (!f.cut) {
        totalWarnings += checkClientGuardrails(f).length;
      }
    });
    if (totalWarnings === 0) {
      els.guardrailSummary.textContent = "0 guardrail issues";
      els.guardrailSummary.className = "pr-guardrail-summary pr-text-green";
    } else {
      els.guardrailSummary.textContent = `${totalWarnings} guardrail warning${totalWarnings === 1 ? "" : "s"}`;
      els.guardrailSummary.className = "pr-guardrail-summary pr-text-amber";
    }

    updateBulkBar();

    els.sectionsContainer.innerHTML = "";
    const sectionsToRender =
      state.rightTab === "all"
        ? SECTIONS
        : SECTIONS.filter((sec) => sec.key === state.rightTab);

    sectionsToRender.forEach((sec) => {
      const secGroup = document.createElement("div");
      secGroup.className = "pr-sec-group";

      const allInSec = allFindings.filter((f) => f.section === sec.key);
      const activeInSec = allInSec.filter((f) => !f.cut).length;
      const openInSec = allInSec.filter((f) => isFindingOpenForTabCount(f)).length;
      const resolvedInSec = allInSec.filter((f) => !f.cut && isFindingResolved(f)).length;
      const visibleRows = allInSec.filter((f) => findingMatchesActiveFilters(f));

      secGroup.innerHTML = `
        <div class="pr-sec-head">
          <div>
            <h3 class="pr-sec-title">${escapeHtml(sec.title)} <span class="pr-text-navy tabular-nums">(${openInSec} open / ${activeInSec} active)</span></h3>
            <p class="pr-sec-desc">${escapeHtml(sec.desc)}</p>
          </div>
          <button class="pr-btn-link" type="button" data-quick-add="${sec.key}">+ Add to ${sec.key === "tech" ? "TA check" : sec.key.toUpperCase()}</button>
        </div>
      `;

      secGroup.querySelector("[data-quick-add]").addEventListener("click", () => {
        createNewFinding(sec.key);
      });

      if (visibleRows.length === 0) {
        const empty = document.createElement("div");
        empty.className = "pr-sec-empty";
        if (allInSec.length === 0) {
          empty.textContent = "No findings in this table yet.";
        } else if (state.hideResolved && resolvedInSec > 0 && openInSec === 0) {
          empty.textContent = `All ${resolvedInSec} finding${resolvedInSec === 1 ? "" : "s"} here are resolved. Uncheck Hide resolved to view them.`;
        } else {
          empty.textContent = "No findings in this table match your active filters.";
        }
        secGroup.appendChild(empty);
      } else {
        const list = document.createElement("div");
        list.className = "pr-findings-list";
        visibleRows.forEach((f) => {
          list.appendChild(buildFindingRowEl(f));
        });
        secGroup.appendChild(list);
      }
      els.sectionsContainer.appendChild(secGroup);
    });
  }

  function buildFindingRowEl(f) {
    const row = document.createElement("div");
    const isResolved = isFindingResolved(f);
    if (isResolved || f.cut) {
      state.selectedIds.delete(f.id);
    }
    const isChecked = !isResolved && !f.cut && state.selectedIds.has(f.id);
    row.className =
      "pr-finding-row" +
      (f.cut ? " is-cut" : "") +
      (isResolved ? " is-resolved" : "") +
      (isChecked ? " is-selected" : "");
    row.dataset.findingId = f.id;

    if (state.editingFindingId === f.id) {
      return buildFindingEditorEl(row, f);
    }

    const warns = checkClientGuardrails(f);
    const linksHtml = (f.issue_links || [])
      .filter((l) => l && l.url)
      .map(
        (l) =>
          `<div>Official doc: <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">${escapeHtml(l.label || l.url)}</a></div>`
      )
      .join("");

    const warnsHtml = warns.length
      ? `<div class="pr-guardrails-box">${warns.map((w) => `<div>Guardrail: ${escapeHtml(w)}</div>`).join("")}</div>`
      : "";

    const autofix = f.autofix || {};
    let autofixBadge = "";
    if (isResolved) {
      autofixBadge = f.applied_in_hub || f.has_html_undo
        ? `<span class="pr-pill pr-pill--images" title="Applied to lesson HTML from Hub (click Undo to restore original)">Applied in Hub</span>`
        : "";
    } else {
      autofixBadge = autofix.auto_fixable
        ? `<span class="pr-pill pr-pill--images" title="${escapeHtml(autofix.summary || "Deterministic HTML text fix available")}">Auto-fixable (${autofix.match_count || 1})</span>`
        : `<span class="pr-pill pr-pill--closed" title="Generate a Jetski prompt to apply this edit">Needs Jetski</span>`;
    }

    const isTech = f.section === "tech";
    const metaPills = isTech
      ? `<span class="${pillClassForPriority(f.ta_priority || "Check")}">${escapeHtml(f.ta_priority || "Check")}</span>`
      : `<span class="${pillClassForCategory(f.category)}">${escapeHtml(f.category || "Writing")}</span>${f.sub_category ? `<span class="pr-subcat-tag">${escapeHtml(f.sub_category)}</span>` : ""}`;

    const statusLabel = f.status || (isTech ? "Needs TA check" : "Open");
    const statusPill = `<span class="${pillClassForStatus(statusLabel)}">${escapeHtml(statusLabel)}</span>`;
    const notesHtml = f.notes
      ? `<div class="pr-finding-notes"><strong>${isTech ? "TA notes" : "Author notes"}:</strong> ${escapeHtml(f.notes)}</div>`
      : "";

    const checkDisabled = Boolean(f.cut || isResolved);
    const checkTitle = isResolved
      ? "Resolved findings cannot be selected (use Undo to reopen)"
      : f.cut
      ? "Cut findings cannot be selected"
      : "Select recommendation to apply or build a Jetski prompt";

    const promptTip = isResolved ? "Already resolved" : "Build Jetski prompt";
    const splitDisabled = Boolean(isResolved || f.cut);
    const splitTip = isResolved
      ? "Undo resolved status before splitting"
      : f.cut
      ? "Restore cut finding before splitting"
      : "Split into separate findings";
    const editTip = isResolved ? "Edit notes (limited while resolved)" : "Edit finding";
    const cutTip = isResolved
      ? "Undo resolved status before cutting"
      : f.cut
      ? "Restore cut finding"
      : "Cut finding from export";
    const undoTip = f.has_html_undo || f.applied_in_hub
      ? "Undo fix and restore original HTML"
      : "Undo resolved status and reopen finding";

    const undoBtnHtml = isResolved
      ? `<button class="pr-icon-act-btn pr-icon-act-btn--undo" type="button" data-act="undo" aria-label="${escapeHtml(undoTip)}" title="${escapeHtml(undoTip)}" data-tooltip="${escapeHtml(undoTip)}">${ICON_UNDO_SVG}</button>`
      : "";

    const solExpanded = !isResolved || state.expandedSolutionIds.has(f.id);
    const solActions = getDisplaySolutionActions(f);
    const solActionsDisabled = Boolean(f.cut || isResolved);
    const checkedActionCount = solActions.filter((a) => a.checked).length;

    const buildActionChecklistHtml = () => {
      if (solActions.length === 0) {
        return `<div class="pr-col-body">${escapeHtml(f.suggested_solution)}</div>`;
      }
      const itemsHtml = solActions
        .map((act) => {
          const checkedAttr = act.checked ? "checked" : "";
          const disAttr = solActionsDisabled ? "disabled" : "";
          const stateCls = (act.checked ? " is-checked" : "") + (solActionsDisabled ? " is-disabled" : "");
          return `
            <label class="pr-sol-action-item${stateCls}">
              <input type="checkbox" class="pr-sol-action-check" data-action-id="${escapeHtml(act.id)}" ${checkedAttr} ${disAttr} />
              <span class="pr-sol-action-text">${escapeHtml(act.text)}</span>
            </label>
          `;
        })
        .join("");
      return `<div class="pr-solution-actions" role="group" aria-label="Choose actions for Suggested solution">${itemsHtml}</div>`;
    };

    const actionStatusHtml = solActions.length > 0
      ? checkedActionCount > 0
        ? `<span class="pr-pill pr-pill--blue pr-sol-count-pill tabular-nums">${checkedActionCount} of ${solActions.length} selected</span>`
        : !solActionsDisabled
        ? `<span class="pr-sol-hint">Choose 1 or more actions</span>`
        : ""
      : "";

    const solutionSectionHtml = isResolved
      ? `
        <div class="pr-solution-block">
          <div class="pr-solution-head">
            <button class="pr-solution-toggle" type="button" data-act="toggle-solution" aria-expanded="${solExpanded ? "true" : "false"}">
              ${ICON_CHEVRON_SVG}
              <span>Suggested solution</span>
            </button>
            ${actionStatusHtml}
          </div>
          <div class="pr-solution-body${solExpanded ? "" : " hidden"}">${buildActionChecklistHtml()}</div>
        </div>
      `
      : `
        <div class="pr-solution-block">
          <div class="pr-solution-head">
            <div class="pr-col-label">Suggested solution</div>
            ${actionStatusHtml}
          </div>
          ${buildActionChecklistHtml()}
        </div>
      `;

    row.innerHTML = `
      <div class="pr-finding-top">
        <div class="pr-finding-meta">
          <label class="pr-row-check-wrap${checkDisabled ? " is-disabled" : ""}" title="${escapeHtml(checkTitle)}">
            <input type="checkbox" class="pr-finding-check" ${isChecked ? "checked" : ""} ${checkDisabled ? "disabled" : ""} />
          </label>
          ${metaPills}
          ${statusPill}
          ${autofixBadge}
          <button class="pr-loc-btn" type="button" title="Jump to this location in the lesson preview">${escapeHtml(f.location || "General")}</button>
        </div>
        <div class="pr-finding-controls">
          ${undoBtnHtml}
          <button class="pr-icon-act-btn" type="button" data-act="prompt" ${isResolved ? "disabled" : ""} aria-label="${escapeHtml(promptTip)}" title="${escapeHtml(promptTip)}" data-tooltip="${escapeHtml(promptTip)}">${ICON_PROMPT_SVG}</button>
          <select class="pr-select-xs" aria-label="Move finding to table" ${isResolved ? 'disabled title="Undo resolved status to move between tables"' : ""}>
            <option value="p0" ${f.section === "p0" ? "selected" : ""}>P0</option>
            <option value="p1" ${f.section === "p1" ? "selected" : ""}>P1</option>
            <option value="p2" ${f.section === "p2" ? "selected" : ""}>P2</option>
            <option value="tech" ${f.section === "tech" ? "selected" : ""}>TA check</option>
          </select>
          <button class="pr-icon-act-btn" type="button" data-act="split" ${splitDisabled ? "disabled" : ""} aria-label="${escapeHtml(splitTip)}" title="${escapeHtml(splitTip)}" data-tooltip="${escapeHtml(splitTip)}">${ICON_SPLIT_SVG}</button>
          <button class="pr-icon-act-btn" type="button" data-act="edit" aria-label="${escapeHtml(editTip)}" title="${escapeHtml(editTip)}" data-tooltip="${escapeHtml(editTip)}">${ICON_EDIT_SVG}</button>
          <button class="pr-icon-act-btn" type="button" data-act="cut" ${isResolved ? "disabled" : ""} aria-label="${escapeHtml(cutTip)}" title="${escapeHtml(cutTip)}" data-tooltip="${escapeHtml(cutTip)}">${f.cut ? ICON_RESTORE_SVG : ICON_CUT_SVG}</button>
        </div>
      </div>
      <div class="pr-finding-cols">
        <div>
          <div class="pr-col-label">Issue</div>
          <div class="pr-col-body">${escapeHtml(f.issue)}</div>
          ${linksHtml ? `<div class="pr-source-links">${linksHtml}</div>` : ""}
        </div>
        ${solutionSectionHtml}
      </div>
      ${notesHtml}
      ${warnsHtml}
    `;

    const chk = row.querySelector(".pr-finding-check");
    chk.addEventListener("change", () => {
      if (isResolved || f.cut) {
        chk.checked = false;
        state.selectedIds.delete(f.id);
        return;
      }
      if (chk.checked) {
        state.selectedIds.add(f.id);
      } else {
        state.selectedIds.delete(f.id);
      }
      row.classList.toggle("is-selected", chk.checked);
      updateBulkBar();
    });
    row.querySelector(".pr-loc-btn").addEventListener("click", () => {
      highlightInPreview(f);
    });
    const promptBtn = row.querySelector('[data-act="prompt"]');
    if (!isResolved && promptBtn) {
      promptBtn.addEventListener("click", () => {
        openJetskiPromptModal([f.id], `Jetski prompt for ${f.location || "finding"}`);
      });
    }
    const secSelect = row.querySelector("select");
    if (!isResolved) {
      secSelect.addEventListener("change", (ev) => {
        const dest = ev.target.value;
        mutateFinding({ action: "move", id: f.id, section: dest }).then(() => {
          if (state.rightTab !== "all" && state.rightTab !== dest) {
            const label = dest === "tech" ? "TA check" : dest.toUpperCase();
            showStudioBanner(`<span>Moved finding to <strong>${escapeHtml(label)}</strong>.</span><button class="pr-btn-link" type="button" id="pr-banner-jump-tab">Open ${escapeHtml(label)} tab</button>`);
            const jumpBtn = document.getElementById("pr-banner-jump-tab");
            if (jumpBtn) jumpBtn.addEventListener("click", () => { hideStudioBanner(); setRightTab(dest); });
          }
        });
      });
    }
    const splitBtn = row.querySelector('[data-act="split"]');
    if (!splitDisabled && splitBtn) {
      splitBtn.addEventListener("click", () => {
        openSplitFindingModal(f);
      });
    }
    row.querySelector('[data-act="edit"]').addEventListener("click", () => {
      state.editingFindingId = f.id;
      renderRightPane();
    });
    const cutBtn = row.querySelector('[data-act="cut"]');
    if (!isResolved) {
      cutBtn.addEventListener("click", () => {
        state.selectedIds.delete(f.id);
        mutateFinding({ action: "toggle_cut", id: f.id });
      });
    }
    const undoBtn = row.querySelector('[data-act="undo"]');
    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        undoSingleFinding(f, undoBtn);
      });
    }
    const solToggle = row.querySelector('[data-act="toggle-solution"]');
    if (solToggle) {
      solToggle.addEventListener("click", () => {
        const bodyEl = row.querySelector(".pr-solution-body");
        const nowExpanded = !state.expandedSolutionIds.has(f.id);
        if (nowExpanded) {
          state.expandedSolutionIds.add(f.id);
        } else {
          state.expandedSolutionIds.delete(f.id);
        }
        solToggle.setAttribute("aria-expanded", nowExpanded ? "true" : "false");
        if (bodyEl) bodyEl.classList.toggle("hidden", !nowExpanded);
      });
    }
    row.querySelectorAll(".pr-sol-action-check").forEach((actChk) => {
      actChk.addEventListener("change", () => {
        if (solActionsDisabled) {
          actChk.checked = !actChk.checked;
          return;
        }
        const actId = actChk.dataset.actionId;
        const nowChecked = actChk.checked;
        const actObj = (f.solution_actions || []).find((a) => a.id === actId);
        if (actObj) actObj.checked = nowChecked;

        const itemLabel = actChk.closest(".pr-sol-action-item");
        if (itemLabel) itemLabel.classList.toggle("is-checked", nowChecked);

        // Update header selection count pill immediately
        const solHead = row.querySelector(".pr-solution-head");
        if (solHead) {
          const allActs = getDisplaySolutionActions(f);
          const cnt = allActs.filter((a) => a.checked).length;
          const oldPill = solHead.querySelector(".pr-sol-count-pill, .pr-sol-hint");
          if (oldPill) oldPill.remove();
          if (cnt > 0) {
            const pill = document.createElement("span");
            pill.className = "pr-pill pr-pill--blue pr-sol-count-pill tabular-nums";
            pill.textContent = `${cnt} of ${allActs.length} selected`;
            solHead.appendChild(pill);
          } else {
            const hint = document.createElement("span");
            hint.className = "pr-sol-hint";
            hint.textContent = "Choose 1 or more actions";
            solHead.appendChild(hint);
          }
        }

        // Checking an action auto-selects the finding card for bulk prompt/apply
        if (nowChecked && !state.selectedIds.has(f.id)) {
          state.selectedIds.add(f.id);
          chk.checked = true;
          row.classList.add("is-selected");
          updateBulkBar();
        }

        persistSolutionActionToggle(f.id, actId, nowChecked);
      });
    });
    return row;
  }

  function persistSolutionActionToggle(findingId, actionId, checked) {
    if (!state.currentReview) return;
    const p = apiJson(
      `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/findings`,
      {
        method: "POST",
        body: JSON.stringify({
          page_slug: state.currentPageSlug,
          action: "toggle_solution_action",
          id: findingId,
          action_id: actionId,
          checked,
        }),
      }
    )
      .then((data) => {
        if (!data || !state.currentReview) return;
        if (data.file_mtime) {
          state.currentReview.file_mtime = data.file_mtime;
        }
        const pg = getCurrentPage();
        const target = pg && (pg.findings || []).find((item) => item.id === findingId);
        if (target && Array.isArray(data.solution_actions)) {
          target.solution_actions = data.solution_actions;
        }
      })
      .catch((err) => {
        showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
      })
      .finally(() => {
        state.pendingActionSaves.delete(p);
      });
    state.pendingActionSaves.add(p);
  }

  function buildFindingEditorEl(row, f) {
    const firstLink = (f.issue_links && f.issue_links[0]) || { label: "", url: "" };
    const isTech = f.section === "tech";
    const isResolved = isFindingResolved(f);
    const lockAttr = isResolved ? "disabled" : "";
    const draft = {
      section: f.section,
      category: f.category || (isTech ? "Technical accuracy" : "Writing"),
      sub_category: f.sub_category || "style & clarity",
      ta_priority: f.ta_priority || "Check",
      status: f.status || (isTech ? "Needs TA check" : "Open"),
      location: f.location || "",
      issue: f.issue || "",
      suggested_solution: f.suggested_solution || "",
      notes: f.notes || "",
      linkLabel: firstLink.label || "",
      linkUrl: firstLink.url || "",
      cut: Boolean(f.cut),
      solution_actions_custom: Boolean(f.solution_actions_custom),
      solution_actions: (Array.isArray(f.solution_actions) ? f.solution_actions : []).map((a, idx) => ({
        id: String((a && a.id) || `act-${idx + 1}`),
        text: String((a && a.text) || ""),
        checked: Boolean(a && a.checked),
      })),
    };

    const statusOptions = (isTech ? TA_STATUSES : ID_STATUSES)
      .map((s) => `<option value="${escapeHtml(s)}" ${draft.status === s ? "selected" : ""}>${escapeHtml(s)}</option>`)
      .join("");

    const subOptions = ID_SUBCATEGORIES
      .map((s) => `<option value="${escapeHtml(s)}" ${draft.sub_category === s ? "selected" : ""}>${escapeHtml(s)}</option>`)
      .join("");

    const topMetaFields = isTech
      ? `
        <select class="pr-input" data-f="ta_priority" aria-label="TA priority" ${lockAttr}>
          <option value="P0" ${draft.ta_priority === "P0" ? "selected" : ""}>P0 bug</option>
          <option value="Check" ${draft.ta_priority === "Check" ? "selected" : ""}>Check</option>
        </select>
        <select class="pr-input" data-f="status" aria-label="TA status" ${lockAttr}>${statusOptions}</select>
        <input class="pr-input" type="text" data-f="location" value="${escapeHtml(draft.location)}" placeholder="Location on page" ${lockAttr} />
      `
      : `
        <select class="pr-input" data-f="category" aria-label="Category" ${lockAttr}>
          <option value="Writing" ${draft.category === "Writing" ? "selected" : ""}>Writing</option>
          <option value="Images" ${draft.category === "Images" ? "selected" : ""}>Images</option>
          <option value="Component" ${draft.category === "Component" ? "selected" : ""}>Component</option>
        </select>
        <select class="pr-input" data-f="sub_category" aria-label="Sub-category" ${lockAttr}>${subOptions}</select>
        <select class="pr-input" data-f="status" aria-label="Status" ${lockAttr}>${statusOptions}</select>
      `;

    const resolvedNoticeHtml = isResolved
      ? `
        <div class="pr-resolved-edit-notice">
          <span>Resolved finding: only ${isTech ? "TA notes" : "Author notes"} can be edited. Use Undo to restore the original and unlock all fields.</span>
          <button class="pr-btn pr-btn-outlined pr-btn-xs" type="button" data-act="undo-from-edit">Undo &amp; reopen</button>
        </div>
      `
      : "";

    row.innerHTML = `
      <div class="pr-edit-form">
        ${resolvedNoticeHtml}
        <div class="pr-edit-grid-3">
          ${topMetaFields}
        </div>
        ${isTech ? "" : `<input class="pr-input" type="text" data-f="location" value="${escapeHtml(draft.location)}" placeholder="Location on page (e.g. Learning objectives)" ${lockAttr} />`}
        <div>
          <label class="pr-col-label">Issue</label>
          <textarea class="pr-textarea" rows="3" data-f="issue" placeholder="Describe 1 specific issue in plain language" ${lockAttr}>${escapeHtml(draft.issue)}</textarea>
        </div>
        <div>
          <label class="pr-col-label">Suggested solution (direct imperative)</label>
          <textarea class="pr-textarea" rows="3" data-f="suggested_solution" placeholder="Replace 'X' with 'Y'..." ${lockAttr}>${escapeHtml(draft.suggested_solution)}</textarea>
        </div>
        ${isResolved ? "" : `
        <div class="pr-edit-actions-panel">
          <div class="pr-edit-actions-head">
            <label class="pr-col-label" style="margin-bottom:0;">Action checkboxes (optional)</label>
            <div class="pr-row-actions">
              <button class="pr-btn-link" type="button" data-act="add-sol-action">+ Add action</button>
              <button class="pr-btn-link" type="button" data-act="autosplit-sol-actions">Auto-split text</button>
              <button class="pr-btn-link" type="button" data-act="clear-sol-actions">Clear</button>
            </div>
          </div>
          <div class="pr-edit-sol-actions-list"></div>
        </div>
        `}
        <div class="pr-edit-grid-2">
          <input class="pr-input" type="text" data-f="notes" value="${escapeHtml(draft.notes)}" placeholder="${isTech ? "TA notes (optional)" : "Author notes (optional)"}" />
          ${isTech
            ? `<input class="pr-input pr-mono" type="url" data-f="linkUrl" value="${escapeHtml(draft.linkUrl)}" placeholder="https://docs.cloud.google.com/..." ${lockAttr} />`
            : `<input class="pr-input" type="text" data-f="linkLabel" value="${escapeHtml(draft.linkLabel)}" placeholder="Optional official doc label" ${lockAttr} />`}
        </div>
        ${isTech ? `<input class="pr-input" type="text" data-f="linkLabel" value="${escapeHtml(draft.linkLabel)}" placeholder="Official doc link label (e.g. CX Agent Studio Python tools)" ${lockAttr} />` : ""}
        <div class="pr-live-guardrails"></div>
        <div class="pr-edit-actions">
          ${isResolved ? `<span></span>` : `<button class="pr-btn pr-btn-danger-outline pr-btn-xs" type="button" data-act="delete">Delete row</button>`}
          <div class="pr-row-actions">
            <button class="pr-btn pr-btn-outlined pr-btn-xs" type="button" data-act="cancel">Cancel</button>
            <button class="pr-btn pr-btn-primary pr-btn-xs" type="button" data-act="save">${isResolved ? "Save notes" : "Save changes"}</button>
          </div>
        </div>
      </div>
    `;

    const guardBox = row.querySelector(".pr-live-guardrails");
    const refreshLiveGuardrails = () => {
      if (isResolved) {
        guardBox.innerHTML = "";
        return;
      }
      const candidate = {
        section: draft.section,
        category: draft.category,
        location: draft.location,
        issue: draft.issue,
        suggested_solution: draft.suggested_solution,
        issue_links: draft.linkUrl.trim() ? [{ label: draft.linkLabel.trim(), url: draft.linkUrl.trim() }] : [],
        cut: false,
      };
      const w = checkClientGuardrails(candidate);
      if (w.length === 0) {
        guardBox.innerHTML = `<div class="pr-text-green" style="font-size:1rem;">All guardrails pass (direct imperative wording, zero em dashes, plain language, valid link).</div>`;
      } else {
        guardBox.innerHTML = `<div class="pr-guardrails-box">${w.map((msg) => `<div>Guardrail: ${escapeHtml(msg)}</div>`).join("")}</div>`;
      }
    };

    const solActionsListEl = row.querySelector(".pr-edit-sol-actions-list");
    const clearActionsBtn = row.querySelector('[data-act="clear-sol-actions"]');

    const renderEditorSolActions = (focusLast = false) => {
      if (!solActionsListEl) return;
      if (clearActionsBtn) {
        clearActionsBtn.classList.toggle("hidden", draft.solution_actions.length === 0);
      }
      if (draft.solution_actions.length === 0) {
        solActionsListEl.innerHTML = `<div class="pr-edit-actions-empty">Single action (no checkboxes shown). Select <strong>+ Add action</strong> to split into manual choices, or <strong>Auto-split text</strong> for multi-option solutions.</div>`;
        return;
      }
      solActionsListEl.innerHTML = "";
      draft.solution_actions.forEach((act, idx) => {
        const itemRow = document.createElement("div");
        itemRow.className = "pr-edit-sol-action-row";
        itemRow.innerHTML = `
          <input type="checkbox" class="pr-sol-action-check" ${act.checked ? "checked" : ""} aria-label="Select action ${idx + 1}" />
          <input type="text" class="pr-input pr-edit-sol-action-input" value="${escapeHtml(act.text)}" placeholder="Action ${idx + 1}..." />
          <button type="button" class="pr-icon-act-btn pr-edit-sol-remove-btn" aria-label="Remove action ${idx + 1}" title="Remove action">&times;</button>
        `;
        const cEl = itemRow.querySelector('input[type="checkbox"]');
        const tEl = itemRow.querySelector('input[type="text"]');
        const rEl = itemRow.querySelector("button");
        cEl.addEventListener("change", () => {
          act.checked = cEl.checked;
        });
        tEl.addEventListener("input", () => {
          act.text = tEl.value;
          draft.solution_actions_custom = true;
        });
        rEl.addEventListener("click", () => {
          draft.solution_actions.splice(idx, 1);
          draft.solution_actions_custom = draft.solution_actions.length > 0;
          renderEditorSolActions(false);
        });
        solActionsListEl.appendChild(itemRow);
      });
      if (focusLast) {
        const inputs = solActionsListEl.querySelectorAll(".pr-edit-sol-action-input");
        if (inputs.length > 0) inputs[inputs.length - 1].focus();
      }
    };

    const addSolActionBtn = row.querySelector('[data-act="add-sol-action"]');
    if (addSolActionBtn) {
      addSolActionBtn.addEventListener("click", () => {
        if (draft.solution_actions.length === 0 && draft.suggested_solution.trim()) {
          draft.solution_actions.push({
            id: `act-${Date.now().toString(36)}-1`,
            text: draft.suggested_solution.trim(),
            checked: false,
          });
        }
        draft.solution_actions.push({
          id: `act-${Date.now().toString(36)}-${draft.solution_actions.length + 1}`,
          text: "",
          checked: false,
        });
        draft.solution_actions_custom = true;
        renderEditorSolActions(true);
      });
    }

    const autoSplitBtn = row.querySelector('[data-act="autosplit-sol-actions"]');
    if (autoSplitBtn) {
      autoSplitBtn.addEventListener("click", () => {
        const prevChecked = new Map(
          draft.solution_actions.map((a) => [String(a.text || "").trim().toLowerCase(), Boolean(a.checked)])
        );
        const parts = splitSolutionActionsText(draft.suggested_solution);
        draft.solution_actions_custom = false;
        draft.solution_actions = parts.map((txt, idx) => ({
          id: `act-${idx + 1}`,
          text: txt,
          checked: prevChecked.get(txt.trim().toLowerCase()) || false,
        }));
        renderEditorSolActions(false);
      });
    }

    if (clearActionsBtn) {
      clearActionsBtn.addEventListener("click", () => {
        draft.solution_actions = [];
        draft.solution_actions_custom = true;
        renderEditorSolActions(false);
      });
    }

    row.querySelectorAll("[data-f]").forEach((inp) => {
      const handler = () => {
        draft[inp.dataset.f] = inp.value;
        if (inp.dataset.f === "suggested_solution" && !draft.solution_actions_custom) {
          const prevChecked = new Map(
            draft.solution_actions.map((a) => [String(a.text || "").trim().toLowerCase(), Boolean(a.checked)])
          );
          const parts = splitSolutionActionsText(draft.suggested_solution);
          draft.solution_actions = parts.map((txt, idx) => ({
            id: `act-${idx + 1}`,
            text: txt,
            checked: prevChecked.get(txt.trim().toLowerCase()) || false,
          }));
          renderEditorSolActions(false);
        }
        refreshLiveGuardrails();
      };
      inp.addEventListener("input", handler);
      inp.addEventListener("change", handler);
    });
    renderEditorSolActions(false);

    row.querySelector('[data-act="cancel"]').addEventListener("click", () => {
      state.editingFindingId = null;
      renderRightPane();
    });

    const delBtn = row.querySelector('[data-act="delete"]');
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        if (!window.confirm("Permanently delete this finding? (Use Cut if you only want to hide it safely.)")) return;
        state.editingFindingId = null;
        state.selectedIds.delete(f.id);
        mutateFinding({ action: "delete", id: f.id });
      });
    }

    const undoFromEdit = row.querySelector('[data-act="undo-from-edit"]');
    if (undoFromEdit) {
      undoFromEdit.addEventListener("click", async () => {
        state.editingFindingId = null;
        await undoSingleFinding(f, undoFromEdit);
      });
    }

    row.querySelector('[data-act="save"]').addEventListener("click", async () => {
      state.editingFindingId = null;
      if (isResolved) {
        await mutateFinding({
          action: "update",
          id: f.id,
          notes: draft.notes,
        });
        return;
      }
      const links = draft.linkUrl.trim()
        ? [{ label: draft.linkLabel.trim() || draft.linkUrl.trim(), url: draft.linkUrl.trim() }]
        : [];
      const cleanedActions = draft.solution_actions
        .map((a, idx) => ({
          id: String(a.id || `act-${idx + 1}`),
          text: String(a.text || "").trim(),
          checked: Boolean(a.checked),
        }))
        .filter((a) => a.text);
      await mutateFinding({
        action: "update",
        id: f.id,
        category: draft.category,
        sub_category: draft.sub_category,
        ta_priority: draft.ta_priority,
        status: draft.status,
        location: draft.location,
        issue: draft.issue,
        suggested_solution: draft.suggested_solution,
        solution_actions: cleanedActions,
        solution_actions_custom: Boolean(draft.solution_actions_custom),
        notes: draft.notes,
        issue_links: links,
      });
    });

    refreshLiveGuardrails();
    if (isResolved) {
      const notesInp = row.querySelector('[data-f="notes"]');
      if (notesInp) setTimeout(() => notesInp.focus(), 0);
    }
    return row;
  }

  function inferSplitLocation(issueText, fallbackLocation) {
    const raw = String(issueText || "").trim();
    const fallback = String(fallbackLocation || "General").trim();
    const mPrefix = raw.match(/^([A-Z][^:\n]{2,52}):\s+(.+)$/);
    if (mPrefix && !/^https?$/i.test(mPrefix[1])) {
      return { location: mPrefix[1].trim(), issue: mPrefix[2].trim() };
    }
    const lower = raw.toLowerCase();
    if (/\bfaq\b/.test(lower)) return { location: "FAQ toggles", issue: raw };
    if (/\bstepper/.test(lower)) return { location: "Progressive steppers", issue: raw };
    if (/\bflowchart\b/.test(lower)) return { location: "Interactive flowchart", issue: raw };
    if (/\bcomparison\s+board\b|\bcomparison\s+table\b/.test(lower)) return { location: "Comparison board", issue: raw };
    if (/\blearning\s+objectives?\b/.test(lower)) return { location: "Learning objectives", issue: raw };
    if (/\btraining\s+scenario\b|\bscenario\b/.test(lower)) return { location: "Training scenario", issue: raw };
    if (/\bproduction\s+code\b|\bcode\s+walkthrough\b/.test(lower)) return { location: "Production code walkthrough", issue: raw };
    if (/\bspot\s+illustration\b|\billustration\b/.test(lower)) return { location: "Spot illustration", issue: raw };
    if (/\bpro\s+tip\b/.test(lower)) return { location: "Pro tip", issue: raw };
    const mSec = raw.match(/\b(Section\s+\d+(?:\s*\([^)]+\))?)\b/i);
    if (mSec) return { location: mSec[1], issue: raw };
    return { location: fallback, issue: raw };
  }

  function extractMatchTokens(text) {
    const stop = new Set([
      "that", "this", "with", "from", "into", "over", "each", "also", "used", "uses",
      "using", "have", "make", "text", "card", "page", "lesson", "change", "replace",
      "update", "more", "than", "when", "they", "their", "them", "what", "which", "both",
    ]);
    const tokens = new Set();
    (String(text || "").toLowerCase().match(/[a-z0-9]{4,}/g) || []).forEach((w) => {
      if (!stop.has(w)) tokens.add(w);
    });
    return tokens;
  }

  function scoreSplitPair(issueText, solText) {
    let score = 0;
    const issueQuotes = extractQuotedPhrases(issueText, "").map((q) => q.toLowerCase());
    const solLower = String(solText || "").toLowerCase();
    issueQuotes.forEach((q) => {
      if (q.length >= 4 && solLower.includes(q)) score += 6;
    });
    const solQuotes = extractQuotedPhrases(solText, "").map((q) => q.toLowerCase());
    const issueLower = String(issueText || "").toLowerCase();
    solQuotes.forEach((q) => {
      if (q.length >= 4 && issueLower.includes(q)) score += 6;
    });
    const iToks = extractMatchTokens(issueText);
    const sToks = extractMatchTokens(solText);
    iToks.forEach((t) => {
      if (sToks.has(t)) score += 1;
    });
    return score;
  }

  function autoSuggestSplitItems(f) {
    const baseSection = f.section || "p1";
    const baseCategory = baseSection === "tech" ? "Technical accuracy" : (f.category || "Writing");
    const baseSub = baseSection === "tech" ? "" : (f.sub_category || "style & clarity");
    const baseTaPrio = baseSection === "tech" ? (f.ta_priority || "Check") : "";
    const baseLoc = String(f.location || "").trim();
    const rawIssue = String(f.issue || "").trim();
    const rawSol = String(f.suggested_solution || "").trim();

    const makeItem = (loc, issue, sol) => ({
      section: baseSection,
      category: baseCategory,
      sub_category: baseSub,
      ta_priority: baseTaPrio,
      location: String(loc || baseLoc).trim(),
      issue: String(issue || "").trim(),
      suggested_solution: String(sol || "").trim(),
    });

    const issueLines = rawIssue.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
    const issueBullets = issueLines.filter((ln) => /^(?:[\u2022\-*]|\d+[.)])\s+/.test(ln));
    let issueParts = [];
    if (issueBullets.length >= 2) {
      issueParts = issueBullets.map((ln) => ln.replace(/^(?:[\u2022\-*]|\d+[.)])\s+/, "").trim()).filter(Boolean);
    } else if (issueLines.length >= 2) {
      issueParts = issueLines;
    }

    const solLines = rawSol.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
    const solBullets = solLines.filter((ln) => /^(?:[\u2022\-*]|\d+[.)])\s+/.test(ln));
    let solParts = [];
    if (solBullets.length >= 2) {
      solParts = solBullets.map((ln) => ln.replace(/^(?:[\u2022\-*]|\d+[.)])\s+/, "").trim()).filter(Boolean);
    } else {
      const parsedActs = splitSolutionActionsText(rawSol);
      if (parsedActs.length >= 2) {
        solParts = parsedActs;
      }
    }

    if (issueParts.length >= 2) {
      return issueParts.map((part, idx) => {
        const inferred = inferSplitLocation(part, baseLoc);
        let matchedSol = "";
        if (solParts.length >= 2) {
          const scored = solParts
            .map((sp, sIdx) => ({ sp, sIdx, score: scoreSplitPair(part, sp) }))
            .filter((x) => x.score >= 2)
            .sort((a, b) => b.score - a.score);
          if (scored.length > 0) {
            const topScore = scored[0].score;
            const picks = scored
              .filter((x) => x.score >= Math.max(2, topScore - 2))
              .sort((a, b) => a.sIdx - b.sIdx)
              .map((x) => x.sp);
            matchedSol = picks.join(" ");
          } else if (solParts.length === issueParts.length) {
            matchedSol = solParts[idx];
          } else {
            matchedSol = rawSol;
          }
        } else {
          matchedSol = rawSol;
        }
        return makeItem(inferred.location, inferred.issue, matchedSol);
      });
    }

    return [
      makeItem(baseLoc, rawIssue, rawSol),
      makeItem(baseLoc, "", ""),
    ];
  }

  function updateSplitModalCounts() {
    const n = state.splitDraftItems.length;
    if (els.splitCountLabel) els.splitCountLabel.textContent = `New findings (${n})`;
    if (els.splitFootNote) els.splitFootNote.textContent = `Replaces 1 finding in place with ${n} separate findings.`;
    if (els.splitSubmitBtn) els.splitSubmitBtn.textContent = `Split into ${n} findings`;
  }

  function renderSplitDraftList(focusLast = false) {
    if (!els.splitItemsList) return;
    els.splitItemsList.innerHTML = "";
    const canRemove = state.splitDraftItems.length > 2;

    state.splitDraftItems.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = "pr-split-item-card";
      const isTech = item.section === "tech";
      const subOptions = ID_SUBCATEGORIES.map(
        (s) => `<option value="${escapeHtml(s)}" ${item.sub_category === s ? "selected" : ""}>${escapeHtml(s)}</option>`
      ).join("");

      const catSelectHtml = isTech
        ? `
          <select class="pr-select-xs" data-sf="ta_priority" aria-label="Finding ${idx + 1} TA priority">
            <option value="P0" ${item.ta_priority === "P0" ? "selected" : ""}>P0 bug</option>
            <option value="Check" ${item.ta_priority !== "P0" ? "selected" : ""}>Check</option>
          </select>
        `
        : `
          <select class="pr-select-xs" data-sf="category" aria-label="Finding ${idx + 1} category">
            <option value="Writing" ${item.category === "Writing" ? "selected" : ""}>Writing</option>
            <option value="Images" ${item.category === "Images" ? "selected" : ""}>Images</option>
            <option value="Component" ${item.category === "Component" ? "selected" : ""}>Component</option>
          </select>
          <select class="pr-select-xs" data-sf="sub_category" aria-label="Finding ${idx + 1} sub-category">${subOptions}</select>
        `;

      card.innerHTML = `
        <div class="pr-split-item-head">
          <span class="pr-split-item-num">Finding ${idx + 1}</span>
          <div class="pr-split-item-meta">
            <select class="pr-select-xs" data-sf="section" aria-label="Finding ${idx + 1} priority table">
              <option value="p0" ${item.section === "p0" ? "selected" : ""}>P0</option>
              <option value="p1" ${item.section === "p1" ? "selected" : ""}>P1</option>
              <option value="p2" ${item.section === "p2" ? "selected" : ""}>P2</option>
              <option value="tech" ${item.section === "tech" ? "selected" : ""}>TA check</option>
            </select>
            ${catSelectHtml}
            <button type="button" class="pr-btn pr-btn-outlined pr-btn-xs" data-split-remove="${idx}" ${canRemove ? "" : "disabled"} title="${canRemove ? "Remove this finding row" : "At least 2 findings are required to split"}">Remove</button>
          </div>
        </div>
        <div class="pr-field">
          <label class="pr-col-label">Location</label>
          <input class="pr-input" type="text" data-sf="location" value="${escapeHtml(item.location)}" placeholder="Location on page (e.g. FAQ toggles)" />
        </div>
        <div class="pr-field">
          <label class="pr-col-label">Issue</label>
          <textarea class="pr-textarea" rows="2" data-sf="issue" placeholder="Describe 1 specific issue">${escapeHtml(item.issue)}</textarea>
        </div>
        <div class="pr-field">
          <label class="pr-col-label">Suggested solution</label>
          <textarea class="pr-textarea" rows="2" data-sf="suggested_solution" placeholder="Direct imperative fix instruction">${escapeHtml(item.suggested_solution)}</textarea>
        </div>
      `;

      card.querySelectorAll("[data-sf]").forEach((inp) => {
        const key = inp.dataset.sf;
        const onUpdate = () => {
          item[key] = inp.value;
          if (key === "section") {
            if (inp.value === "tech") {
              item.category = "Technical accuracy";
              item.sub_category = "";
              item.ta_priority = item.ta_priority || "Check";
            } else {
              if (!["Writing", "Images", "Component"].includes(item.category)) {
                item.category = "Writing";
              }
              item.sub_category = item.sub_category || "style & clarity";
              item.ta_priority = "";
            }
            renderSplitDraftList(false);
          }
        };
        inp.addEventListener("input", onUpdate);
        inp.addEventListener("change", onUpdate);
      });

      const rmBtn = card.querySelector("[data-split-remove]");
      if (rmBtn && canRemove) {
        rmBtn.addEventListener("click", () => {
          state.splitDraftItems.splice(idx, 1);
          renderSplitDraftList(false);
        });
      }

      els.splitItemsList.appendChild(card);
    });

    updateSplitModalCounts();
    if (focusLast) {
      const cards = els.splitItemsList.querySelectorAll(".pr-split-item-card");
      const lastCard = cards[cards.length - 1];
      if (lastCard) {
        lastCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const locInp = lastCard.querySelector('[data-sf="location"]');
        if (locInp) locInp.focus();
      }
    }
  }

  function openSplitFindingModal(f) {
    if (!f || isFindingResolved(f) || f.cut) return;
    state.splitSourceFinding = f;
    state.splitDraftItems = autoSuggestSplitItems(f);
    if (els.splitError) els.splitError.classList.add("hidden");
    if (els.splitSourceDetails) els.splitSourceDetails.open = false;
    if (els.splitSourceLoc) els.splitSourceLoc.textContent = f.location || "General";
    if (els.splitSourceBody) {
      els.splitSourceBody.innerHTML = `
        <div><strong>Issue:</strong>\n${escapeHtml(f.issue || "")}</div>
        <div><strong>Suggested solution:</strong>\n${escapeHtml(f.suggested_solution || "")}</div>
      `;
    }
    renderSplitDraftList(false);
    showModal(els.splitModal);
  }

  async function submitSplitFinding(ev) {
    ev.preventDefault();
    const src = state.splitSourceFinding;
    if (!src || !state.currentReview) return;
    els.splitError.classList.add("hidden");

    if (state.splitDraftItems.length < 2) {
      els.splitError.textContent = "Add at least 2 findings to split this row.";
      els.splitError.classList.remove("hidden");
      return;
    }
    for (let i = 0; i < state.splitDraftItems.length; i += 1) {
      if (!String(state.splitDraftItems[i].issue || "").trim()) {
        els.splitError.textContent = `Finding ${i + 1} needs an Issue description.`;
        els.splitError.classList.remove("hidden");
        return;
      }
    }

    const count = state.splitDraftItems.length;
    els.splitSubmitBtn.disabled = true;
    els.splitSubmitBtn.textContent = "Splitting...";
    try {
      await flushPendingActionSaves();
      state.selectedIds.delete(src.id);
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/findings`,
        {
          method: "POST",
          body: JSON.stringify({
            page_slug: state.currentPageSlug,
            action: "split",
            id: src.id,
            items: state.splitDraftItems,
          }),
        }
      );
      state.currentReview = data.review;
      state.splitSourceFinding = null;
      state.splitDraftItems = [];
      hideModal(els.splitModal);
      renderStudio({ reloadIframe: false });
      showStudioBanner(`<span class="pr-text-green">Split 1 finding into ${count} separate findings.</span>`);
    } catch (err) {
      els.splitError.textContent = err.message;
      els.splitError.classList.remove("hidden");
    } finally {
      els.splitSubmitBtn.disabled = false;
      updateSplitModalCounts();
    }
  }

  function sendHighlightPayload(payload) {
    if (!payload) return false;
    try {
      if (els.previewIframe && !els.previewIframe.classList.contains("hidden") && els.previewIframe.contentWindow) {
        els.previewIframe.contentWindow.postMessage(payload, window.location.origin);
        return true;
      }
    } catch (_) {
      // Ignore cross-frame messaging issues
    }
    return false;
  }

  function highlightInPreview(findingOrQuery) {
    const isObj = findingOrQuery && typeof findingOrQuery === "object";
    const locationText = isObj ? String(findingOrQuery.location || "").trim() : String(findingOrQuery || "").trim();
    const issueText = isObj ? String(findingOrQuery.issue || "") : "";
    const solutionText = isObj ? String(findingOrQuery.suggested_solution || "") : "";
    const findingId = isObj ? String(findingOrQuery.id || "") : "";
    const category = isObj ? String(findingOrQuery.category || "") : "";
    const subCategory = isObj ? String(findingOrQuery.sub_category || "") : "";
    const resolved = isObj ? isFindingResolved(findingOrQuery) : false;
    const issueQuotes = isObj ? extractQuotedPhrases(issueText, "") : [];
    const solutionQuotes = isObj ? extractQuotedPhrases(solutionText, "") : [];
    const quotedPhrases = isObj ? extractQuotedPhrases(issueText, solutionText) : [];
    const sectionNum = extractSectionNum(locationText);
    if (!locationText && quotedPhrases.length === 0) return;

    if (state.leftHidden) toggleLeftPane();
    setLeftTab("preview");

    if (els.previewIframe.classList.contains("hidden")) {
      showStudioBanner(`<span>Preview is unavailable for this tab, so "${escapeHtml(locationText || "location")}" cannot be highlighted.</span>`);
      return;
    }

    const expectedUrl = els.previewIframe.dataset.loadedUrl || "";
    const payload = {
      type: "crh-peer-highlight",
      query: locationText,
      location: locationText,
      issueText: issueText.slice(0, 600),
      issueQuotes,
      solutionQuotes,
      quotedPhrases,
      category,
      subCategory,
      isResolved: resolved,
      sectionNum,
      findingId,
      targetUrl: expectedUrl,
    };

    state.pendingHighlight = payload;
    try {
      const win = els.previewIframe.contentWindow;
      const doc = els.previewIframe.contentDocument;
      const framePath = win && win.location ? win.location.pathname : "";
      const docReady = Boolean(
        expectedUrl &&
        framePath === expectedUrl &&
        doc &&
        doc.readyState !== "loading" &&
        win &&
        win.__crhPeerBridgeInstalled
      );
      if (docReady) {
        state.iframeReadyUrl = expectedUrl;
        sendHighlightPayload(payload);
        state.pendingHighlight = null;
      }
    } catch (_) {
      sendHighlightPayload(payload);
    }
  }

  async function undoSingleFinding(f, btnEl) {
    const rev = state.currentReview;
    const page = getCurrentPage();
    if (!rev || !page || !f) return;
    const willRevertHtml = Boolean(f.has_html_undo || f.applied_in_hub);
    const confirmMsg = willRevertHtml
      ? `Undo this fix? This will restore the original HTML text for "${f.location || "this finding"}" and reopen its status.`
      : `Undo resolved status for "${f.location || "this finding"}" and reopen it?`;
    if (!window.confirm(confirmMsg)) return;

    if (btnEl) btnEl.disabled = true;
    try {
      const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(rev.course_code)}/findings/undo`, {
        method: "POST",
        body: JSON.stringify({
          page_slug: page.slug,
          id: f.id,
        }),
      });
      state.currentReview = data.review;
      state.expandedSolutionIds.delete(f.id);
      const htmlReverted = Boolean(data.result && data.result.html_reverted);
      renderStudio({ reloadIframe: htmlReverted });
      const msg = (data.result && data.result.message) || "Finding reopened.";
      showStudioBanner(`<span class="pr-text-green">${escapeHtml(msg)}</span>`);
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  // -------------------------------------------------------------------------
  // Mutations, Fix Mode, Apply / Prompt, & Export to Google Sheet
  // -------------------------------------------------------------------------

  async function setFixModeSelection(rawValue) {
    const rev = state.currentReview;
    if (!rev) return;
    let mode = "readonly";
    let desk_path = "";
    if (rawValue.startsWith("desk::")) {
      mode = "desk";
      desk_path = rawValue.slice("desk::".length);
    }
    try {
      const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(rev.course_code)}/fix-mode`, {
        method: "POST",
        body: JSON.stringify({ mode, desk_path }),
      });
      state.currentReview = data.review;
      state.assetsCache.clear();
      renderStudio({ reloadIframe: true });
      if (mode === "desk") {
        showStudioBanner(`<span>Fix mode unlocked on <strong>${escapeHtml((data.review.fix_mode && data.review.fix_mode.desk_label) || desk_path)}</strong>. Auto-fixable edits save atomically with 1-click Undo.</span>`);
      } else {
        showStudioBanner(`<span>Switched back to Read-only review mode.</span>`);
      }
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
      renderFixModeSelector();
    }
  }

  async function openApplySelectedModal() {
    const rev = state.currentReview;
    const ids = Array.from(state.selectedIds);
    if (!rev || ids.length === 0) return;

    els.applyError.classList.add("hidden");
    els.applyLockBanner.classList.add("hidden");
    els.applyAutoList.innerHTML = `<div class="pr-apply-item">Analyzing selected findings...</div>`;
    els.applyJetskiList.innerHTML = "";
    els.applyPromptText.value = "";
    els.applyExecuteBtn.disabled = true;
    showModal(els.applyModal);

    try {
      await flushPendingActionSaves();
      const preview = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/apply/preview`,
        {
          method: "POST",
          body: JSON.stringify({ page_slug: state.currentPageSlug, finding_ids: ids }),
        }
      );
      state.lastApplyPreview = preview;
      renderApplyModal(preview);
    } catch (err) {
      els.applyError.textContent = err.message;
      els.applyError.classList.remove("hidden");
      els.applyAutoList.innerHTML = "";
    }
  }

  function renderApplyModal(preview) {
    const rev = state.currentReview;
    const autoItems = preview.auto_items || [];
    const jetskiItems = preview.jetski_items || [];
    const fm = (rev && rev.fix_mode) || {};
    const matchingDesks = fm.matching_desks || [];

    els.applyAutoCount.textContent = String(autoItems.length);
    els.applyJetskiCount.textContent = String(jetskiItems.length);
    els.applyTargetPath.textContent = preview.target_path || preview.filename || "";

    if (autoItems.length > 0 && !preview.can_write_now) {
      const unlockDesk = matchingDesks.find((d) => !d.is_main) || matchingDesks[0] || null;
      els.applyLockBanner.innerHTML = `
        <div class="pr-lock-row">
          <span><strong>Read-only mode active.</strong> Unlock Fix mode on a writable Desk to apply these ${autoItems.length} HTML fix${autoItems.length === 1 ? "" : "es"} directly.</span>
          ${unlockDesk ? `<button id="pr-modal-unlock-desk-btn" class="pr-btn pr-btn-primary pr-btn-xs" type="button">Unlock ${escapeHtml(unlockDesk.short_label)}</button>` : ""}
        </div>
      `;
      els.applyLockBanner.classList.remove("hidden");
      const unlockBtn = document.getElementById("pr-modal-unlock-desk-btn");
      if (unlockBtn && unlockDesk) {
        unlockBtn.addEventListener("click", async () => {
          unlockBtn.disabled = true;
          unlockBtn.textContent = "Unlocking...";
          await setFixModeSelection(`desk::${unlockDesk.path}`);
          await openApplySelectedModal();
        });
      }
    } else {
      els.applyLockBanner.classList.add("hidden");
    }

    if (autoItems.length === 0) {
      els.applyAutoList.innerHTML = `<div class="pr-apply-empty">None of the selected items have deterministic exact-text replacements. Use the combined Jetski prompt below.</div>`;
    } else {
      els.applyAutoList.innerHTML = autoItems
        .map((it) => {
          const snips = (it.samples || [])
            .slice(0, 2)
            .map(
              (s) =>
                `<div class="pr-diff-sample"><div><span class="pr-diff-tag pr-diff-tag--del">Before</span> <code>${escapeHtml(s.before)}</code></div><div><span class="pr-diff-tag pr-diff-tag--add">After</span> <code>${escapeHtml(s.after)}</code></div></div>`
            )
            .join("");
          return `
            <div class="pr-apply-item">
              <div class="pr-apply-item-head">
                <strong>${escapeHtml(it.location || "General")}</strong>
                <span class="pr-pill pr-pill--images">${it.match_count} change${it.match_count === 1 ? "" : "s"}</span>
              </div>
              <div class="pr-apply-item-sub">${escapeHtml(it.summary)}</div>
              ${snips}
            </div>
          `;
        })
        .join("");
    }

    if (jetskiItems.length === 0) {
      els.applyJetskiSec.classList.add("hidden");
    } else {
      els.applyJetskiSec.classList.remove("hidden");
      els.applyJetskiList.innerHTML = jetskiItems
        .map((it) => {
          const chosen = Array.isArray(it.chosen_actions) ? it.chosen_actions.filter(Boolean) : [];
          const subText = chosen.length > 0
            ? `Chosen action${chosen.length === 1 ? "" : "s"}: ${chosen.join(" | ")}`
            : (it.suggested_solution || it.issue);
          return `<div class="pr-apply-item"><div class="pr-apply-item-head"><strong>${escapeHtml(it.location || "General")}</strong><span class="pr-pill pr-pill--closed">Needs Jetski</span></div><div class="pr-apply-item-sub">${escapeHtml(subText)}</div></div>`;
        })
        .join("");
      els.applyPromptText.value = preview.jetski_prompt || "";
      els.applyOpenJetskiLink.href = preview.open_jetski_url || "https://jetski.corp.google.com/";
    }

    els.applyExecuteBtn.disabled = !(preview.can_write_now && autoItems.length > 0);
    els.applyExecuteBtn.textContent = autoItems.length > 0
      ? `Apply ${autoItems.length} fix${autoItems.length === 1 ? "" : "es"} to HTML`
      : "No auto-fixes to apply";
  }

  async function executeBatchApply() {
    const rev = state.currentReview;
    const prev = state.lastApplyPreview;
    if (!rev || !prev) return;
    const autoIds = (prev.auto_items || []).map((x) => x.id);
    if (autoIds.length === 0) return;

    els.applyError.classList.add("hidden");
    els.applyExecuteBtn.disabled = true;
    els.applyExecuteBtn.textContent = "Applying fixes...";
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/apply/execute`,
        {
          method: "POST",
          body: JSON.stringify({ page_slug: state.currentPageSlug, finding_ids: autoIds }),
        }
      );
      state.currentReview = data.review;
      autoIds.forEach((id) => state.selectedIds.delete(id));
      state.assetsCache.clear();
      renderStudio({ reloadIframe: true });
      const appliedCount = (data.result && data.result.applied_count) || autoIds.length;
      const replCount = (data.result && data.result.total_replacements) || appliedCount;

      if ((prev.jetski_items || []).length === 0) {
        hideModal(els.applyModal);
      } else {
        els.applyAutoList.innerHTML = `<div class="pr-alert pr-alert--success">Applied ${appliedCount} finding${appliedCount === 1 ? "" : "s"} (${replCount} text update${replCount === 1 ? "" : "s"}) and marked Resolved. Copy the Jetski prompt below for the remaining ${prev.jetski_items.length} item${prev.jetski_items.length === 1 ? "" : "s"}.</div>`;
        els.applyExecuteBtn.disabled = true;
        els.applyExecuteBtn.textContent = "Applied";
      }
      showStudioBanner(
        `<span>Applied ${appliedCount} fix${appliedCount === 1 ? "" : "es"} (${replCount} HTML replacement${replCount === 1 ? "" : "s"}) and reloaded the preview. Use <strong>Undo last apply</strong> if you want to revert.</span>`
      );
    } catch (err) {
      els.applyError.textContent = err.message;
      els.applyError.classList.remove("hidden");
      els.applyExecuteBtn.disabled = false;
      els.applyExecuteBtn.textContent = `Apply ${autoIds.length} fixes to HTML`;
    }
  }

  async function undoLastApply() {
    const rev = state.currentReview;
    if (!rev) return;
    if (!window.confirm("Undo the most recent HTML batch apply and restore previous finding statuses?")) return;
    els.undoApplyBtn.disabled = true;
    try {
      const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(rev.course_code)}/apply/undo`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.currentReview = data.review;
      state.assetsCache.clear();
      renderStudio({ reloadIframe: true });
      showStudioBanner(`<span>Restored the previous HTML snapshot and finding statuses cleanly.</span>`);
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    } finally {
      els.undoApplyBtn.disabled = false;
    }
  }

  async function openJetskiPromptModal(findingIds, heading = "Copy Jetski prompt") {
    const rev = state.currentReview;
    if (!rev || !findingIds || findingIds.length === 0) return;
    els.promptModalTitle.textContent = heading;
    els.promptModalSub.textContent = `Ready-to-paste prompt for ${findingIds.length} finding${findingIds.length === 1 ? "" : "s"}.`;
    els.promptTextarea.value = "Building prompt...";
    els.promptCopyBtn.textContent = "Copy prompt";
    showModal(els.promptModal);
    try {
      await flushPendingActionSaves();
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/jetski-prompt`,
        {
          method: "POST",
          body: JSON.stringify({ page_slug: state.currentPageSlug, finding_ids: findingIds }),
        }
      );
      els.promptTextarea.value = data.prompt || "";
      els.promptOpenLink.href = data.open_url || "https://jetski.corp.google.com/";
    } catch (err) {
      els.promptTextarea.value = `Error generating prompt: ${err.message}`;
    }
  }

  function openExportSheetModal() {
    const rev = state.currentReview;
    if (!rev) return;
    els.exportError.classList.add("hidden");
    els.exportResult.classList.add("hidden");
    els.exportSubmitBtn.disabled = false;
    els.exportSubmitBtn.textContent = "Export to Google Sheet";

    const counts = (rev.summary && rev.summary.counts) || {};
    const idTotal = (counts.p0 || 0) + (counts.p1 || 0) + (counts.p2 || 0);
    const taTotal = counts.tech || 0;
    els.exportSummary.innerHTML = `
      <div class="pr-info-box-title">Ready to export ${idTotal + taTotal} active findings</div>
      <div style="font-size:1rem;margin-top:4px;">Tab 1 (<code class="pr-code">ID review</code>): <strong>${idTotal}</strong> rows (${counts.p0 || 0} P0, ${counts.p1 || 0} P1, ${counts.p2 || 0} P2) &nbsp;|&nbsp; Tab 2 (<code class="pr-code">TA check</code>): <strong>${taTotal}</strong> rows.</div>
    `;

    els.exportTitleInput.value = `Peer review - ${rev.course_code}: ${rev.course_title || rev.course_code}`;
    const linkedId = (rev.google_sheet && (rev.google_sheet.spreadsheet_url || rev.google_sheet.spreadsheet_id)) || "";
    els.exportIdInput.value = linkedId;

    const modeRadios = document.querySelectorAll('input[name="pr-export-mode"]');
    modeRadios.forEach((r) => {
      r.checked = linkedId ? r.value === "update" : r.value === "create";
    });
    syncExportModeVisibility();
    showModal(els.exportModal);
  }

  function syncExportModeVisibility() {
    const sel = document.querySelector('input[name="pr-export-mode"]:checked');
    const mode = sel ? sel.value : "create";
    els.exportTitleWrap.classList.toggle("hidden", mode !== "create");
    els.exportIdWrap.classList.toggle("hidden", mode !== "update");
  }

  async function submitExportToSheet(ev) {
    ev.preventDefault();
    const rev = state.currentReview;
    if (!rev) return;
    const sel = document.querySelector('input[name="pr-export-mode"]:checked');
    const mode = sel ? sel.value : "create";
    const title = els.exportTitleInput.value.trim();
    const spreadsheet_id = els.exportIdInput.value.trim();

    if (mode === "update" && !spreadsheet_id) {
      els.exportError.textContent = "Enter a target Google Sheet URL or ID to update in place.";
      els.exportError.classList.remove("hidden");
      return;
    }

    els.exportError.classList.add("hidden");
    els.exportResult.classList.add("hidden");
    els.exportSubmitBtn.disabled = true;
    els.exportSubmitBtn.textContent = mode === "update" ? "Updating Google Sheet..." : "Creating Google Sheet...";

    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/export-sheet`,
        {
          method: "POST",
          body: JSON.stringify({ mode, spreadsheet_id, title }),
        }
      );
      state.currentReview = data.review || state.currentReview;
      renderStudio({ reloadIframe: false });
      const exp = data.export || {};
      const url = exp.spreadsheet_url || "";
      els.exportResult.innerHTML = `
        <strong>Exported ${exp.id_rows || 0} ID review + ${exp.ta_rows || 0} TA check rows (${exp.ta_links || 0} clickable official doc links).</strong>
        ${url ? ` <a class="pr-btn-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">Open Google Sheet</a>` : ""}
      `;
      els.exportResult.classList.remove("hidden");
      showStudioBanner(
        `<span>Exported WCAG AAA 2-tab Google Sheet (${exp.id_rows || 0} ID + ${exp.ta_rows || 0} TA rows).</span>` +
        (url ? `<a class="pr-btn-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">Open Google Sheet</a>` : "")
      );
    } catch (err) {
      els.exportError.textContent = err.message;
      els.exportError.classList.remove("hidden");
    } finally {
      els.exportSubmitBtn.disabled = false;
      els.exportSubmitBtn.textContent = "Export to Google Sheet";
    }
  }

  async function mutateFinding(payload) {
    if (!state.currentReview) return;
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/findings`,
        {
          method: "POST",
          body: JSON.stringify({ page_slug: state.currentPageSlug, ...payload }),
        }
      );
      state.currentReview = data.review;
      renderStudio({ reloadIframe: false });
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    }
  }

  async function createNewFinding(section = "p1") {
    if (!state.currentReview) return;
    const beforeIds = new Set(((getCurrentPage() && getCurrentPage().findings) || []).map((f) => f.id));
    await mutateFinding({
      action: "add",
      section,
      category: section === "tech" ? "Technical accuracy" : "Writing",
      sub_category: section === "tech" ? "" : "style & clarity",
      ta_priority: section === "tech" ? "Check" : "",
      location: "",
      issue: "",
      suggested_solution: "",
      source: "manual",
    });
    const afterFindings = (getCurrentPage() && getCurrentPage().findings) || [];
    const created = afterFindings.find((f) => !beforeIds.has(f.id));
    if (created) {
      if (state.rightTab !== "all" && state.rightTab !== section) {
        state.rightTab = section;
      }
      state.editingFindingId = created.id;
      renderRightPane();
    }
  }

  async function promotePrecheck(precheckId, btnEl) {
    if (!state.currentReview) return;
    if (btnEl) btnEl.disabled = true;
    await mutateFinding({ action: "promote_precheck", precheck_id: precheckId });
    showStudioBanner(`<span>Promoted pre-check hit into your findings table. You can edit or re-prioritize it on the right.</span>`);
  }

  async function runPrechecks(singlePage = true) {
    if (!state.currentReview) return;
    els.studioPrecheckBtn.disabled = true;
    els.runPagePrecheckBtn.disabled = true;
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/precheck`,
        {
          method: "POST",
          body: JSON.stringify({ page_slug: singlePage ? state.currentPageSlug : "" }),
        }
      );
      state.currentReview = data.review;
      renderStudio({ reloadIframe: false });
      setLeftTab("parity");
      const page = getCurrentPage();
      const hits = (page && page.prechecks && page.prechecks.items) || [];
      showStudioBanner(
        `<span>Quick deterministic check finished on <strong>${escapeHtml((page && page.tab_title) || "page")}</strong>: ${hits.length} item${hits.length === 1 ? "" : "s"} flagged in the Parity &amp; pre-checks tab.</span>`
      );
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    } finally {
      els.studioPrecheckBtn.disabled = false;
      els.runPagePrecheckBtn.disabled = false;
    }
  }

  async function recheckParity() {
    if (!state.currentReview) return;
    els.recheckParityBtn.disabled = true;
    els.recheckParityBtn.textContent = "Checking...";
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/parity`,
        { method: "POST", body: JSON.stringify({}) }
      );
      state.currentReview = data.review;
      state.assetsCache.clear();
      renderStudio({ reloadIframe: true });
      showStudioBanner(`<span>Parity check refreshed against Course Map and GitHub remote branches.</span>`);
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    } finally {
      els.recheckParityBtn.disabled = false;
      els.recheckParityBtn.textContent = "Re-check parity";
    }
  }

  async function remountWorktree(code) {
    const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(code)}/worktree/ensure`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (state.currentReview && state.currentReview.course_code === code && data.review) {
      state.currentReview = data.review;
      state.assetsCache.clear();
      renderStudio({ reloadIframe: true });
    }
  }

  async function removeWorktree(code) {
    if (!window.confirm(`Remove the temporary read-only worktree /tmp/review-${code}? Your saved findings JSON will stay intact and you can remount anytime.`)) {
      return;
    }
    const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(code)}/worktree/remove`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (state.currentReview && state.currentReview.course_code === code && data.review) {
      state.currentReview = data.review;
      renderStudio({ reloadIframe: false });
    }
  }

  function openJetskiAuditModal() {
    const rev = state.currentReview;
    const page = getCurrentPage();
    if (!rev) return;
    els.auditError.classList.add("hidden");
    els.auditResultBox.classList.add("hidden");
    els.auditLaunchBtn.disabled = false;
    els.auditLaunchBtn.textContent = "Start Jetski audit";
    els.auditPageName.textContent = page ? page.tab_title : "Current page";
    const htmlPages = (rev.pages || []).filter((p) => p.filename).length;
    els.auditCourseCount.textContent = String(htmlPages);
    showModal(els.auditModal);
  }

  async function launchJetskiAudit() {
    const rev = state.currentReview;
    if (!rev) return;
    const scopeInput = document.querySelector('input[name="pr-audit-scope"]:checked');
    const scope = scopeInput ? scopeInput.value : "page";
    els.auditError.classList.add("hidden");
    els.auditLaunchBtn.disabled = true;
    els.auditLaunchBtn.textContent = "Starting Jetski chat...";
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(rev.course_code)}/run-jetski-audit`,
        {
          method: "POST",
          body: JSON.stringify({ scope, page_slug: state.currentPageSlug }),
        }
      );
      state.currentReview = data.review || state.currentReview;
      state.lastAuditPrompt = data.prompt || "";
      els.auditOpenLink.href = data.open_url || "https://jetski.corp.google.com/";
      els.auditResultBox.classList.remove("hidden");

      if (data.launched) {
        els.auditResultMsg.textContent = "Jetski peer-review session started. Findings will appear live in this Studio as each page completes.";
        if (isInJetskiSidecar() && data.conversation_id) {
          try {
            window.sidecar.ui.toggleConversation(data.conversation_id, { split: "right", replace: true });
            hideModal(els.auditModal);
          } catch (_) {
            // Fall back to visible Open link
          }
        }
      } else {
        els.auditResultMsg.textContent = `Could not auto-start via agentapi (${data.error || "unavailable"}). Use Open Jetski chat or Copy prompt below.`;
      }
      showStudioBanner(
        `<span>Jetski audit session ready (${escapeHtml(scope === "course" ? "Full course" : state.currentPageSlug)}). Findings auto-refresh here when saved.</span>` +
        `<a class="pr-btn-link" href="${escapeHtml(data.open_url)}" target="_blank" rel="noopener">Open Jetski chat</a>`
      );
    } catch (err) {
      els.auditError.textContent = err.message;
      els.auditError.classList.remove("hidden");
    } finally {
      els.auditLaunchBtn.disabled = false;
      els.auditLaunchBtn.textContent = "Start Jetski audit";
    }
  }

  function toggleLeftPane() {
    state.leftHidden = !state.leftHidden;
    els.leftPane.classList.toggle("hidden", state.leftHidden);
    els.splitDivider.classList.toggle("hidden", state.leftHidden);
    els.studioToggleLeftBtn.textContent = state.leftHidden ? "Show preview" : "Hide preview";
  }

  // -------------------------------------------------------------------------
  // Draggable Split Divider
  // -------------------------------------------------------------------------

  function setupSplitDrag() {
    let dragging = false;
    els.splitDivider.title = "Drag to resize, or double-click to reset to 50% / 50%";
    els.splitDivider.addEventListener("dblclick", () => {
      els.leftPane.style.width = "50%";
    });
    els.splitDivider.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      dragging = true;
      els.splitDivider.classList.add("is-dragging");
      els.previewIframe.style.pointerEvents = "none";
    });
    window.addEventListener("mousemove", (ev) => {
      if (!dragging) return;
      const rect = els.splitShell.getBoundingClientRect();
      const pct = Math.min(70, Math.max(24, ((ev.clientX - rect.left) / rect.width) * 100));
      els.leftPane.style.width = `${pct.toFixed(1)}%`;
    });
    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      els.splitDivider.classList.remove("is-dragging");
      els.previewIframe.style.pointerEvents = "";
    });
  }

  // -------------------------------------------------------------------------
  // Routing & Event Wiring
  // -------------------------------------------------------------------------

  async function applyRoute() {
    const hash = window.location.hash || "#/";
    if (hash === "#new") {
      stopPolling();
      els.studioView.classList.add("hidden");
      els.dashboardView.classList.remove("hidden");
      document.title = "Peer Review Studio | CLS ID Hub";
      await loadDashboard();
      openNewReviewModal();
      return;
    }
    const m = hash.match(/^#\/([^/]+)(?:\/([^/]+))?$/);
    if (m) {
      const code = decodeURIComponent(m[1]);
      const slug = m[2] ? decodeURIComponent(m[2]) : "";
      const inSameCourse =
        state.currentReview &&
        state.currentReview.course_code === code &&
        !els.studioView.classList.contains("hidden");
      if (inSameCourse) {
        const targetSlug = slug || state.currentPageSlug;
        if (targetSlug && targetSlug === state.currentPageSlug) {
          return;
        }
        if (targetSlug && (state.currentReview.pages || []).some((p) => p.slug === targetSlug)) {
          state.currentPageSlug = targetSlug;
          state.editingFindingId = null;
          state.selectedIds.clear();
          state.pendingHighlight = null;
          renderStudio({ reloadIframe: true });
          if (els.findingsScroll) els.findingsScroll.scrollTop = 0;
          return;
        }
      }
      await openStudio(code, slug);
      return;
    }
    stopPolling();
    state.currentReview = null;
    els.studioView.classList.add("hidden");
    els.dashboardView.classList.remove("hidden");
    document.title = "Peer Review Studio | CLS ID Hub";
    await loadDashboard();
  }

  // Modal close buttons + backdrop click
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      hideModal(document.getElementById(btn.dataset.closeModal));
    });
  });
  [els.newModal, els.auditModal, els.applyModal, els.promptModal, els.exportModal, els.manualTabModal, els.splitModal, els.imgModal].forEach((backdrop) => {
    if (!backdrop) return;
    backdrop.addEventListener("click", (ev) => {
      if (ev.target === backdrop) hideModal(backdrop);
    });
  });

  // Dashboard listeners
  els.dashRefreshBtn.addEventListener("click", loadDashboard);
  els.startNewBtn.addEventListener("click", openNewReviewModal);
  els.emptyStartBtn.addEventListener("click", openNewReviewModal);

  document.querySelectorAll("[data-dash-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.dashFilter = btn.dataset.dashFilter;
      renderDashboard();
    });
  });

  els.dashTbody.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("[data-row-action]");
    if (!btn) return;
    const action = btn.dataset.rowAction;
    const code = btn.dataset.code;
    if (action === "open") {
      window.location.hash = `#/${encodeURIComponent(code)}`;
      return;
    }
    btn.disabled = true;
    try {
      if (action === "remove-wt") {
        await removeWorktree(code);
      } else if (action === "ensure-wt") {
        await remountWorktree(code);
      } else if (action === "toggle-archive") {
        const nextStatus = btn.dataset.status === "archived" ? "active" : "archived";
        await apiJson(`/api/peer-reviews/${encodeURIComponent(code)}/status`, {
          method: "POST",
          body: JSON.stringify({ status: nextStatus }),
        });
      }
      await loadDashboard();
    } catch (err) {
      els.dashError.textContent = err.message;
      els.dashError.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });

  // Start new review form
  els.newForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    els.newError.classList.add("hidden");
    const cmUrl = els.inputCmUrl.value.trim();
    const code = els.inputCode.value.trim();
    const branch = els.inputBranch.value.trim();
    const gdoc = els.inputGdoc.value.trim();
    if (!cmUrl && !code) {
      els.newError.textContent = "Enter either a Course Map Google Sheet URL or a Course Code.";
      els.newError.classList.remove("hidden");
      return;
    }
    els.newSubmitBtn.disabled = true;
    els.newSubmitBtn.textContent = "Verifying parity & worktree...";
    try {
      const data = await apiJson("/api/peer-reviews", {
        method: "POST",
        body: JSON.stringify({
          course_map_url: cmUrl,
          course_code: code,
          branch,
          google_doc_url: gdoc,
        }),
      });
      hideModal(els.newModal);
      els.newForm.reset();
      const createdCode = data.review && data.review.course_code;
      if (createdCode) {
        window.location.hash = `#/${encodeURIComponent(createdCode)}`;
      } else {
        await loadDashboard();
      }
    } catch (err) {
      els.newError.textContent = err.message;
      els.newError.classList.remove("hidden");
    } finally {
      els.newSubmitBtn.disabled = false;
      els.newSubmitBtn.textContent = "Verify parity & open studio";
    }
  });

  // Studio listeners
  els.studioBackBtn.addEventListener("click", () => {
    window.location.hash = "#/";
  });
  els.pageSelect.addEventListener("change", () => {
    navigateToPageSlug(els.pageSelect.value);
  });
  els.pagePrevBtn.addEventListener("click", () => {
    const pages = (state.currentReview && state.currentReview.pages) || [];
    const idx = pages.findIndex((p) => p.slug === state.currentPageSlug);
    if (idx > 0) navigateToPageSlug(pages[idx - 1].slug);
  });
  els.pageNextBtn.addEventListener("click", () => {
    const pages = (state.currentReview && state.currentReview.pages) || [];
    const idx = pages.findIndex((p) => p.slug === state.currentPageSlug);
    if (idx >= 0 && idx < pages.length - 1) navigateToPageSlug(pages[idx + 1].slug);
  });
  els.fixModeSelect.addEventListener("change", () => {
    setFixModeSelection(els.fixModeSelect.value);
  });
  els.undoApplyBtn.addEventListener("click", undoLastApply);

  els.studioExportBtn.addEventListener("click", openExportSheetModal);
  document.querySelectorAll('input[name="pr-export-mode"]').forEach((r) => {
    r.addEventListener("change", syncExportModeVisibility);
  });
  els.exportForm.addEventListener("submit", submitExportToSheet);

  els.studioPrecheckBtn.addEventListener("click", () => runPrechecks(true));
  els.runPagePrecheckBtn.addEventListener("click", () => runPrechecks(true));
  els.recheckParityBtn.addEventListener("click", recheckParity);
  els.studioJetskiBtn.addEventListener("click", openJetskiAuditModal);
  els.auditLaunchBtn.addEventListener("click", launchJetskiAudit);
  els.auditCopyBtn.addEventListener("click", () => {
    if (state.lastAuditPrompt) copyTextToClipboard(state.lastAuditPrompt, els.auditCopyBtn, "Copy prompt");
  });
  els.studioToggleLeftBtn.addEventListener("click", toggleLeftPane);
  els.studioBannerClose.addEventListener("click", hideStudioBanner);
  els.previewReloadBtn.addEventListener("click", () => {
    if (els.previewIframe.dataset.loadedUrl) {
      state.iframeReadyUrl = "";
      els.previewIframe.src = els.previewIframe.dataset.loadedUrl + `?t=${Date.now()}`;
    }
  });
  els.previewIframe.addEventListener("load", () => {
    const loadedBase = els.previewIframe.dataset.loadedUrl || "";
    try {
      const win = els.previewIframe.contentWindow;
      const framePath = win && win.location ? win.location.pathname : "";
      if (loadedBase && framePath === loadedBase) {
        state.iframeReadyUrl = loadedBase;
      } else {
        state.iframeReadyUrl = framePath || loadedBase;
      }
    } catch (_) {
      state.iframeReadyUrl = loadedBase;
    }
    if (state.pendingHighlight) {
      const pending = state.pendingHighlight;
      if (!pending.targetUrl || pending.targetUrl === state.iframeReadyUrl) {
        state.pendingHighlight = null;
        setTimeout(() => sendHighlightPayload(pending), 120);
      }
    }
  });
  window.addEventListener("message", (ev) => {
    if (ev.origin !== window.location.origin) return;
    const d = ev.data;
    if (!d) return;
    if (d.type === "crh-peer-bridge-ready") {
      const loadedBase = els.previewIframe.dataset.loadedUrl || "";
      if (d.pathname && (!loadedBase || d.pathname === loadedBase)) {
        state.iframeReadyUrl = d.pathname;
        if (state.pendingHighlight && (!state.pendingHighlight.targetUrl || state.pendingHighlight.targetUrl === d.pathname)) {
          const pending = state.pendingHighlight;
          state.pendingHighlight = null;
          setTimeout(() => sendHighlightPayload(pending), 30);
        }
      }
      return;
    }
    if (d.type !== "crh-peer-highlight-result") return;
    if (!d.found) {
      showStudioBanner(
        `<span>Could not pinpoint <strong>${escapeHtml(d.location || "that location")}</strong> in the preview (the text may already be edited or page-wide).</span>`
      );
    }
  });
  els.remountWtBtn.addEventListener("click", async () => {
    if (!state.currentReview) return;
    els.remountWtBtn.disabled = true;
    els.remountWtBtn.textContent = "Remounting...";
    try {
      await remountWorktree(state.currentReview.course_code);
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    } finally {
      els.remountWtBtn.disabled = false;
      els.remountWtBtn.textContent = "Remount read-only worktree";
    }
  });

  // Bulk selection & apply listeners
  els.selectAllBtn.addEventListener("click", () => {
    getVisibleFindingsOnCurrentPage().forEach((f) => {
      if (!f.cut && !isFindingResolved(f)) state.selectedIds.add(f.id);
    });
    renderRightPane();
  });
  els.selectAutofixBtn.addEventListener("click", () => {
    state.selectedIds.clear();
    getVisibleFindingsOnCurrentPage().forEach((f) => {
      if (!f.cut && !isFindingResolved(f) && f.autofix && f.autofix.auto_fixable) state.selectedIds.add(f.id);
    });
    renderRightPane();
  });
  els.selectClearBtn.addEventListener("click", () => {
    state.selectedIds.clear();
    renderRightPane();
  });
  els.bulkApplyBtn.addEventListener("click", openApplySelectedModal);
  els.bulkPromptBtn.addEventListener("click", () => {
    const ids = Array.from(state.selectedIds);
    if (ids.length > 0) openJetskiPromptModal(ids, `Combined Jetski prompt (${ids.length} findings)`);
  });
  els.applyExecuteBtn.addEventListener("click", executeBatchApply);
  els.applyCopyPromptBtn.addEventListener("click", () => {
    if (els.applyPromptText.value) copyTextToClipboard(els.applyPromptText.value, els.applyCopyPromptBtn, "Copy Jetski prompt");
  });
  els.promptCopyBtn.addEventListener("click", () => {
    if (els.promptTextarea.value) copyTextToClipboard(els.promptTextarea.value, els.promptCopyBtn, "Copy prompt");
  });

  document.querySelectorAll(".pr-ltab").forEach((btn) => {
    btn.addEventListener("click", () => setLeftTab(btn.dataset.ltab));
  });

  document.querySelectorAll(".pr-rtab").forEach((btn) => {
    btn.addEventListener("click", () => setRightTab(btn.dataset.rtab));
  });

  document.querySelectorAll("[data-cat-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.catFilter = btn.dataset.catFilter;
      renderRightPane();
    });
  });
  els.filterHideResolved.addEventListener("change", () => {
    state.hideResolved = els.filterHideResolved.checked;
    renderRightPane();
  });
  els.filterWarningsOnly.addEventListener("change", () => {
    state.warningsOnly = els.filterWarningsOnly.checked;
    renderRightPane();
  });
  els.filterShowCut.addEventListener("change", () => {
    state.showCut = els.filterShowCut.checked;
    renderRightPane();
  });
  els.addFindingBtn.addEventListener("click", () => {
    createNewFinding(state.rightTab === "all" ? "p1" : state.rightTab);
  });

  // Split finding modal listeners
  if (els.splitForm) {
    els.splitForm.addEventListener("submit", submitSplitFinding);
  }
  if (els.splitAddRowBtn) {
    els.splitAddRowBtn.addEventListener("click", () => {
      const src = state.splitSourceFinding;
      if (!src) return;
      const baseSec = src.section || "p1";
      state.splitDraftItems.push({
        section: baseSec,
        category: baseSec === "tech" ? "Technical accuracy" : (src.category || "Writing"),
        sub_category: baseSec === "tech" ? "" : (src.sub_category || "style & clarity"),
        ta_priority: baseSec === "tech" ? (src.ta_priority || "Check") : "",
        location: src.location || "",
        issue: "",
        suggested_solution: "",
      });
      renderSplitDraftList(true);
    });
  }
  if (els.splitAutosplitBtn) {
    els.splitAutosplitBtn.addEventListener("click", () => {
      if (!state.splitSourceFinding) return;
      state.splitDraftItems = autoSuggestSplitItems(state.splitSourceFinding);
      if (els.splitError) els.splitError.classList.add("hidden");
      renderSplitDraftList(false);
    });
  }

  // Manual tabs
  els.addManualTabBtn.addEventListener("click", () => {
    els.manualTabInput.value = "";
    showModal(els.manualTabModal);
    els.manualTabInput.focus();
  });
  els.manualTabForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!state.currentReview) return;
    const title = els.manualTabInput.value.trim();
    if (!title) return;
    try {
      const data = await apiJson(
        `/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}/pages`,
        { method: "POST", body: JSON.stringify({ action: "add", title }) }
      );
      state.currentReview = data.review;
      const pages = state.currentReview.pages || [];
      if (pages.length > 0) {
        state.currentPageSlug = pages[pages.length - 1].slug;
      }
      state.selectedIds.clear();
      hideModal(els.manualTabModal);
      renderStudio({ reloadIframe: true });
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    }
  });
  els.removeManualTabBtn.addEventListener("click", async () => {
    const rev = state.currentReview;
    const page = getCurrentPage();
    if (!rev || !page || !page.is_manual) return;
    if (!window.confirm(`Remove manual tab "${page.tab_title}" and its findings?`)) return;
    try {
      const data = await apiJson(`/api/peer-reviews/${encodeURIComponent(rev.course_code)}/pages`, {
        method: "POST",
        body: JSON.stringify({ action: "remove", slug: page.slug }),
      });
      state.currentReview = data.review;
      const pages = state.currentReview.pages || [];
      state.currentPageSlug = pages.length > 0 ? pages[0].slug : "";
      state.selectedIds.clear();
      renderStudio({ reloadIframe: true });
    } catch (err) {
      showStudioBanner(`<span class="pr-text-red">${escapeHtml(err.message)}</span>`);
    }
  });

  window.addEventListener("hashchange", applyRoute);
  window.addEventListener("focus", () => {
    if (state.currentReview && !state.editingFindingId) {
      apiJson(`/api/peer-reviews/${encodeURIComponent(state.currentReview.course_code)}`)
        .then((d) => {
          if (d.review && d.review.file_mtime !== state.currentReview.file_mtime) {
            state.currentReview = d.review;
            state.assetsCache.clear();
            renderStudio({ reloadIframe: true });
          }
        })
        .catch(() => {});
    }
  });

  setupSplitDrag();
  applyRoute();
})();
