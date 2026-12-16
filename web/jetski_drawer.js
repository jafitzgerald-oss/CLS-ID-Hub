(() => {
  "use strict";

  const CURRENT_PROJECT_STORAGE_KEY = "crh-current-jetski-project";
  const BUILTIN_SKILLS = new Set(["gdrive", "gdocs", "gsheets", "gslides", "gmail", "gchat", "gcalendar"]);

  const state = {
    open: false,
    ctx: null,
    currentProjectKey: "__unknown__",
    sending: false,
  };

  try {
    const saved = window.localStorage.getItem(CURRENT_PROJECT_STORAGE_KEY);
    if (saved) state.currentProjectKey = saved;
  } catch (_) {
    // Ignore storage errors
  }

  function isInJetskiSidecar() {
    return Boolean(window.sidecar && window.sidecar.agent && window.sidecar.ui);
  }

  function detectHubPageContext() {
    const path = window.location.pathname || "/";
    const hash = window.location.hash || "";
    if (path.startsWith("/component-catalog")) {
      return {
        pageKey: "catalog",
        label: "Component Catalog",
        defaultTarget: "partner-repo",
        quickPrompts: [
          "Review my working draft changes in component_catalog_draft.html versus origin/main",
          "Sync the latest origin/main component library updates into CLS ID Hub",
          "Help me propose a new interactive component for the Agni Component Catalog",
        ],
      };
    }
    if (path.startsWith("/jetski-guide")) {
      return {
        pageKey: "guide",
        label: "Jetski Guide for Instructional Designers",
        defaultTarget: "hub-app",
        quickPrompts: [
          "Add a new category to the Help me decide tool in Jetski Guide",
          "Audit JETSKI_ID_GUIDE.md against CLS writing standards",
          "Help me outline a new course in Google Skills Studio",
        ],
      };
    }
    const bpMatch = hash.match(/^#\/blueprint\/([^/]+)\/?$/);
    if (bpMatch) {
      const code = decodeURIComponent(bpMatch[1]);
      return {
        pageKey: "blueprint",
        label: `Blueprint gap review (${code})`,
        courseCode: code,
        filename: "",
        defaultTarget: "partner-repo",
        quickPrompts: [
          `Review the open Blueprint gaps for ${code} and recommend edits`,
          `Update ${code} lessons to close approved Blueprint gaps`,
          `Audit ${code} against the Course Blueprint and CLS Master Style Guide`,
        ],
      };
    }
    const routeCourseMatch = hash.match(/^#\/course\/([^/]+)(?:\/(.+))?$/);
    const queryCourseMatch = hash.match(/course=([^&]+)/);
    const queryPageMatch = hash.match(/page=([^&]+)/);
    if (routeCourseMatch || queryCourseMatch) {
      const code = decodeURIComponent(routeCourseMatch ? routeCourseMatch[1] : queryCourseMatch[1]);
      const page = routeCourseMatch
        ? (routeCourseMatch[2] ? decodeURIComponent(routeCourseMatch[2]) : "")
        : (queryPageMatch ? decodeURIComponent(queryPageMatch[1]) : "");
      return {
        pageKey: "viewer",
        label: page ? `Course ${code} (${page})` : `Course ${code}`,
        courseCode: code,
        filename: page,
        defaultTarget: "partner-repo",
        quickPrompts: [
          `Audit ${page || code} against the CLS Master Style Guide`,
          `Review Google Doc edits and sync ${page || code} cleanly`,
          `Run a cold-read pedagogical review on ${page || code}`,
        ],
      };
    }
    return {
      pageKey: "home",
      label: "CLS ID Hub home",
      defaultTarget: "hub-app",
      quickPrompts: [
        "Populate Launch Announcement in the official P-MRKGGD-A Shared Drive folder",
        "Check my open tasks in CLS ID Hub and recommend what to tackle next",
        "Clean up the CLS ID Hub UI",
        "Inspect the latest GitHub component library updates on origin/main",
      ],
    };
  }

  function findProjectByHint(projects, hintKey) {
    const list = Array.isArray(projects) ? projects : [];
    const byFolder = (needle) =>
      list.find((p) =>
        Array.isArray(p.folders) &&
        p.folders.some((f) => String(f || "").toLowerCase().includes(needle.toLowerCase()))
      );
    const byName = (needle) =>
      list.find((p) => String(p.name || "").toLowerCase().includes(needle.toLowerCase()));
    if (hintKey === "partner-repo") {
      return byFolder("partner enablement github") || byFolder("courses/partner-enablement") || byName("partner enablement");
    }
    if (hintKey === "hub-app") {
      return byFolder("/course-review-app") || byName("cls id hub") || byName("course-review-app");
    }
    if (hintKey === "gss") {
      return byFolder("courses/skills-studio") || byName("skills studio") || byName("gss");
    }
    if (hintKey === "drive-courses") {
      return byFolder("courses/generic") || byName("drive courses");
    }
    return null;
  }

  function analyzePromptIntent(rawText, pageCtx, ctx) {
    const text = String(rawText || "").trim();
    const low = text.toLowerCase();
    const projects = (ctx && Array.isArray(ctx.projects)) ? ctx.projects : [];

    // Helper builders
    const makeResult = ({ key, label, projectObj, reason, skills }) => ({
      key,
      label,
      projectId: projectObj ? projectObj.id : "",
      openBaseUrl: projectObj ? projectObj.open_url : ((ctx && ctx.box_url) || "https://jetski.corp.google.com/box/jadev"),
      reason,
      skills,
    });

    const partnerProj = findProjectByHint(projects, "partner-repo");
    const hubProj = findProjectByHint(projects, "hub-app");
    const gssProj = findProjectByHint(projects, "gss");
    const driveProj = findProjectByHint(projects, "drive-courses");

    if (!text) {
      if (pageCtx.pageKey === "catalog" || pageCtx.pageKey === "viewer" || pageCtx.pageKey === "blueprint") {
        return makeResult({
          key: partnerProj ? partnerProj.id : "partner-repo",
          label: partnerProj ? partnerProj.name : "Partner Enablement Courses",
          projectObj: partnerProj,
          reason: `You are viewing ${pageCtx.label}. Type what you want to do and this panel will confirm whether to stay in this project or switch.`,
          skills: ["lesson-editor", "cls-master-style-guide", "gdocs"],
        });
      }
      return makeResult({
        key: hubProj ? hubProj.id : "hub-app",
        label: hubProj ? hubProj.name : "CLS ID Hub",
        projectObj: hubProj,
        reason: "Describe your task to get a recommended Jetski project, switch warning, and matching skills.",
        skills: ["gdrive", "gdocs", "cls-master-style-guide"],
      });
    }

    // 1. Google3 / CitC
    if (/\b(google3|citc|piper|critique|blaze|marketplace|cl\/\d+)\b/.test(low)) {
      return makeResult({
        key: "citc-workspace",
        label: "CitC Workspace (google3)",
        projectObj: null,
        reason: "This task references google3 or Piper. Open or create a CitC Workspace in Jetski rather than a local Git folder project.",
        skills: ["google3", "critique", "vcs"],
      });
    }

    // 2. CLS ID Hub app changes and GSS bookmarklet / Chrome extension tooling
    if (/\b(id hub|cls id hub|course-review-app|course review hub|hub ui|sidebar|top bar|topbar|work tracker|work_tracker|server\.py|jetski guide|jetski_guide|help me decide|catalog\.js|catalog_views|notification bell|bookmarklet|chrome extension|gss-helper|manifest\.json)\b/.test(low)) {
      return makeResult({
        key: hubProj ? hubProj.id : "hub-app",
        label: hubProj ? hubProj.name : "CLS ID Hub",
        projectObj: hubProj,
        reason: "This task edits CLS ID Hub code, tracker views, Jetski Guide, or the GSS helper extension and bookmarklet inside course-review-app.",
        skills: ["ui-plugin-development"],
      });
    }

    // 3. Google Skills Studio (GSS) course authoring
    if (/\b(gss|google skills studio|skills studio|skills-studio)\b/.test(low)) {
      return makeResult({
        key: gssProj ? gssProj.id : "gss",
        label: gssProj ? gssProj.name : "Google Skills Studio",
        projectObj: gssProj,
        reason: gssProj
          ? "This task authors or reviews Google Skills Studio course content inside Courses/skills-studio (separate from GitHub)."
          : "This task is for Google Skills Studio (Courses/skills-studio). Create the Google Skills Studio Project in Jetski to open it directly.",
        skills: ["gdrive", "gdocs", "cls-master-style-guide", "cls-lesson-authoring-gate", "cls-id-pedagogical-review"],
      });
    }

    // 4. Partner Enablement HTML5 lessons / GitHub / Component Catalog / Cloud Run / Bundle
    if (/\b(html|html5|github|pls|partner enablement|component catalog|component library|component_catalog|stage mode|slide view|bundle|cloud run|preview|git push|pull request|commit|p-mragsd|p-mrkggd|p-gooapd|p-aidgpd|discovery questions|lesson-editor|lesson-html|blueprint)\b/.test(low)) {
      return makeResult({
        key: partnerProj ? partnerProj.id : "partner-repo",
        label: partnerProj ? partnerProj.name : "Partner Enablement Courses",
        projectObj: partnerProj,
        reason: "This task works on Partner Enablement HTML5 lessons, synced Markdown and Google Docs, the Component Catalog, or GitHub commits.",
        skills: ["gdrive", "gdocs", "lesson-editor", "cls-master-style-guide", "cls-lesson-authoring-gate"],
      });
    }

    // 5. Google Vids / video production (Drive Courses)
    if (/\b(google vids|vids|mp4|animation|voiceover|storyboard|video edit|video production)\b/.test(low)) {
      return makeResult({
        key: driveProj ? driveProj.id : "drive-courses",
        label: driveProj ? driveProj.name : "Drive Courses",
        projectObj: driveProj,
        reason: driveProj
          ? "Google Vids and slide timing prep belong in Drive Courses (Courses/generic) with Google Drive and Slides tools."
          : "Google Vids and slide timing prep belong in Drive Courses (Courses/generic). Create the Drive Courses Project in Jetski to open it directly.",
        skills: ["gdrive", "gslides", "gdocs", "google-vids-animation-fix", "cls-master-style-guide"],
      });
    }

    // 6. Google Slides / Drive courses / Docs / Course Map / Quiz / Launch Announcement
    if (/\b(google slides|slide deck|slides|deck|speaker notes|slide production|drive\.google\.com|docs\.google\.com|sheets\.google\.com|shared drive|google drive|google doc|course map|course quiz|launch announcement|course design doc|design doc|script|narration|outline|copyedit|cls style|pedagogical)\b/.test(low)) {
      return makeResult({
        key: driveProj ? driveProj.id : "drive-courses",
        label: driveProj ? driveProj.name : "Drive Courses",
        projectObj: driveProj,
        reason: driveProj
          ? "This course authoring task uses Google Docs, Sheets, or Slides and fits cleanly in Drive Courses (Courses/generic)."
          : "This course authoring task fits Drive Courses (Courses/generic). Create the Drive Courses Project in Jetski, or use No Project for a one-off Drive edit.",
        skills: ["gdrive", "gdocs", "gslides", "gsheets", "cls-master-style-guide", "cls-lesson-authoring-gate"],
      });
    }

    // 7. Generic chat, email, calendar, Chat
    if (/\b(email|gmail|calendar|gcalendar|google chat|gchat|quick question|brainstorm)\b/.test(low)) {
      return makeResult({
        key: "no-project",
        label: "No Project (Generic chat)",
        projectObj: null,
        reason: "Use No Project for general chat, Gmail, Calendar, or quick questions so no course or app repo loads into context.",
        skills: ["gmail", "gcalendar", "gchat"],
      });
    }

    // Fallback: use current page context
    if (pageCtx.pageKey === "catalog" || pageCtx.pageKey === "viewer" || pageCtx.pageKey === "blueprint") {
      return makeResult({
        key: partnerProj ? partnerProj.id : "partner-repo",
        label: partnerProj ? partnerProj.name : "Partner Enablement Courses",
        projectObj: partnerProj,
        reason: `Based on your current page (${pageCtx.label}), ${partnerProj ? partnerProj.name : "Partner Enablement Courses"} is the closest match. Mention GSS, Drive, Vids, or Hub UI for another project.`,
        skills: ["lesson-editor", "cls-master-style-guide", "gdocs"],
      });
    }

    return makeResult({
      key: "no-project",
      label: "No Project (Generic chat)",
      projectObj: null,
      reason: "Start in No Project for general chat, or mention Partner Enablement, GSS, Drive/Slides/Vids, or CLS ID Hub to target a specific Project.",
      skills: ["gdrive", "gdocs", "cls-master-style-guide"],
    });
  }

  function buildDrawerDom() {
    if (document.getElementById("jd-drawer")) return;

    const backdrop = document.createElement("div");
    backdrop.id = "jd-backdrop";
    backdrop.className = "jd-backdrop";

    const drawer = document.createElement("aside");
    drawer.id = "jd-drawer";
    drawer.className = "jd-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "false");
    drawer.setAttribute("aria-label", "Ask Jetski");

    drawer.innerHTML = `
      <div class="jd-header">
        <div class="jd-header-left">
          <svg class="jd-trigger-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M12 2c.7 4.4 2.6 6.3 7 7-4.4.7-6.3 2.6-7 7-.7-4.4-2.6-6.3-7-7 4.4-.7 6.3-2.6 7-7Z"/>
            <path fill="#34A853" d="M18.5 14.5c.35 2.1 1.3 3.05 3.5 3.4-2.2.35-3.15 1.3-3.5 3.4-.35-2.1-1.3-3.05-3.5-3.4 2.2-.35 3.15-1.3 3.5-3.4Z"/>
            <path fill="#FBBC04" d="M5.5 15.5c.25 1.5.9 2.15 2.5 2.4-1.6.25-2.25.9-2.5 2.4-.25-1.5-.9-2.15-2.5-2.4 1.6-.25 2.25-.9 2.5-2.4Z"/>
          </svg>
          <h2 class="jd-header-title">Ask Jetski</h2>
        </div>
        <div class="jd-header-actions">
          <a id="jd-open-tab-link" class="jd-link-btn" href="https://jetski.corp.google.com/box/jadev" target="_blank" rel="noopener">Open Jetski tab</a>
          <button id="jd-close-btn" class="jd-close-btn" type="button" aria-label="Close Ask Jetski sidebar">&times;</button>
        </div>
      </div>

      <div class="jd-body">
        <div class="jd-context-bar">
          <div id="jd-context-page" class="jd-context-page"></div>
          <div class="jd-current-proj-row">
            <label class="jd-current-proj-label" for="jd-current-proj-select">Your active Jetski project:</label>
            <select id="jd-current-proj-select" class="jd-select">
              <option value="__unknown__">Not set</option>
              <option value="no-project">No Project</option>
            </select>
          </div>
        </div>

        <div class="jd-composer-wrap">
          <label class="jd-label" for="jd-prompt-input">What do you want to work on?</label>
          <textarea
            id="jd-prompt-input"
            class="jd-textarea"
            placeholder="Describe what you want to do (for example: edit Lesson 2 HTML, update Course Map, or fix Hub UI)"
          ></textarea>
          <label class="jd-include-ctx">
            <input id="jd-include-ctx-cb" type="checkbox" checked />
            <span>Attach current CLS ID Hub page context</span>
          </label>
          <div id="jd-quick-prompts" class="jd-quick-prompts"></div>
        </div>

        <div id="jd-advice-card" class="jd-advice-card" aria-live="polite">
          <div class="jd-advice-head">
            <span id="jd-advice-title" class="jd-advice-title">Recommended project</span>
            <span id="jd-advice-target" class="jd-advice-target"></span>
          </div>
          <p id="jd-advice-reason" class="jd-advice-reason"></p>
          <div id="jd-skills-row" class="jd-skills-row"></div>
        </div>

        <div class="jd-action-row">
          <button id="jd-launch-btn" class="jd-btn jd-btn-primary" type="button">Open in Jetski</button>
          <button id="jd-copy-btn" class="jd-btn" type="button">Copy prompt</button>
        </div>
        <div id="jd-feedback" class="jd-feedback"></div>

        <section id="jd-convs-section" class="jd-section" style="display:none;">
          <h3 class="jd-section-title">Resume linked Jetski conversations</h3>
          <div id="jd-convs-list" class="jd-jump-list"></div>
        </section>

        <section id="jd-projects-section" class="jd-section">
          <h3 class="jd-section-title">Switch directly to a Jetski project</h3>
          <div id="jd-projects-list" class="jd-jump-list"></div>
        </section>

        <p id="jd-footnote" class="jd-footnote"></p>
      </div>
    `;

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
  }

  function getEls() {
    return {
      triggers: Array.from(document.querySelectorAll("[data-jetski-drawer-trigger]")),
      backdrop: document.getElementById("jd-backdrop"),
      drawer: document.getElementById("jd-drawer"),
      closeBtn: document.getElementById("jd-close-btn"),
      openTabLink: document.getElementById("jd-open-tab-link"),
      contextPage: document.getElementById("jd-context-page"),
      currentProjSelect: document.getElementById("jd-current-proj-select"),
      promptInput: document.getElementById("jd-prompt-input"),
      includeCtxCb: document.getElementById("jd-include-ctx-cb"),
      quickPrompts: document.getElementById("jd-quick-prompts"),
      adviceCard: document.getElementById("jd-advice-card"),
      adviceTitle: document.getElementById("jd-advice-title"),
      adviceTarget: document.getElementById("jd-advice-target"),
      adviceReason: document.getElementById("jd-advice-reason"),
      skillsRow: document.getElementById("jd-skills-row"),
      launchBtn: document.getElementById("jd-launch-btn"),
      copyBtn: document.getElementById("jd-copy-btn"),
      feedback: document.getElementById("jd-feedback"),
      convsSection: document.getElementById("jd-convs-section"),
      convsList: document.getElementById("jd-convs-list"),
      projectsList: document.getElementById("jd-projects-list"),
      footnote: document.getElementById("jd-footnote"),
    };
  }

  function buildFinalPrompt(rawText, pageCtx, advice) {
    const clean = String(rawText || "").trim();
    if (!clean) return "";
    const ui = getEls();
    const includeCtx = Boolean(ui.includeCtxCb && ui.includeCtxCb.checked);
    if (!includeCtx || advice.key === "no-project" || advice.key === "citc-workspace") {
      return clean;
    }
    const ctxLine = `Context: Currently viewing ${pageCtx.label} in CLS ID Hub (${window.location.href}).`;
    return `${clean}\n\n${ctxLine}`;
  }

  function renderAdvice() {
    const ui = getEls();
    const pageCtx = detectHubPageContext();
    const rawText = ui.promptInput ? ui.promptInput.value : "";
    const advice = analyzePromptIntent(rawText, pageCtx, state.ctx);

    const activeProj = state.currentProjectKey;
    const needsSwitch = Boolean(
      rawText.trim() &&
      activeProj &&
      activeProj !== "__unknown__" &&
      activeProj !== advice.key
    );

    if (ui.adviceCard) {
      ui.adviceCard.classList.toggle("is-switch", needsSwitch);
    }
    if (ui.adviceTitle) {
      ui.adviceTitle.textContent = needsSwitch
        ? "Switch project recommended"
        : "Recommended project";
    }
    if (ui.adviceTarget) {
      ui.adviceTarget.textContent = advice.label;
    }
    if (ui.adviceReason) {
      let msg = advice.reason;
      if (needsSwitch) {
        const activeLabel = getProjectLabelByKey(activeProj);
        msg = `Switch from ${activeLabel} to ${advice.label}. ${advice.reason}`;
      }
      ui.adviceReason.textContent = msg;
    }
    if (ui.skillsRow) {
      ui.skillsRow.innerHTML = "";
      (advice.skills || []).forEach((sk) => {
        const pill = document.createElement("span");
        pill.className = "jd-skill-pill" + (BUILTIN_SKILLS.has(sk) ? "" : " jd-skill-pill--cls");
        pill.textContent = sk;
        ui.skillsRow.appendChild(pill);
      });
    }
    if (ui.launchBtn) {
      if (isInJetskiSidecar()) {
        ui.launchBtn.textContent = "Send in side-by-side chat";
      } else {
        ui.launchBtn.textContent = advice.projectId
          ? `Open in Jetski (${advice.label})`
          : (advice.key === "no-project" ? "Open in Jetski (No Project)" : "Open in Jetski");
      }
    }
    return { pageCtx, advice };
  }

  function getProjectLabelByKey(key) {
    if (key === "no-project") return "No Project";
    if (key === "citc-workspace") return "CitC Workspace";
    const list = (state.ctx && state.ctx.projects) || [];
    const found = list.find((p) => p.id === key);
    return found ? found.name : key;
  }

  function renderContextAndLists() {
    const ui = getEls();
    const pageCtx = detectHubPageContext();
    const boxUrl = (state.ctx && state.ctx.box_url) || "https://jetski.corp.google.com/box/jadev";

    if (ui.openTabLink) ui.openTabLink.href = boxUrl;
    if (ui.contextPage) {
      ui.contextPage.innerHTML = `Viewing: <strong>${escapeHtml(pageCtx.label)}</strong>`;
    }

    // Populate Quick Prompts for the current page
    if (ui.quickPrompts) {
      ui.quickPrompts.innerHTML = "";
      pageCtx.quickPrompts.forEach((txt) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "jd-quick-chip";
        btn.textContent = txt;
        btn.addEventListener("click", () => {
          ui.promptInput.value = txt;
          renderAdvice();
          ui.promptInput.focus();
        });
        ui.quickPrompts.appendChild(btn);
      });
    }

    // Populate Active Jetski Project dropdown + Quick switch list
    const projects = (state.ctx && Array.isArray(state.ctx.projects)) ? state.ctx.projects : [];
    if (ui.currentProjSelect) {
      const prevVal = state.currentProjectKey;
      ui.currentProjSelect.innerHTML = "";
      const opts = [
        { value: "__unknown__", label: "Not set" },
        { value: "no-project", label: "No Project (Generic chat)" },
        ...projects.map((p) => ({ value: p.id, label: p.name })),
      ];
      opts.forEach((o) => {
        const opt = document.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        ui.currentProjSelect.appendChild(opt);
      });
      ui.currentProjSelect.value = opts.some((o) => o.value === prevVal) ? prevVal : "__unknown__";
    }

    if (ui.projectsList) {
      ui.projectsList.innerHTML = "";
      const noProjLink = document.createElement("a");
      noProjLink.className = "jd-jump-link";
      noProjLink.href = boxUrl;
      noProjLink.target = "_blank";
      noProjLink.rel = "noopener";
      noProjLink.innerHTML = `<span>No Project (Generic chat)</span><span class="jd-jump-sub">Open</span>`;
      ui.projectsList.appendChild(noProjLink);

      projects.forEach((p) => {
        const a = document.createElement("a");
        a.className = "jd-jump-link";
        a.href = p.open_url;
        a.target = "_blank";
        a.rel = "noopener";
        const folderHint = (p.folders && p.folders.length > 1)
          ? `${p.folders.length} folders`
          : ((p.folders && p.folders[0]) ? p.folders[0].split("/").pop() : "Local project");
        a.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="jd-jump-sub">${escapeHtml(folderHint)}</span>`;
        ui.projectsList.appendChild(a);
      });
    }

    // Populate linked conversations from work_tracker
    const convs = (state.ctx && Array.isArray(state.ctx.linked_conversations)) ? state.ctx.linked_conversations : [];
    if (ui.convsSection && ui.convsList) {
      ui.convsSection.style.display = convs.length > 0 ? "flex" : "none";
      ui.convsList.innerHTML = "";
      convs.slice(0, 4).forEach((c) => {
        const a = document.createElement("a");
        a.className = "jd-jump-link";
        a.href = c.open_url;
        a.target = "_blank";
        a.rel = "noopener";
        a.innerHTML = `<span>${escapeHtml(c.label)}</span><span class="jd-jump-sub">Resume chat</span>`;
        if (isInJetskiSidecar()) {
          a.addEventListener("click", (ev) => {
            ev.preventDefault();
            try {
              window.sidecar.ui.toggleConversation(c.conversation_id, { split: "right", replace: true });
              setDrawerOpen(false);
            } catch (_) {
              window.open(c.open_url, "_blank", "noopener");
            }
          });
        }
        ui.convsList.appendChild(a);
      });
    }

    if (ui.footnote) {
      ui.footnote.textContent = isInJetskiSidecar()
        ? "Running inside Jetski Web: sending opens the live Jetski chat box side by side in this tab."
        : "Jetski Web blocks cross-origin iframes for corp security. Open in Jetski launches the matching project on jetski.corp.google.com with your prompt pre-filled (or open Plugins -> CLS ID Hub inside Jetski Web for an in-tab split chat).";
    }

    renderAdvice();
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function copyText(text) {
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
  }

  async function handleLaunch() {
    const ui = getEls();
    const { pageCtx, advice } = renderAdvice();
    const raw = (ui.promptInput && ui.promptInput.value || "").trim();
    const prompt = buildFinalPrompt(raw, pageCtx, advice);
    const boxUrl = (state.ctx && state.ctx.box_url) || "https://jetski.corp.google.com/box/jadev";

    if (isInJetskiSidecar()) {
      if (!prompt) {
        if (window.sidecar.conversationId) {
          window.sidecar.ui.toggleConversation(window.sidecar.conversationId, { split: "right", replace: true });
          setDrawerOpen(false);
          return;
        }
        ui.feedback.textContent = "Enter a message first to start a side-by-side Jetski chat.";
        ui.promptInput.focus();
        return;
      }
      try {
        ui.launchBtn.disabled = true;
        ui.feedback.textContent = "Starting live side-by-side Jetski chat...";
        const title = raw.slice(0, 64);
        const res = await window.sidecar.agent.startConversation(prompt, title);
        const convId = (res && (res.conversationId || res.conversation_id)) || window.sidecar.conversationId;
        if (convId) {
          window.sidecar.ui.toggleConversation(convId, { split: "right", replace: true });
        }
        ui.feedback.textContent = "Opened live chat beside CLS ID Hub.";
        setDrawerOpen(false);
      } catch (err) {
        ui.feedback.textContent = `Could not start sidecar chat (${err.message}). Copied prompt to clipboard instead.`;
        await copyText(prompt);
      } finally {
        ui.launchBtn.disabled = false;
      }
      return;
    }

    // Standalone Chrome: deep-link directly to the recommended project with pre-filled prompt
    const targetUrl = new URL(boxUrl + "/");
    if (advice.projectId) {
      targetUrl.searchParams.set("project", advice.projectId);
    }
    if (prompt) {
      targetUrl.searchParams.set("q", prompt);
      await copyText(prompt);
    }
    if (advice.key && advice.key !== "citc-workspace") {
      state.currentProjectKey = advice.key;
      try { window.localStorage.setItem(CURRENT_PROJECT_STORAGE_KEY, advice.key); } catch (_) {}
      if (ui.currentProjSelect) ui.currentProjSelect.value = advice.key;
    }
    window.open(targetUrl.toString(), "_blank", "noopener");
    ui.feedback.textContent = prompt
      ? `Opened ${advice.label} in Jetski and copied your prompt to the clipboard.`
      : `Opened ${advice.label} in Jetski.`;
  }

  async function loadJetskiContext() {
    try {
      const res = await fetch("/api/jetski/context", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        state.ctx = data;
        renderContextAndLists();
      }
    } catch (_) {
      renderContextAndLists();
    }
  }

  function setDrawerOpen(nextOpen) {
    buildDrawerDom();
    bindDrawerEventsOnce();
    const ui = getEls();
    state.open = Boolean(nextOpen);
    if (ui.backdrop) ui.backdrop.classList.toggle("is-open", state.open);
    if (ui.drawer) ui.drawer.classList.toggle("is-open", state.open);
    ui.triggers.forEach((btn) => {
      btn.classList.toggle("is-open", state.open);
      btn.setAttribute("aria-expanded", String(state.open));
    });
    if (state.open) {
      renderContextAndLists();
      loadJetskiContext();
      if (ui.promptInput) ui.promptInput.focus();
    }
  }

  let drawerEventsBound = false;
  function bindDrawerEventsOnce() {
    if (drawerEventsBound) return;
    drawerEventsBound = true;
    const ui = getEls();
    if (ui.backdrop) ui.backdrop.addEventListener("click", () => setDrawerOpen(false));
    if (ui.closeBtn) ui.closeBtn.addEventListener("click", () => setDrawerOpen(false));
    if (ui.promptInput) {
      ui.promptInput.addEventListener("input", () => {
        ui.feedback.textContent = "";
        renderAdvice();
      });
      ui.promptInput.addEventListener("keydown", (ev) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter") {
          ev.preventDefault();
          handleLaunch();
        }
      });
    }
    if (ui.currentProjSelect) {
      ui.currentProjSelect.addEventListener("change", () => {
        state.currentProjectKey = ui.currentProjSelect.value;
        try { window.localStorage.setItem(CURRENT_PROJECT_STORAGE_KEY, state.currentProjectKey); } catch (_) {}
        renderAdvice();
      });
    }
    if (ui.launchBtn) {
      ui.launchBtn.addEventListener("click", handleLaunch);
    }
    if (ui.copyBtn) {
      ui.copyBtn.addEventListener("click", async () => {
        const { pageCtx, advice } = renderAdvice();
        const raw = (ui.promptInput && ui.promptInput.value || "").trim();
        const prompt = buildFinalPrompt(raw, pageCtx, advice);
        if (!prompt) {
          ui.feedback.textContent = "Type a task first before copying.";
          ui.promptInput.focus();
          return;
        }
        await copyText(prompt);
        ui.feedback.textContent = "Copied prompt to clipboard.";
      });
    }
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && state.open) setDrawerOpen(false);
    });
    window.addEventListener("hashchange", () => {
      if (state.open) renderContextAndLists();
    });
  }

  function initTriggers() {
    document.querySelectorAll("[data-jetski-drawer-trigger]").forEach((btn) => {
      if (btn.dataset.jdBound === "1") return;
      btn.dataset.jdBound = "1";
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        setDrawerOpen(!state.open);
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTriggers);
  } else {
    initTriggers();
  }
})();
