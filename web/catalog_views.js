(() => {
  "use strict";

  const SPLIT_RATIO_KEY = "crh-catalog-split-ratio";

  const state = {
    activeView: "id-friendly", // "id-friendly" | "github" | "draft"
    splitOpen: false,
    splitLeft: "draft", // "draft" | "github" | "id-friendly"
    splitRight: "slide-view", // "slide-view" | "draft" | "github" | "id-friendly"
    splitRatio: 0.54,
    githubLoaded: false,
    draftLoaded: false,
    slideFrameLoaded: false,
    slideFrameReady: false,
    lastSlidePayload: null,
    draftStatus: null,
    editorOpen: false,
    editorDirty: false,
    editorSearchPos: 0,
    resetConfirmTimer: null,
    githubSync: {
      boundWin: null,
      items: [],
      activeIndex: 0,
      scrollLockUntil: 0,
      lastHighlightedEl: null,
    },
  };

  try {
    const savedRatio = parseFloat(window.localStorage.getItem(SPLIT_RATIO_KEY) || "");
    if (Number.isFinite(savedRatio) && savedRatio >= 0.25 && savedRatio <= 0.75) {
      state.splitRatio = savedRatio;
    }
  } catch (_) {
    // Ignore storage errors
  }

  const els = {
    searchWrap: document.getElementById("cat-search-wrap"),
    tabBtns: Array.from(document.querySelectorAll("[data-cat-view]")),
    draftDirtyDot: document.getElementById("cat-draft-dirty-dot"),
    splitToggleBtn: document.getElementById("cat-split-toggle-btn"),
    draftToolbar: document.getElementById("cat-draft-toolbar"),
    draftStatusText: document.getElementById("cat-draft-status-text"),
    draftEditBtn: document.getElementById("cat-draft-edit-btn"),
    draftDiffBtn: document.getElementById("cat-draft-diff-btn"),
    draftProposeBtn: document.getElementById("cat-draft-propose-btn"),
    draftCopyPromptBtn: document.getElementById("cat-draft-copy-prompt-btn"),
    draftResetBtn: document.getElementById("cat-draft-reset-btn"),
    branchNotice: document.getElementById("cat-branch-notice"),
    branchNoticeText: document.getElementById("cat-branch-notice-text"),
    lastPrLink: document.getElementById("cat-last-pr-link"),

    singleStage: document.getElementById("cat-single-stage"),
    idFriendlyShell: document.getElementById("cat-id-friendly-shell"),
    githubPane: document.getElementById("cat-github-pane"),
    githubRefCode: document.getElementById("cat-github-ref-code"),
    githubReloadBtn: document.getElementById("cat-github-reload-btn"),
    githubIframe: document.getElementById("cat-github-iframe"),

    draftPane: document.getElementById("cat-draft-pane"),
    draftPaneMeta: document.getElementById("cat-draft-pane-meta"),
    draftReloadBtn: document.getElementById("cat-draft-reload-btn"),
    draftIframe: document.getElementById("cat-draft-iframe"),

    slidePane: document.getElementById("cat-slide-pane"),
    slideCounter: document.getElementById("cat-slide-counter"),
    slideSourceNote: document.getElementById("cat-slide-source-note"),
    slidePrevBtn: document.getElementById("cat-slide-prev-btn"),
    slideNextBtn: document.getElementById("cat-slide-next-btn"),
    slideItemTitle: document.getElementById("cat-slide-item-title"),
    slideViewport: document.getElementById("cat-slide-viewport"),
    slidePlaceholder: document.getElementById("cat-slide-placeholder"),
    slideIframe: document.getElementById("cat-slide-iframe"),
    slideSubSlides: document.getElementById("cat-slide-subslides"),
    slideHint: document.getElementById("cat-slide-hint"),

    htmlEditorPanel: document.getElementById("cat-html-editor-panel"),
    editorFindInput: document.getElementById("cat-editor-find-input"),
    editorFindNextBtn: document.getElementById("cat-editor-find-next-btn"),
    editorFindStatus: document.getElementById("cat-editor-find-status"),
    editorSaveMsg: document.getElementById("cat-editor-save-msg"),
    editorCancelBtn: document.getElementById("cat-editor-cancel-btn"),
    editorSaveBtn: document.getElementById("cat-editor-save-btn"),
    htmlTextarea: document.getElementById("cat-html-textarea"),

    splitStage: document.getElementById("cat-split-stage"),
    splitLeft: document.getElementById("cat-split-left"),
    splitRight: document.getElementById("cat-split-right"),
    splitDivider: document.getElementById("cat-split-divider"),
    splitLeftSelect: document.getElementById("cat-split-left-select"),
    splitRightSelect: document.getElementById("cat-split-right-select"),
    splitLeftBody: document.getElementById("cat-split-left-body"),
    splitRightBody: document.getElementById("cat-split-right-body"),
    splitSwapBtn: document.getElementById("cat-split-swap-btn"),

    diffModal: document.getElementById("cat-diff-modal"),
    diffModalMeta: document.getElementById("cat-diff-modal-meta"),
    diffCloseBtn: document.getElementById("cat-diff-close-btn"),
    diffDoneBtn: document.getElementById("cat-diff-done-btn"),
    diffPre: document.getElementById("cat-diff-pre"),
    diffCopyPromptBtn: document.getElementById("cat-diff-copy-prompt-btn"),
    diffProposeBtn: document.getElementById("cat-diff-propose-btn"),

    proposeModal: document.getElementById("cat-propose-modal"),
    proposeCloseBtn: document.getElementById("cat-propose-close-btn"),
    proposeCancelBtn: document.getElementById("cat-propose-cancel-btn"),
    proposeForm: document.getElementById("cat-propose-form"),
    proposeSummary: document.getElementById("cat-propose-summary"),
    proposeBranch: document.getElementById("cat-propose-branch"),
    proposeCommit: document.getElementById("cat-propose-commit"),
    proposePrTitle: document.getElementById("cat-propose-pr-title"),
    proposeFeedback: document.getElementById("cat-propose-feedback"),
    proposeCopyBtn: document.getElementById("cat-propose-copy-btn"),
    proposeOpenPrLink: document.getElementById("cat-propose-open-pr-link"),
    proposeSubmitBtn: document.getElementById("cat-propose-submit-btn"),

    snackbar: document.getElementById("cat-demo-snackbar"),
    snackbarMsg: document.getElementById("cat-snackbar-msg"),
  };

  let snackTimer = null;
  function notify(msg) {
    if (!els.snackbar || !els.snackbarMsg) return;
    els.snackbarMsg.textContent = msg;
    els.snackbar.classList.remove("hidden");
    window.clearTimeout(snackTimer);
    snackTimer = window.setTimeout(() => {
      els.snackbar.classList.add("hidden");
    }, 2800);
  }

  function viewNodeFor(viewKey) {
    if (viewKey === "github") return els.githubPane;
    if (viewKey === "draft") return els.draftPane;
    if (viewKey === "slide-view") return els.slidePane;
    return els.idFriendlyShell;
  }

  function rescaleSplitSlideIframe() {
    if (!els.slideViewport || !els.slideIframe) return;
    const w = els.slideViewport.clientWidth;
    if (w <= 0) return;
    els.slideIframe.style.transform = `scale(${(w / 1280).toFixed(5)})`;
  }

  if (typeof ResizeObserver === "function" && els.slideViewport) {
    const ro = new ResizeObserver(() => rescaleSplitSlideIframe());
    ro.observe(els.slideViewport);
  }

  function postDraftExternalHostState() {
    if (!els.draftIframe || !els.draftIframe.contentWindow) return;
    // In Split Screen, hide draft's internal right slide dock so the pane stays clean learner HTML
    const useExternal = Boolean(state.splitOpen);
    try {
      els.draftIframe.contentWindow.postMessage(
        { type: "CATALOG_EXTERNAL_SLIDE_HOST", enabled: useExternal },
        "*"
      );
    } catch (_) {
      // Ignore pre-load timing
    }
  }

  function ensureFrameLoaded(viewKey, { forceReload = false } = {}) {
    const ts = Date.now();
    if (viewKey === "github" && els.githubIframe) {
      if (!state.githubLoaded || forceReload) {
        state.githubSync.boundWin = null;
        els.githubIframe.src = `/component-catalog-frame/github/component_catalog.html?v=${ts}`;
        state.githubLoaded = true;
      }
    }
    if (viewKey === "draft" && els.draftIframe) {
      if (!state.draftLoaded || forceReload) {
        const extParam = state.splitOpen ? "1" : "0";
        els.draftIframe.src = `/component-catalog-frame/draft/component_catalog.html?external_slide=${extParam}&v=${ts}`;
        state.draftLoaded = true;
      } else {
        postDraftExternalHostState();
      }
    }
    if (viewKey === "slide-view" && els.slideIframe) {
      if (!state.slideFrameLoaded || forceReload) {
        state.slideFrameReady = false;
        if (els.slidePlaceholder) {
          els.slidePlaceholder.textContent = "Loading 16:9 Slide view...";
          els.slidePlaceholder.classList.remove("hidden");
        }
        els.slideIframe.src = `/component-catalog-frame/draft/component_catalog.html?stage=1&inline=1&pid=split-slide&v=${ts}`;
        state.slideFrameLoaded = true;
      }
      rescaleSplitSlideIframe();
    }
  }

  function applySplitRatio() {
    if (!els.splitLeft || !els.splitRight) return;
    const pct = (state.splitRatio * 100).toFixed(2);
    els.splitLeft.style.flex = `0 0 ${pct}%`;
    els.splitRight.style.flex = "1 1 0%";
    window.requestAnimationFrame(rescaleSplitSlideIframe);
  }

  function isViewVisible(viewKey) {
    if (state.splitOpen) {
      return state.splitLeft === viewKey || state.splitRight === viewKey;
    }
    return state.activeView === viewKey;
  }

  // ---- Split Screen Slide View Rendering ----
  function renderSplitSlidePayload(payload, sourceLabel) {
    if (!payload) return;
    state.lastSlidePayload = payload;
    if (els.slideCounter) {
      els.slideCounter.textContent = `Slide ${payload.index + 1} of ${payload.total}`;
    }
    if (els.slideSourceNote && sourceLabel) {
      els.slideSourceNote.textContent = sourceLabel;
    }
    if (els.slideItemTitle) {
      els.slideItemTitle.textContent = payload.title || `Slide ${payload.index + 1}`;
    }
    if (els.slidePrevBtn) els.slidePrevBtn.disabled = payload.index <= 0;
    if (els.slideNextBtn) els.slideNextBtn.disabled = payload.index >= payload.total - 1;

    if (els.slideSubSlides) {
      els.slideSubSlides.innerHTML = "";
      const sibs = Array.isArray(payload.siblings) ? payload.siblings : [];
      if (sibs.length > 1) {
        const lbl = document.createElement("span");
        lbl.className = "cat-slide-sub-label";
        lbl.textContent = "Component slides:";
        els.slideSubSlides.appendChild(lbl);
        sibs.forEach((s) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cat-slide-sub-pill" + (s.index === payload.index ? " is-active" : "");
          btn.textContent = s.label;
          btn.addEventListener("click", () => {
            stepSplitSlideSource({ index: s.index, scrollLeft: false });
          });
          els.slideSubSlides.appendChild(btn);
        });
        els.slideSubSlides.classList.remove("hidden");
      } else {
        els.slideSubSlides.classList.add("hidden");
      }
    }

    if (state.slideFrameReady && els.slideIframe && els.slideIframe.contentWindow) {
      try {
        els.slideIframe.contentWindow.postMessage(payload, "*");
      } catch (_) {
        // Ignore postMessage errors
      }
    }
  }

  function stepSplitSlideSource({ delta = 0, index = null, scrollLeft = true }) {
    if (!state.splitOpen || state.splitRight !== "slide-view") return;
    if (state.splitLeft === "draft" && els.draftIframe && els.draftIframe.contentWindow) {
      try {
        els.draftIframe.contentWindow.postMessage(
          index !== null
            ? { type: "CATALOG_EXTERNAL_SLIDE_STEP", index, scrollLeft }
            : { type: "CATALOG_EXTERNAL_SLIDE_STEP", delta, scrollLeft },
          "*"
        );
      } catch (_) {
        // Ignore
      }
    } else if (state.splitLeft === "github") {
      const nextIdx = index !== null ? index : (state.githubSync.activeIndex + delta);
      selectGithubSlideIndex(nextIdx, { scrollLeft });
    }
  }

  // ---- Same-Origin Read-Only Sync Bridge for GitHub Official (origin/main) ----
  function formatSubLabel(item, pos) {
    if (!item || !item.subSlide) return `Slide ${pos + 1}`;
    const map = {
      "scenario-prompt": "Prompt",
      "scenario-sim": "Simulation",
      "scenario-victory-img": "Victory",
      "faq-question": "Question",
      "faq-answer": "Answer",
      "topic-breakdown-overview": "Overview",
      "bullet-list-overview": "Overview",
      "admonition-overview": "Overview",
      "checklist-series-overview": "Overview",
      "summary-overview": "Overview",
      "objectives-overview": "Overview",
      "steps-overview": "Overview",
      "lesson-tab-item": `Tab ${typeof item.subSlideRowIndex === "number" ? item.subSlideRowIndex + 1 : pos + 1}`,
      "pw-step-item": `Step ${typeof item.subSlideRowIndex === "number" ? item.subSlideRowIndex + 1 : pos + 1}`,
    };
    return map[item.subSlide] || `Slide ${pos + 1}`;
  }

  function buildGithubSlidePayload(win, items, idx) {
    if (!win || !items.length) return null;
    const safeIdx = Math.max(0, Math.min(items.length - 1, idx));
    const item = items[safeIdx];
    if (!item) return null;
    if (!item.subSlide && item.element && typeof win.describeStageElement === "function") {
      try {
        const meta = win.describeStageElement(item.element, item.index);
        if (meta && meta.title) item.title = meta.title;
      } catch (_) {}
    }
    let serialized = "";
    try {
      serialized = typeof win.serializeElementForStage === "function" ? win.serializeElementForStage(item) : "";
      if (typeof win.resolveStageHtmlMediaUrls === "function") {
        serialized = win.resolveStageHtmlMediaUrls(serialized);
      }
    } catch (_) {
      serialized = "";
    }
    const siblings = [];
    if (item.element) {
      items.forEach((entry, rIdx) => {
        if (entry && entry.element === item.element) {
          siblings.push({ index: rIdx, label: formatSubLabel(entry, siblings.length) });
        }
      });
    }
    return {
      type: "STAGE_SYNC_ITEM",
      shellVersion: win.__STAGE_SHELL_VERSION,
      stageId: item.stageId,
      compositeGroupKey: typeof win.getCompositeGroupKey === "function" ? win.getCompositeGroupKey(item.element) : "",
      index: safeIdx,
      total: items.length,
      category: item.category,
      badgeType: item.badgeType,
      title: item.title || `Slide ${safeIdx + 1}`,
      siblings,
      html: serialized,
      codeScrollRatio: 0,
      activeChunkIndex: 0,
      activeSequenceRoute: null,
      isLiveUpdate: false,
      theme: "light",
      timestamp: Date.now(),
    };
  }

  function selectGithubSlideIndex(idx, { scrollLeft = false } = {}) {
    const gs = state.githubSync;
    if (!gs.boundWin || !gs.items.length) return;
    gs.activeIndex = Math.max(0, Math.min(gs.items.length - 1, idx));
    const item = gs.items[gs.activeIndex];
    if (!item) return;

    if (gs.lastHighlightedEl && gs.lastHighlightedEl !== item.element) {
      gs.lastHighlightedEl.style.outline = "";
      gs.lastHighlightedEl.style.outlineOffset = "";
    }
    if (item.element && state.splitOpen && state.splitLeft === "github" && state.splitRight === "slide-view") {
      item.element.style.outline = "2px solid rgba(26, 115, 232, 0.45)";
      item.element.style.outlineOffset = "6px";
      gs.lastHighlightedEl = item.element;
    }

    if (scrollLeft && item.element) {
      gs.scrollLockUntil = Date.now() + 550;
      try {
        (item.scrollAnchorEl || item.element).scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (_) {}
    }

    const payload = buildGithubSlidePayload(gs.boundWin, gs.items, gs.activeIndex);
    renderSplitSlidePayload(payload, "Synced to GitHub official");
  }

  function attachGithubSlideSync() {
    if (!els.githubIframe || !els.githubIframe.contentWindow) return;
    let win;
    try {
      win = els.githubIframe.contentWindow;
      if (!win.document || !win.document.body) return;
    } catch (_) {
      return;
    }
    const gs = state.githubSync;
    if (gs.boundWin === win && gs.items.length > 0) {
      if (state.splitOpen && state.splitLeft === "github" && state.splitRight === "slide-view") {
        selectGithubSlideIndex(gs.activeIndex, { scrollLeft: false });
      }
      return;
    }
    if (typeof win.buildStageItemsRegistry !== "function") return;
    const items = win.buildStageItemsRegistry();
    if (!Array.isArray(items) || items.length === 0) return;

    gs.boundWin = win;
    gs.items = items;
    gs.activeIndex = 0;

    let rafId = 0;
    win.addEventListener("scroll", () => {
      if (!state.splitOpen || state.splitLeft !== "github" || state.splitRight !== "slide-view") return;
      if (Date.now() < gs.scrollLockUntil || rafId) return;
      rafId = win.requestAnimationFrame(() => {
        rafId = 0;
        const focalY = Math.max(120, win.innerHeight * 0.28);
        let bestIdx = gs.activeIndex;
        let bestDist = Infinity;
        const seen = new Set();
        for (let i = 0; i < gs.items.length; i++) {
          const it = gs.items[i];
          if (!it || !it.element || seen.has(it.element)) continue;
          seen.add(it.element);
          const r = it.element.getBoundingClientRect();
          if (r.height === 0 && r.width === 0) continue;
          const dist = (focalY >= r.top - 12 && focalY <= r.bottom + 12)
            ? Math.abs(r.top - focalY) * 0.1
            : 1000 + (r.bottom < focalY ? (focalY - r.bottom) : (r.top - focalY));
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        const curEl = gs.items[gs.activeIndex] ? gs.items[gs.activeIndex].element : null;
        const nextEl = gs.items[bestIdx] ? gs.items[bestIdx].element : null;
        if (nextEl && nextEl !== curEl) {
          selectGithubSlideIndex(bestIdx, { scrollLeft: false });
        }
      });
    }, { passive: true });

    let clickTimer = null;
    win.document.addEventListener("click", (ev) => {
      if (!state.splitOpen || state.splitLeft !== "github" || state.splitRight !== "slide-view") return;
      for (let i = 0; i < gs.items.length; i++) {
        const el = gs.items[i] && gs.items[i].element;
        if (el && (el === ev.target || el.contains(ev.target))) {
          if (clickTimer) window.clearTimeout(clickTimer);
          clickTimer = window.setTimeout(() => {
            selectGithubSlideIndex(i, { scrollLeft: false });
          }, 90);
          break;
        }
      }
    });

    if (state.splitOpen && state.splitLeft === "github" && state.splitRight === "slide-view") {
      selectGithubSlideIndex(0, { scrollLeft: false });
    }
  }

  function updateSplitSlidePaneSourceNotice() {
    if (!state.splitOpen || state.splitRight !== "slide-view") return;
    if (state.splitLeft === "id-friendly") {
      if (els.slideSourceNote) els.slideSourceNote.textContent = "Select an HTML catalog on the left";
      if (els.slideItemTitle) els.slideItemTitle.textContent = "Switch the left screen to My working draft (HTML) or GitHub official (HTML) to sync live slides";
      if (els.slideCounter) els.slideCounter.textContent = "Waiting for HTML view";
      if (els.slidePrevBtn) els.slidePrevBtn.disabled = true;
      if (els.slideNextBtn) els.slideNextBtn.disabled = true;
      if (els.slideSubSlides) els.slideSubSlides.classList.add("hidden");
    } else if (state.splitLeft === "github") {
      if (els.slideSourceNote) els.slideSourceNote.textContent = "Synced to GitHub official";
      window.setTimeout(attachGithubSlideSync, 120);
    } else if (state.splitLeft === "draft") {
      if (els.slideSourceNote) els.slideSourceNote.textContent = "Synced to My working draft";
      postDraftExternalHostState();
    }
  }

  function syncLayout() {
    const allViews = ["id-friendly", "github", "draft", "slide-view"];

    els.tabBtns.forEach((btn) => {
      const key = btn.dataset.catView;
      const active = !state.splitOpen && state.activeView === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    if (els.splitToggleBtn) {
      els.splitToggleBtn.classList.toggle("is-active", state.splitOpen);
      els.splitToggleBtn.setAttribute("aria-pressed", String(state.splitOpen));
    }

    if (state.splitOpen) {
      if (state.splitLeft === state.splitRight) {
        state.splitRight = "slide-view";
      }
      if (els.splitLeftSelect) els.splitLeftSelect.value = state.splitLeft;
      if (els.splitRightSelect) els.splitRightSelect.value = state.splitRight;
      if (els.splitSwapBtn) {
        els.splitSwapBtn.classList.toggle("hidden", state.splitRight === "slide-view");
      }

      els.singleStage.classList.add("hidden");
      els.splitStage.classList.remove("hidden");

      allViews.forEach((key) => {
        const node = viewNodeFor(key);
        if (!node) return;
        if (key === state.splitLeft) {
          if (node.parentElement !== els.splitLeftBody) els.splitLeftBody.appendChild(node);
          node.classList.remove("hidden");
          ensureFrameLoaded(key);
        } else if (key === state.splitRight) {
          if (node.parentElement !== els.splitRightBody) els.splitRightBody.appendChild(node);
          node.classList.remove("hidden");
          ensureFrameLoaded(key);
        } else {
          if (node.parentElement !== els.singleStage) els.singleStage.appendChild(node);
          node.classList.add("hidden");
        }
      });

      applySplitRatio();
      postDraftExternalHostState();
      updateSplitSlidePaneSourceNotice();
    } else {
      els.splitStage.classList.add("hidden");
      els.singleStage.classList.remove("hidden");

      allViews.forEach((key) => {
        const node = viewNodeFor(key);
        if (!node) return;
        if (node.parentElement !== els.singleStage) els.singleStage.appendChild(node);
        const active = key === state.activeView;
        node.classList.toggle("hidden", !active);
        if (active) ensureFrameLoaded(key);
      });

      postDraftExternalHostState();
    }

    if (els.searchWrap) {
      els.searchWrap.classList.toggle("hidden", !isViewVisible("id-friendly"));
    }

    const draftVisible = isViewVisible("draft");
    if (els.draftToolbar) {
      els.draftToolbar.classList.toggle("hidden", !draftVisible);
    }
    renderDraftStatusUi();
  }

  function renderDraftStatusUi() {
    const st = state.draftStatus;
    const draftVisible = isViewVisible("draft");
    const hasEdits = Boolean(st && st.has_local_edits);

    if (els.draftDirtyDot) {
      els.draftDirtyDot.classList.toggle("hidden", !hasEdits);
    }
    if (els.githubRefCode && st && st.base_ref) {
      els.githubRefCode.textContent = st.base_short_sha
        ? `${st.base_ref} (${st.base_short_sha})`
        : st.base_ref;
    }
    if (els.draftStatusText) {
      if (!st) {
        els.draftStatusText.textContent = "Checking draft status...";
      } else if (hasEdits) {
        els.draftStatusText.textContent = `+${st.added_lines} / -${st.removed_lines} lines versus ${st.base_ref}`;
      } else {
        els.draftStatusText.textContent = `Matches ${st.base_ref} (0 local edits)`;
      }
    }
    if (els.draftPaneMeta && st) {
      els.draftPaneMeta.textContent = hasEdits
        ? `Modified draft (+${st.added_lines} / -${st.removed_lines} lines versus ${st.base_ref})`
        : `Clean working draft starting from ${st.base_ref}${st.base_short_sha ? ` (${st.base_short_sha})` : ""}`;
    }
    if (els.draftResetBtn) {
      els.draftResetBtn.classList.toggle("hidden", !hasEdits);
    }
    if (els.draftProposeBtn) {
      els.draftProposeBtn.disabled = !hasEdits;
    }
    if (els.draftEditBtn) {
      els.draftEditBtn.classList.toggle("is-active", state.editorOpen);
      els.draftEditBtn.textContent = state.editorOpen ? "Hide HTML editor" : "Edit HTML";
    }

    if (els.branchNotice && els.branchNoticeText) {
      const showNotice = Boolean(draftVisible && st && (st.is_course_branch || st.base_drifted || st.last_pr_url));
      els.branchNotice.classList.toggle("hidden", !showNotice);
      if (showNotice) {
        const parts = [];
        if (st.is_course_branch) {
          parts.push(
            `Active local repo branch is ${st.local_branch} (course branch). Edits here stay isolated so your course branch is untouched and proposals push to a clean branch off ${st.base_ref}.`
          );
        }
        if (st.base_drifted) {
          parts.push(`${st.base_ref} received newer commits since you started this draft. Review the diff before proposing.`);
        }
        if (parts.length === 0 && st.last_pr_url) {
          parts.push(`Last proposal pushed to branch ${st.last_pushed_branch}.`);
        }
        els.branchNoticeText.textContent = parts.join(" ");
        if (els.lastPrLink) {
          els.lastPrLink.classList.toggle("hidden", !st.last_pr_url);
          if (st.last_pr_url) els.lastPrLink.href = st.last_pr_url;
        }
      }
    }
  }

  async function refreshDraftStatus() {
    try {
      const res = await fetch("/api/component-catalog/draft/status", { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      state.draftStatus = data;
      renderDraftStatusUi();
      return data;
    } catch (_) {
      return null;
    }
  }

  async function openHtmlEditor() {
    state.editorOpen = true;
    els.htmlEditorPanel.classList.remove("hidden");
    els.editorSaveMsg.textContent = "Loading HTML source...";
    els.htmlTextarea.disabled = true;
    renderDraftStatusUi();
    try {
      const res = await fetch("/api/component-catalog/draft/source", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      els.htmlTextarea.value = data.html || "";
      els.htmlTextarea.disabled = false;
      state.editorDirty = false;
      state.editorSearchPos = 0;
      els.editorSaveMsg.textContent = `${els.htmlTextarea.value.length.toLocaleString()} chars loaded`;
      els.editorFindInput.focus();
    } catch (err) {
      els.editorSaveMsg.textContent = `Could not load HTML: ${err.message}`;
    }
  }

  function closeHtmlEditor() {
    state.editorOpen = false;
    els.htmlEditorPanel.classList.add("hidden");
    renderDraftStatusUi();
  }

  async function saveHtmlEditor() {
    const html = els.htmlTextarea.value;
    if (!html.trim()) {
      notify("HTML source cannot be empty");
      return;
    }
    els.editorSaveBtn.disabled = true;
    els.editorSaveMsg.textContent = "Saving...";
    try {
      const res = await fetch("/api/component-catalog/draft/source", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.draftStatus = data;
      state.editorDirty = false;
      renderDraftStatusUi();
      ensureFrameLoaded("draft", { forceReload: true });
      if (state.splitOpen && state.splitRight === "slide-view") {
        ensureFrameLoaded("slide-view", { forceReload: true });
      }
      els.editorSaveMsg.textContent = "Saved and preview reloaded";
      notify("Working draft saved");
    } catch (err) {
      els.editorSaveMsg.textContent = `Save failed: ${err.message}`;
      notify(`Save failed: ${err.message}`);
    } finally {
      els.editorSaveBtn.disabled = false;
    }
  }

  function findNextInEditor() {
    const query = (els.editorFindInput.value || "").trim();
    if (!query) {
      els.editorFindStatus.textContent = "";
      return;
    }
    const hay = els.htmlTextarea.value;
    const lowerHay = hay.toLowerCase();
    const lowerQ = query.toLowerCase();
    let idx = lowerHay.indexOf(lowerQ, state.editorSearchPos);
    let wrapped = false;
    if (idx === -1 && state.editorSearchPos > 0) {
      idx = lowerHay.indexOf(lowerQ, 0);
      wrapped = true;
    }
    if (idx === -1) {
      els.editorFindStatus.textContent = "No match";
      return;
    }
    state.editorSearchPos = idx + query.length;
    els.htmlTextarea.focus();
    els.htmlTextarea.setSelectionRange(idx, idx + query.length);
    const lineNum = hay.slice(0, idx).split("\n").length;
    els.htmlTextarea.scrollTop = Math.max(0, (lineNum - 5) * 18.75);
    els.editorFindStatus.textContent = wrapped ? `Line ${lineNum} (wrapped)` : `Line ${lineNum}`;
  }

  async function openDiffModal() {
    els.diffModal.classList.remove("hidden");
    els.diffModalMeta.textContent = "Computing diff versus origin/main...";
    els.diffPre.textContent = "";
    try {
      const res = await fetch("/api/component-catalog/draft/diff", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (!data.has_changes) {
        els.diffModalMeta.textContent = `Matches ${data.base_ref} (${data.base_short_sha || "latest"}) with 0 differences.`;
        els.diffPre.textContent = "No changes in My working draft yet. Select Edit HTML to modify component_catalog.html.";
      } else {
        els.diffModalMeta.textContent = `+${data.added_lines} added / -${data.removed_lines} removed lines compared to ${data.base_ref} (${data.base_short_sha || "latest"})`;
        els.diffPre.textContent = data.diff + (data.truncated ? "\n\n... (Diff truncated for preview)" : "");
      }
    } catch (err) {
      els.diffModalMeta.textContent = `Could not compute diff: ${err.message}`;
    }
  }

  function closeDiffModal() {
    els.diffModal.classList.add("hidden");
  }

  function defaultBranchSlug() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `catalog-proposal-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
  }

  async function openProposeModal() {
    const st = await refreshDraftStatus();
    els.proposeFeedback.classList.add("hidden");
    els.proposeFeedback.className = "cat-propose-feedback hidden";
    els.proposeOpenPrLink.classList.add("hidden");

    if (!st || !st.has_local_edits) {
      els.proposeSummary.textContent = "Your working draft currently matches origin/main with 0 edits. Make edits in Edit HTML first, or copy a Jetski prompt to design a proposal.";
      els.proposeSubmitBtn.disabled = true;
    } else {
      els.proposeSummary.textContent = `Ready to push +${st.added_lines} / -${st.removed_lines} line changes to component_catalog.html on a new branch off ${st.base_ref}. Your active local branch (${st.local_branch || "current"}) will not be modified.`;
      els.proposeSubmitBtn.disabled = !st.can_push_remote;
      if (!st.can_push_remote) {
        els.proposeFeedback.textContent = "Pushing to GitHub requires opening http://127.0.0.1:8780/component-catalog in your normal browser (outside the Jetski sidecar sandbox).";
        els.proposeFeedback.className = "cat-propose-feedback is-error";
      }
    }

    if (!els.proposeBranch.value.trim()) els.proposeBranch.value = defaultBranchSlug();
    if (!els.proposeCommit.value.trim()) els.proposeCommit.value = "Propose component catalog updates";
    if (!els.proposePrTitle.value.trim()) els.proposePrTitle.value = "Component Catalog: proposed updates";
    els.proposeModal.classList.remove("hidden");
  }

  function closeProposeModal() {
    els.proposeModal.classList.add("hidden");
  }

  function buildJetskiProposalPrompt() {
    const st = state.draftStatus;
    if (st && st.has_local_edits) {
      return [
        "Review my working draft of the Component Catalog at /usr/local/google/home/jafitzgerald/course-review-app/reviews/component_catalog_draft.html compared against origin/main in Partner enablement github.",
        "1. Summarize my proposed changes and check them against CLS style and Stage Mode rules.",
        "2. Ask for my confirmation, then push my changes on a clean branch off origin/main without touching my active course branch.",
      ].join("\n");
    }
    return [
      "I want to propose a change to the official GitHub Component Catalog (skills/pls_course_skills/lesson-html-writer/references/component_catalog.html on origin/main).",
      "1. Ask me which component I want to add or improve.",
      "2. Save the editable draft to /usr/local/google/home/jafitzgerald/course-review-app/reviews/component_catalog_draft.html so I can compare the HTML view on the left with the live 16:9 Slide view on the right at http://127.0.0.1:8780/component-catalog before pushing a Pull Request.",
    ].join("\n");
  }

  async function copyJetskiProposalPrompt() {
    const text = buildJetskiProposalPrompt();
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    notify("Copied Jetski proposal prompt");
  }

  // ---- Message bridge from child iframes ----
  window.addEventListener("message", (ev) => {
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "INLINE_STAGE_READY" && data.previewId === "split-slide") {
      state.slideFrameReady = true;
      if (els.slidePlaceholder) els.slidePlaceholder.classList.add("hidden");
      rescaleSplitSlideIframe();
      if (state.lastSlidePayload) {
        try {
          els.slideIframe.contentWindow.postMessage(state.lastSlidePayload, "*");
        } catch (_) {}
      } else {
        updateSplitSlidePaneSourceNotice();
      }
    } else if (data.type === "CATALOG_EXTERNAL_SLIDE_SYNC" && data.payload) {
      if (state.splitOpen && state.splitLeft === "draft" && state.splitRight === "slide-view") {
        renderSplitSlidePayload(data.payload, "Synced to My working draft");
      }
    }
  });

  // ---- Event Listeners ----
  els.tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeView = btn.dataset.catView;
      state.splitOpen = false;
      syncLayout();
      if (state.activeView === "draft") refreshDraftStatus();
    });
  });

  if (els.splitToggleBtn) {
    els.splitToggleBtn.addEventListener("click", () => {
      state.splitOpen = !state.splitOpen;
      syncLayout();
      if (isViewVisible("draft")) refreshDraftStatus();
    });
  }

  if (els.splitLeftSelect) {
    els.splitLeftSelect.addEventListener("change", () => {
      const next = els.splitLeftSelect.value;
      if (next === state.splitRight) {
        state.splitRight = "slide-view";
      }
      state.splitLeft = next;
      syncLayout();
    });
  }

  if (els.splitRightSelect) {
    els.splitRightSelect.addEventListener("change", () => {
      const next = els.splitRightSelect.value;
      if (next === state.splitLeft) {
        state.splitLeft = next === "draft" ? "github" : "draft";
      }
      state.splitRight = next;
      syncLayout();
    });
  }

  if (els.splitSwapBtn) {
    els.splitSwapBtn.addEventListener("click", () => {
      if (state.splitRight === "slide-view") return;
      const prevLeft = state.splitLeft;
      state.splitLeft = state.splitRight;
      state.splitRight = prevLeft;
      syncLayout();
    });
  }

  if (els.slidePrevBtn) {
    els.slidePrevBtn.addEventListener("click", () => {
      stepSplitSlideSource({ delta: -1, scrollLeft: true });
    });
  }
  if (els.slideNextBtn) {
    els.slideNextBtn.addEventListener("click", () => {
      stepSplitSlideSource({ delta: 1, scrollLeft: true });
    });
  }

  if (els.splitDivider && els.splitStage) {
    els.splitDivider.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      document.body.classList.add("is-split-dragging");
      els.splitDivider.classList.add("is-dragging");
      const onMove = (moveEv) => {
        const rect = els.splitStage.getBoundingClientRect();
        if (rect.width <= 0) return;
        state.splitRatio = Math.min(0.75, Math.max(0.25, (moveEv.clientX - rect.left) / rect.width));
        applySplitRatio();
      };
      const onUp = () => {
        document.body.classList.remove("is-split-dragging");
        els.splitDivider.classList.remove("is-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        try { window.localStorage.setItem(SPLIT_RATIO_KEY, String(state.splitRatio)); } catch (_) {}
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
    els.splitDivider.addEventListener("dblclick", () => {
      state.splitRatio = 0.54;
      applySplitRatio();
      try { window.localStorage.setItem(SPLIT_RATIO_KEY, "0.54"); } catch (_) {}
    });
  }

  if (els.githubReloadBtn) {
    els.githubReloadBtn.addEventListener("click", () => {
      ensureFrameLoaded("github", { forceReload: true });
      notify("Reloaded GitHub official preview");
    });
  }
  if (els.draftReloadBtn) {
    els.draftReloadBtn.addEventListener("click", () => {
      ensureFrameLoaded("draft", { forceReload: true });
      refreshDraftStatus();
      notify("Reloaded working draft preview");
    });
  }
  if (els.draftIframe) {
    els.draftIframe.addEventListener("load", () => {
      postDraftExternalHostState();
    });
  }
  if (els.githubIframe) {
    els.githubIframe.addEventListener("load", () => {
      window.setTimeout(attachGithubSlideSync, 150);
    });
  }

  if (els.draftEditBtn) {
    els.draftEditBtn.addEventListener("click", () => {
      if (state.editorOpen) closeHtmlEditor();
      else openHtmlEditor();
    });
  }
  if (els.editorCancelBtn) els.editorCancelBtn.addEventListener("click", closeHtmlEditor);
  if (els.editorSaveBtn) els.editorSaveBtn.addEventListener("click", saveHtmlEditor);
  if (els.htmlTextarea) {
    els.htmlTextarea.addEventListener("input", () => {
      state.editorDirty = true;
      els.editorSaveMsg.textContent = "Unsaved changes";
    });
  }
  if (els.editorFindNextBtn) els.editorFindNextBtn.addEventListener("click", findNextInEditor);
  if (els.editorFindInput) {
    els.editorFindInput.addEventListener("input", () => { state.editorSearchPos = 0; });
    els.editorFindInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        findNextInEditor();
      }
    });
  }

  if (els.draftDiffBtn) els.draftDiffBtn.addEventListener("click", openDiffModal);
  if (els.diffCloseBtn) els.diffCloseBtn.addEventListener("click", closeDiffModal);
  if (els.diffDoneBtn) els.diffDoneBtn.addEventListener("click", closeDiffModal);
  if (els.diffModal) {
    els.diffModal.addEventListener("click", (ev) => {
      if (ev.target === els.diffModal) closeDiffModal();
    });
  }
  if (els.diffCopyPromptBtn) els.diffCopyPromptBtn.addEventListener("click", copyJetskiProposalPrompt);
  if (els.diffProposeBtn) {
    els.diffProposeBtn.addEventListener("click", () => {
      closeDiffModal();
      openProposeModal();
    });
  }

  if (els.draftProposeBtn) els.draftProposeBtn.addEventListener("click", openProposeModal);
  if (els.proposeCloseBtn) els.proposeCloseBtn.addEventListener("click", closeProposeModal);
  if (els.proposeCancelBtn) els.proposeCancelBtn.addEventListener("click", closeProposeModal);
  if (els.proposeModal) {
    els.proposeModal.addEventListener("click", (ev) => {
      if (ev.target === els.proposeModal) closeProposeModal();
    });
  }
  if (els.proposeCopyBtn) els.proposeCopyBtn.addEventListener("click", copyJetskiProposalPrompt);
  if (els.draftCopyPromptBtn) els.draftCopyPromptBtn.addEventListener("click", copyJetskiProposalPrompt);

  if (els.proposeForm) {
    els.proposeForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      els.proposeSubmitBtn.disabled = true;
      els.proposeSubmitBtn.textContent = "Pushing branch...";
      els.proposeFeedback.textContent = "Creating isolated worktree off origin/main and pushing proposal branch...";
      els.proposeFeedback.className = "cat-propose-feedback";
      els.proposeOpenPrLink.classList.add("hidden");
      try {
        const res = await fetch("/api/component-catalog/draft/propose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branch_name: els.proposeBranch.value.trim(),
            commit_message: els.proposeCommit.value.trim(),
            pr_title: els.proposePrTitle.value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (data.status) {
          state.draftStatus = data.status;
          renderDraftStatusUi();
        }
        els.proposeFeedback.textContent = `Pushed commit ${data.commit_sha || ""} to branch ${data.branch}. Your active local course branch was not changed.`;
        els.proposeFeedback.className = "cat-propose-feedback is-ok";
        if (data.pr_url) {
          els.proposeOpenPrLink.href = data.pr_url;
          els.proposeOpenPrLink.classList.remove("hidden");
        }
        notify(`Pushed branch ${data.branch}`);
      } catch (err) {
        els.proposeFeedback.textContent = err.message;
        els.proposeFeedback.className = "cat-propose-feedback is-error";
      } finally {
        els.proposeSubmitBtn.disabled = false;
        els.proposeSubmitBtn.textContent = "Push proposal branch";
      }
    });
  }

  if (els.draftResetBtn) {
    els.draftResetBtn.addEventListener("click", async () => {
      if (els.draftResetBtn.dataset.armed !== "1") {
        els.draftResetBtn.dataset.armed = "1";
        els.draftResetBtn.textContent = "Confirm reset";
        state.resetConfirmTimer = window.setTimeout(() => {
          els.draftResetBtn.dataset.armed = "0";
          els.draftResetBtn.textContent = "Reset";
        }, 4000);
        return;
      }
      els.draftResetBtn.dataset.armed = "0";
      els.draftResetBtn.textContent = "Reset";
      window.clearTimeout(state.resetConfirmTimer);
      try {
        const res = await fetch("/api/component-catalog/draft/reset", { method: "POST" });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        state.draftStatus = data;
        closeHtmlEditor();
        renderDraftStatusUi();
        ensureFrameLoaded("draft", { forceReload: true });
        notify("Reset working draft to origin/main");
      } catch (err) {
        notify(`Reset failed: ${err.message}`);
      }
    });
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (els.diffModal && !els.diffModal.classList.contains("hidden")) closeDiffModal();
      if (els.proposeModal && !els.proposeModal.classList.contains("hidden")) closeProposeModal();
    }
  });

  // Initial sync (ID-friendly opens by default)
  syncLayout();
  refreshDraftStatus();
})();
