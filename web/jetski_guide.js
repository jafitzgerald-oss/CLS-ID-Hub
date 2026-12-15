(() => {
  "use strict";

  const STORAGE_KEY = "crh-jetski-guide-categories-v1";
  const THEME_KEY = "crh-theme";

  const SKILL_GLOSSARY = {
    gdrive: "Searches, lists, reads, and organizes files and folders in Google Drive.",
    gdocs: "Reads, writes, edits, and comments on Google Docs (including multi-tab course docs).",
    gsheets: "Reads, updates, and formats Course Maps and tracking spreadsheets in Google Sheets.",
    gslides: "Creates, edits, and audits slide decks and speaker notes in Google Slides.",
    gmail: "Reads, drafts, and organizes course review emails in Gmail.",
    gchat: "Reads and drafts team updates in Google Chat spaces.",
    gcalendar: "Checks schedules and manages review meetings in Google Calendar.",
    "cls-master-style-guide": "Audits prose, titles, transcripts, and slides against all 9 CLS writing standards.",
    "cls-lesson-authoring-gate": "Checks lesson order, worked examples, knowledge checks, and quiz distractors before publishing.",
    "cls-id-pedagogical-review": "Runs a cold-read senior instructional design review across all 7 learning principles.",
    "google-vids-animation-fix": "Prepares Google Slides for Google Vids, builds timing cues, and audits exported MP4 videos.",
    "google-illustrator": "Creates flat Google Cloud vector illustrations on white backgrounds with zero embedded text.",
    "adk-illustrator": "Creates Google Cloud illustrations for ADK, multi-agent, and agent security topics.",
    "ink-illustrator": "Creates Cloudstyle black-ink editorial illustrations for lesson covers and section headers.",
    "course-builder": "Guides an entire on-demand or instructor-led HTML5 course from outline to bundle.",
    "course-outliner": "Turns raw notes and links into a structured course outline and course manifest.",
    "lesson-researcher": "Expands an outline into source-verified lesson notes with exact citations.",
    "lesson-html-writer": "Builds standalone interactive HTML5 lesson pages from approved research notes.",
    "lesson-editor": "Edits existing HTML5 course pages in place without replacing custom styling.",
    "course-bundler": "Packages an SME-approved HTML5 course for Google Cloud Storage upload and Course Map updates.",
    "preview-html-on-cloudtop": "Starts a local preview server so you can review HTML5 lessons in your browser.",
    "preview-cloud-run-deployer": "Deploys a tagged Cloud Run preview link so reviewers can inspect HTML5 courses online.",
    "thread-length-check": "Creates a clean handoff note when a long Jetski chat needs a fresh start."
  };

  const COMMAND_GLOSSARY = {
    "/plan": "Builds a step-by-step plan and waits for your approval first.",
    "/grill-me": "Asks focused questions to settle open design choices before writing.",
    "/compact": "Shortens a long chat to free context space.",
    "/btw": "Answers a quick side question without stopping the current task.",
    "/learn": "Saves a preference or correction as a lasting rule or skill.",
    "/browser": "Connects a helper agent to your Chrome browser to inspect live pages.",
    "/automation": "Creates a recurring background task that runs even when chat is closed.",
    "/schedule": "Sets a timer or reminder inside the open chat."
  };

  const BUILTIN_SKILL_NAMES = new Set([
    "gdrive",
    "gdocs",
    "gsheets",
    "gslides",
    "gmail",
    "gchat",
    "gcalendar",
    "gkeep",
    "moma",
    "go-links",
    "generative_ui",
    "automation",
    "plugin",
    "run-workflow"
  ]);

  const JETSKI_GLOSSARY_TERMS = [
    {
      term: "Artifact",
      def: "A reviewable file (such as a plan, summary, or link card) saved outside your working folder so your files stay tidy."
    },
    {
      term: "Brain folder",
      def: "The folder on your machine (~/.gemini/jetski/brain/) where Jetski stores chat history and artifacts."
    },
    {
      term: "Capsule",
      def: "A ready-to-use cloud computer managed by Google so you can run Jetski without local setup."
    },
    {
      term: "Conversation",
      def: "A single Jetski chat session that stores your messages, replies, and tool steps, with rewind and fork controls."
    },
    {
      term: "Custom Agent (Subagent)",
      def: "A specialist helper with its own instructions and tools that completes a focused job in the background and reports results."
    },
    {
      term: "Hook",
      def: "A fast automatic script that runs at a set moment in a Jetski chat, such as when a session starts."
    },
    {
      term: "MCP App",
      def: "An interactive user interface returned directly by an MCP tool inside Jetski."
    },
    {
      term: "MCP Server",
      def: "A connector that lets Jetski use tools from another service or data source."
    },
    {
      term: "Memory",
      def: "A built-in plugin that helps Jetski remember helpful facts and preferences across chats."
    },
    {
      term: "No Project",
      def: "A standalone Jetski chat with no local folder attached, best for Google Drive and web tools."
    },
    {
      term: "Plugin",
      def: "One toggleable bundle that packages skills, rules, agents, and companion tools together."
    },
    {
      term: "Project",
      def: "A Jetski container that groups your chats and a local folder on your computer together."
    },
    {
      term: "Rule",
      def: "A short instruction that Jetski follows automatically in every chat."
    },
    {
      term: "Scratch folder",
      def: "A temporary folder inside your Brain folder where Jetski stores helper scripts and logs so your working folders stay clean."
    },
    {
      term: "Skill",
      def: "A step-by-step recipe card that Jetski loads only when your task needs it, keeping chats fast."
    },
    {
      term: "Swarm",
      def: "An ad-hoc team of Jetski helper agents coordinating on a shared message board using /swarm."
    },
    {
      term: "Terminal Sandbox",
      def: "A fenced area that limits local commands to your active folder and temporary files."
    },
    {
      term: "UI Sidecar",
      def: "A companion web app that runs beside Jetski inside a panel or tab."
    },
    {
      term: "Workflow",
      def: "A scripted Python checklist (/run-workflow) that runs multiple Jetski agent steps in parallel or in sequence."
    },
    {
      term: "Workspace",
      def: "The actual folder or repository checkout on your computer (for example, a CitC Workspace in google3 or a local Git folder)."
    },
    {
      term: "Worktree",
      def: "A second copy of the same repository so 2 agents can edit files at the same time without overwriting each other's changes."
    }
  ];

  const CLS_GLOSSARY_TERMS = [
    {
      term: "CLS ID Hub",
      def: "The local companion web app for previewing HTML5 lessons, checking Google Doc sync, managing jobs, and browsing the Component Catalog."
    },
    {
      term: "CLS Master Style Guide",
      def: "The 9-part Cloud Learning Services writing standard covering inclusivity, plain language, capitalization, punctuation, brand voice, accessibility, learning objectives, reusability, and asset naming."
    },
    {
      term: "Component Catalog",
      def: "The visual reference library inside CLS ID Hub showing interactive course blocks and interface components."
    },
    {
      term: "Course Design Document",
      def: "The core planning doc in your Google Drive project folder that defines audience, objectives, and course structure."
    },
    {
      term: "Course Map",
      def: "The Google Sheets file that tracks course metadata, module titles, asset types, and upload filenames."
    },
    {
      term: "Course Quiz",
      def: "The graded assessment document formatted for upload to the external learning platform."
    },
    {
      term: "Enabling Learning Objective (ELO)",
      def: "A specific building-block skill or piece of knowledge needed to achieve a broader Terminal Learning Objective."
    },
    {
      term: "Google Skills Studio (GSS)",
      def: "Google Cloud's internal authoring tool, similar to Articulate Rise, with a focused set of interactive lesson blocks."
    },
    {
      term: "Launch Announcement",
      def: "The internal communication document introducing a newly published course."
    },
    {
      term: "Lesson design script",
      def: "The draft document containing lesson prose, narration, visual cues, and knowledge checks before final build or recording."
    },
    {
      term: "Partner Learning Services (PLS)",
      def: "The team and course workflow that publishes standalone interactive HTML5 lessons stored in GitHub."
    },
    {
      term: "Terminal Learning Objective (TLO)",
      def: "A broad, measurable outcome describing what someone can do by the end of a course or module."
    }
  ];

  const DEFAULT_CATEGORIES = [
    {
      id: "script-writing",
      name: "Script writing",
      summary: "Draft, revise, or audit lesson scripts, video narration, and Course Design Documents.",
      setupMode: "platform",
      setupAdvice: "Use No Project when your scripts live completely in Google Drive. Use Create Project if you also keep local Markdown drafts or synchronize scripts with HTML5 lessons on GitHub.",
      skills: ["gdocs", "gdrive", "cls-master-style-guide", "cls-lesson-authoring-gate", "cls-id-pedagogical-review"],
      platformSkills: {
        pls: ["gdocs", "gdrive", "lesson-researcher", "cls-master-style-guide", "cls-lesson-authoring-gate", "cls-id-pedagogical-review"],
        gss: ["gdocs", "gdrive", "cls-master-style-guide", "cls-lesson-authoring-gate", "cls-id-pedagogical-review"],
        workspace: ["gdocs", "gdrive", "cls-master-style-guide", "cls-id-pedagogical-review"]
      },
      commands: ["/plan", "/grill-me", "/compact"],
      prompts: [
        "Inspect the Course Design Document and lesson scripts in {drive_link} for {project_name}. Draft or update the lesson script for this goal: {goal}. Follow CLS writing guidelines with short, direct sentences.",
        "Run a sentence-by-sentence CLS Master Style Guide audit on the script in {drive_link} for {project_name}. Check voiceover pacing at 140 words per minute, remove em dashes and phrasal verbs, and list suggested edits before changing the doc.",
        "Run a cold-read pedagogical and accessibility review (cls-id-pedagogical-review) on the lesson script in {drive_link} for {project_name}, and list issues before making edits."
      ],
      tips: [
        "Keep your Course Design Document, lesson design scripts, and Course Map inside the same Google Drive project folder so Jetski can cross-check objectives.",
        "Ask Jetski to list proposed edits first before updating a shared Google Doc that has active SME comments.",
        "Target 140 words per minute for video narration and reserve starting the final list item with 'And' for spoken scripts only."
      ]
    },
    {
      id: "video-production",
      name: "Video production",
      summary: "Prepare Google Slides for Google Vids, write animation cues, and audit exported MP4 videos.",
      setupMode: "no_project",
      setupAdvice: "Start with No Project if your slides, scripts, and Google Vids links stay in Google Drive. Switch to Create Project only if you save exported MP4 files in a local folder for automated motion and voiceover checks.",
      skills: ["google-vids-animation-fix", "gslides", "gdocs", "gdrive", "cls-master-style-guide"],
      commands: ["/plan", "/btw"],
      prompts: [
        "Review the Google Slides deck and narration script in {drive_link} for {project_name}. Use google-vids-animation-fix to check grouping, connector arrows, z-order, banner clearance, and speaker-note beats before converting to Google Vids. Focus on: {goal}.",
        "Create a scene-by-scene Google Vids animation prompt and timing checklist from the script in {drive_link} for {project_name} so every visual enters in sync with narration.",
        "Audit the exported MP4 video for {project_name} using google-vids-animation-fix to identify hard pops, empty card shells, missing transitions, or voiceover-sync lag."
      ],
      tips: [
        "Keep on-demand videos at 5 minutes or shorter, and split longer topics into standalone chapter videos.",
        "Use google-vids-animation-fix before converting slides to Google Vids so grouped elements animate smoothly.",
        "Avoid mentioning 'previous video' or 'next lesson' in narration so videos stay reusable across courses."
      ]
    },
    {
      id: "slide-production",
      name: "Slide production",
      summary: "Outline decks, edit Google Slides, write speaker notes, and create Google Cloud illustrations.",
      setupMode: "no_project",
      setupAdvice: "Use No Project when your deck and lesson script live in Google Drive. Use Create Project if you generate local illustration files (SVG or WebP) that you want to review on your computer before inserting them into Google Slides.",
      skills: ["gslides", "gdrive", "gdocs", "cls-master-style-guide", "google-illustrator", "adk-illustrator"],
      commands: ["/plan", "/compact"],
      prompts: [
        "Read the Course Design Document and lesson design script in {drive_link} for {project_name}. Propose a slide-by-slide outline with Sentence case titles, concise bullets, and speaker notes for this goal: {goal}.",
        "Audit the Google Slides deck in {drive_link} for {project_name} against CLS standards (Sentence case headings, parallel bullet lists, inclusive terms, and zero em dashes) and propose edits before modifying the deck.",
        "Create a clean Google Cloud vector illustration on a white background with zero embedded text for {project_name} that explains: {goal}."
      ],
      tips: [
        "Never put essential text inside illustrations so localization teams can translate slides without redrawing art.",
        "Choose one illustration style per course (for example, google-illustrator or ink-illustrator) and stay consistent across every deck.",
        "Keep slide titles and content time-agnostic and sequence-agnostic so lessons can be reused in future paths."
      ]
    },
    {
      id: "webpage-production",
      name: "Webpage production",
      summary: "Build or update interactive HTML5 lessons on GitHub, or structure lesson blocks for Google Skills Studio.",
      setupMode: "platform",
      setupAdvice: "For HTML5 lessons on GitHub (PLS), select Create Project pointing to your local GitHub folder (Partner enablement github). For Google Skills Studio (GSS), use No Project for Drive-only drafting or Create Project if you organize local Markdown drafts before authoring in GSS.",
      skills: ["course-builder", "lesson-html-writer", "lesson-editor", "cls-lesson-authoring-gate", "cls-master-style-guide", "google-illustrator"],
      platformSkills: {
        pls: ["course-builder", "lesson-html-writer", "lesson-editor", "cls-lesson-authoring-gate", "cls-master-style-guide", "google-illustrator", "preview-html-on-cloudtop"],
        gss: ["gdocs", "gdrive", "cls-lesson-authoring-gate", "cls-master-style-guide", "cls-id-pedagogical-review", "google-illustrator"],
        workspace: ["gdocs", "gdrive", "cls-lesson-authoring-gate", "cls-master-style-guide"]
      },
      commands: ["/plan", "/compact", "/browser"],
      prompts: [
        "Review the approved lesson script in {drive_link} for {project_name}. Prepare the lesson structure and content for this goal: {goal}. Verify every sentence against CLS style rules and confirm every knowledge check matches a learning objective.",
        "Apply my review edits in place for {project_name} (linked to {drive_link}) without overwriting custom layout or styles, and keep the Google Doc and local files synchronized.",
        "Run cls-lesson-authoring-gate and cls-id-pedagogical-review on {project_name} to check cognitive load, accessible wording, and assessment alignment before SME review."
      ],
      platformPrompts: {
        gss: [
          "Read the Course Design Document and lesson design script in {drive_link} for {project_name}. Structure the lesson into clean, reusable blocks ready for Google Skills Studio (short reading blocks, clear knowledge checks, and simple alt text under 125 characters). Goal: {goal}.",
          "Audit the Google Skills Studio lesson draft in {drive_link} for {project_name} using cls-master-style-guide and cls-lesson-authoring-gate. Check that every objective maps 1-to-1 to an assessment and works within GSS block limits.",
          "Generate flat Google Cloud spot illustrations (google-illustrator) with zero embedded text and short alt text for the lesson sections in {project_name}."
        ],
        pls: [
          "Read the lesson design script in {drive_link} for {project_name}. Use lesson-html-writer or lesson-editor to build or update the HTML5 lesson in my local GitHub folder for this goal: {goal}.",
          "Apply my review feedback in place to the HTML5 lesson for {project_name} using lesson-editor, run the HTML audit, and synchronize matching updates to Markdown and the Google Doc in {drive_link}.",
          "Run cls-lesson-authoring-gate and cls-id-pedagogical-review on the HTML5 lessons for {project_name}, then verify how the pages render in CLS ID Hub."
        ]
      },
      tips: [
        "Google Skills Studio has a smaller set of Rise-style blocks. HTML5 on GitHub supports custom interactive components. Keep your lesson script clean in Google Drive either way.",
        "Include at least 1 knowledge check in every lesson and ensure every learning objective maps to an assessment.",
        "Keep individual reading pages concise (250-500 words per page, or 500-800 words for a fundamental text lesson)."
      ]
    },
    {
      id: "course-administration",
      name: "Course administration",
      summary: "Organize Google Drive folders, populate Course Maps, manage Course Design Documents, quizzes, and launch docs.",
      setupMode: "no_project",
      setupAdvice: "Start with No Project when all course docs, Course Maps, and quizzes live in Google Drive. Use Create Project only if you also update a local course_manifest.yaml or Markdown workspace on your computer.",
      skills: ["gdrive", "gsheets", "gdocs", "course-outliner", "cls-master-style-guide", "cls-lesson-authoring-gate", "gmail", "gchat"],
      commands: ["/plan", "/btw", "/automation"],
      prompts: [
        "Inspect the course Google Drive folder at {drive_link} for {project_name}. List the Course Design Document, Course Map, lesson design scripts, Course Quiz, and Launch Announcement, and highlight any missing items for this goal: {goal}.",
        "Update the Course Map spreadsheet in {drive_link} for {project_name} using the approved course outline. Preserve all live formulas, drop-down validations, and open reviewer comments.",
        "Format the Course Quiz in {drive_link} for {project_name} for platform upload, or draft a concise Launch Announcement based on the Course Design Document."
      ],
      tips: [
        "Never overwrite formula cells (such as auto-generated filenames or LEN checks) when updating a Course Map spreadsheet.",
        "Keep every open reviewer comment untouched unless you explicitly tell Jetski to resolve it.",
        "Verify that every course title stays at 60 characters or fewer (aim for 55 characters or fewer) and uses Title Case."
      ]
    },
    {
      id: "course-deployment",
      name: "Course deployment",
      summary: "Run final QA, bundle HTML5 courses, deploy Cloud Run previews, commit to GitHub, or verify final GSS assets.",
      setupMode: "platform",
      setupAdvice: "For HTML5 courses on GitHub (PLS), select Create Project in your local GitHub folder so Jetski can bundle files, deploy tagged Cloud Run previews, and prepare your Git commit. For Google Skills Studio (GSS), use No Project to run final checks across your Google Drive folder and Course Map before uploading.",
      skills: ["course-bundler", "preview-cloud-run-deployer", "gsheets", "gdrive", "cls-master-style-guide"],
      platformSkills: {
        pls: ["course-bundler", "preview-cloud-run-deployer", "preview-html-on-cloudtop", "gsheets", "gdrive", "cls-master-style-guide"],
        gss: ["gdrive", "gsheets", "gdocs", "cls-master-style-guide", "cls-id-pedagogical-review"],
        workspace: ["gdrive", "gsheets", "gdocs", "cls-master-style-guide"]
      },
      commands: ["/plan", "/browser"],
      prompts: [
        "Run a final pre-deployment audit on {project_name} using {drive_link}. Check CLS writing compliance, Course Map filenames, quiz answer keys, and working links for this goal: {goal}.",
        "Prepare {project_name} for publication and list every remaining blocker before I upload or push changes."
      ],
      platformPrompts: {
        gss: [
          "Run a final pre-upload check on {project_name} in {drive_link} before transferring content to Google Skills Studio. Verify lesson titles, Course Map filenames, quiz formatting, alt text lengths (under 125 characters), and links. Goal: {goal}.",
          "Compare the Course Map in {drive_link} against the Course Design Document and lesson scripts for {project_name}, and list any mismatches before publication."
        ],
        pls: [
          "Bundle the SME-approved HTML5 lessons for {project_name} using course-bundler and verify that every image is inlined and every Course Map filename in {drive_link} matches. Goal: {goal}.",
          "Deploy a tagged Cloud Run preview for {project_name} using preview-cloud-run-deployer without overwriting teammates' links, then give me the preview URL to share.",
          "Summarize my uncommitted local Git changes for {project_name} in Partner enablement github, verify zero broken links, and prepare a clean commit message before pushing."
        ]
      },
      tips: [
        "Use tagged Cloud Run previews (--no-traffic --tag) so teammates working in parallel never overwrite each other's shared links.",
        "Verify that all links work and that zero draft placeholders remain before publishing in Google Skills Studio or GitHub.",
        "Check that the Course Map, Course Quiz, and Launch Announcement match the final official course code."
      ]
    }
  ];

  // State
  let categories = cloneCategories(DEFAULT_CATEGORIES);
  let selectedStart = "new";
  let selectedPlatform = "gss";
  let selectedCategoryId = DEFAULT_CATEGORIES[0].id;
  let editingCategoryId = null; // null = closed, "__new__" = creating, or existing id
  let deleteConfirmTimer = null;
  let resetConfirmTimer = null;
  let toastTimer = null;

  // DOM refs
  const searchInput = document.getElementById("jg-search");
  const searchClear = document.getElementById("jg-search-clear");
  const searchStatus = document.getElementById("jg-search-status");
  const themeBtn = document.getElementById("jg-theme-btn");

  const startOptions = document.getElementById("jg-start-options");
  const platformOptions = document.getElementById("jg-platform-options");
  const driveInput = document.getElementById("jg-drive-input");
  const nameInput = document.getElementById("jg-name-input");
  const goalInput = document.getElementById("jg-goal-input");

  const categoryGrid = document.getElementById("jg-category-grid");
  const addCatBtn = document.getElementById("jg-add-cat-btn");
  const resetCatsBtn = document.getElementById("jg-reset-cats-btn");
  const saveStatus = document.getElementById("jg-save-status");

  const catEditor = document.getElementById("jg-cat-editor");
  const catEditorTitle = document.getElementById("jg-cat-editor-title");
  const catEditorCancel = document.getElementById("jg-cat-editor-cancel");
  const catEditorError = document.getElementById("jg-cat-editor-error");
  const catDeleteBtn = document.getElementById("jg-cat-delete-btn");
  const edName = document.getElementById("jg-ed-name");
  const edSetup = document.getElementById("jg-ed-setup");
  const edSummary = document.getElementById("jg-ed-summary");
  const edWhy = document.getElementById("jg-ed-why");
  const edSkills = document.getElementById("jg-ed-skills");
  const edCommands = document.getElementById("jg-ed-commands");
  const edPrompts = document.getElementById("jg-ed-prompts");
  const edTips = document.getElementById("jg-ed-tips");

  const resultTitle = document.getElementById("jg-result-title");
  const resultSubtitle = document.getElementById("jg-result-subtitle");
  const copyBriefBtn = document.getElementById("jg-copy-brief-btn");
  const verdictPill = document.getElementById("jg-verdict-pill");
  const verdictReason = document.getElementById("jg-verdict-reason");
  const verdictSteps = document.getElementById("jg-verdict-steps");
  const builtinSkillsWrap = document.getElementById("jg-builtin-skills-wrap");
  const builtinSkillsList = document.getElementById("jg-builtin-skills-list");
  const clsSkillsWrap = document.getElementById("jg-cls-skills-wrap");
  const clsSkillsList = document.getElementById("jg-cls-skills-list");
  const commandsRow = document.getElementById("jg-commands-row");
  const promptsList = document.getElementById("jg-prompts-list");
  const tipsList = document.getElementById("jg-tips-list");

  const jetskiGlossaryList = document.getElementById("jg-jetski-glossary-list");
  const clsGlossaryList = document.getElementById("jg-cls-glossary-list");
  const toastEl = document.getElementById("jg-toast");

  function cloneCategories(list) {
    return JSON.parse(JSON.stringify(list));
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add("hidden");
    }, 2400);
  }

  function slugify(text) {
    const base = String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || "custom-category";
  }

  function parseCsv(text) {
    return String(text || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function parseLines(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function categoriesDifferFromDefault() {
    return JSON.stringify(categories) !== JSON.stringify(DEFAULT_CATEGORIES);
  }

  function updateResetButtonVisibility() {
    resetCatsBtn.classList.toggle("hidden", !categoriesDifferFromDefault());
  }

  async function loadCategories() {
    let loaded = null;
    try {
      const resp = await fetch("/api/jetski-guide/categories", { cache: "no-store" });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          loaded = data.categories;
        }
      }
    } catch (_) {
      // Fall back to localStorage below if server endpoint is unreachable
    }
    if (!loaded) {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            loaded = parsed;
          }
        }
      } catch (_) {
        // Use defaults
      }
    }
    if (loaded) {
      categories = loaded;
      if (!categories.some((c) => c.id === selectedCategoryId)) {
        selectedCategoryId = categories[0].id;
      }
    }
    updateResetButtonVisibility();
    renderCategories();
    renderRecommendation();
  }

  async function persistCategories() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(categories));
    } catch (_) {
      // Ignore storage quota errors
    }
    saveStatus.textContent = "Saving...";
    try {
      const resp = await fetch("/api/jetski-guide/categories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categories })
      });
      if (resp.ok) {
        saveStatus.textContent = "Saved to CLS ID Hub";
      } else {
        saveStatus.textContent = "Saved in browser";
      }
    } catch (_) {
      saveStatus.textContent = "Saved in browser";
    }
    updateResetButtonVisibility();
    window.setTimeout(() => {
      if (saveStatus.textContent.startsWith("Saved")) {
        saveStatus.textContent = "";
      }
    }, 3000);
  }

  function getSelectedCategory() {
    return categories.find((c) => c.id === selectedCategoryId) || categories[0];
  }

  function resolveSetup(cat) {
    const mode = cat.setupMode || "platform";
    const start = selectedStart;
    const platform = selectedPlatform;
    const hasDrive = Boolean(driveInput.value.trim());

    let verdict = "No Project";
    let reason = cat.setupAdvice || "";
    const steps = [];

    if (mode === "workspace") {
      verdict = "CitC Workspace";
      if (!reason) {
        reason = "Use a CitC Workspace because this task modifies files inside google3.";
      }
      steps.push("Open or create a CitC Workspace in Jetski.");
      steps.push("Share your task details and any related Google Drive links in the first message.");
      steps.push("Run /plan first if the task spans multiple files.");
    } else if (mode === "project" || (mode === "platform" && platform === "pls")) {
      verdict = "Create Project (Local folder)";
      if (mode === "platform" && platform === "pls") {
        reason = "Select Create Project and attach your local GitHub folder (Partner enablement github) so Jetski can edit HTML5 lessons directly and keep them synchronized with your Google Drive project folder.";
      } else if (!reason) {
        reason = "Select Create Project and attach your local folder so all related chats and files stay grouped together.";
      }
      if (start === "existing") {
        steps.push("Open your existing Jetski Project for Partner enablement github (or your local course folder).");
      } else {
        steps.push("Select Create Project in Jetski and choose your local GitHub repository or course draft folder.");
      }
      steps.push(
        hasDrive
          ? "Include your pasted Google Drive project folder link so Jetski can cross-check the Course Design Document, lesson scripts, and Course Map."
          : "Paste your Google Drive project folder link so Jetski can cross-check the Course Design Document, lesson scripts, and Course Map."
      );
      steps.push("Start with /plan for multi-file edits, and preview finished HTML5 pages in CLS ID Hub.");
    } else {
      verdict = "No Project";
      if (platform === "gss") {
        reason = cat.setupAdvice || "Start with No Project when your Course Design Document, lesson design scripts, and Course Map stay in Google Drive. Switch to Create Project only if you also keep local Markdown drafts or image files on your computer.";
      } else if (!reason) {
        reason = "Start with No Project because all your files live in Google Drive and Google Workspace, with no local code folder needed.";
      }
      if (start === "drive" || hasDrive) {
        steps.push("Open a No Project chat in Jetski so you have a clean workspace with zero local folder clutter.");
        steps.push("Paste your Google Drive folder link in your first prompt so Jetski reads the exact project files.");
      } else if (start === "existing") {
        steps.push("Continue in your existing chat (or start a fresh No Project chat if the old chat feels long).");
        steps.push("Paste your Google Drive folder or document link so Jetski checks the latest version.");
      } else {
        steps.push("Open a fresh No Project chat in Jetski.");
        steps.push("Create or share a project Google Drive folder for your Course Design Document, lesson scripts, and Course Map.");
      }
      steps.push(
        platform === "gss"
          ? "Review and finalize your prose and assessments in Google Drive, then transfer approved blocks into Google Skills Studio."
          : "Approve Jetski's suggested changes before it writes to shared Google Docs, Slides, or Sheets."
      );
    }

    return { verdict, reason, steps };
  }

  function resolveSkills(cat) {
    if (cat.platformSkills && Array.isArray(cat.platformSkills[selectedPlatform])) {
      return cat.platformSkills[selectedPlatform];
    }
    return Array.isArray(cat.skills) && cat.skills.length > 0 ? cat.skills : ["gdrive", "gdocs", "cls-master-style-guide"];
  }

  function resolveRawPrompts(cat) {
    if (cat.platformPrompts && Array.isArray(cat.platformPrompts[selectedPlatform]) && cat.platformPrompts[selectedPlatform].length > 0) {
      return cat.platformPrompts[selectedPlatform];
    }
    return Array.isArray(cat.prompts) && cat.prompts.length > 0
      ? cat.prompts
      : ["Review {drive_link} for {project_name}. Help me complete this goal using CLS writing guidelines: {goal}."];
  }

  function fillPromptTemplate(template) {
    const driveVal = driveInput.value.trim() || "[PASTE GOOGLE DRIVE FOLDER LINK]";
    const nameVal = nameInput.value.trim() || "[COURSE OR PROJECT NAME]";
    const goalVal = goalInput.value.trim() || "[DESCRIBE YOUR GOAL FOR TODAY]";
    return template
      .replace(/\{drive_link\}/g, driveVal)
      .replace(/\{project_name\}/g, nameVal)
      .replace(/\{goal\}/g, goalVal);
  }

  function resolveTips(cat) {
    const list = Array.isArray(cat.tips) ? [...cat.tips] : [];
    if (selectedStart === "existing") {
      list.unshift("If your existing chat has many turns, type /compact or start a new chat with a short summary so Jetski stays accurate.");
    } else if (selectedStart === "drive" && !driveInput.value.trim()) {
      list.unshift("Paste your Google Drive folder URL in Step 1 to pre-fill every starter prompt automatically.");
    }
    if (selectedPlatform === "gss") {
      list.push("Keep your Google Drive folder organized (Course Design Document, lesson design scripts, Course Map, and quiz) so transferring blocks into Google Skills Studio is fast.");
    } else if (selectedPlatform === "pls") {
      list.push("Open CLS ID Hub to preview HTML5 edits side by side with Markdown and check Google Doc sync status before pushing to GitHub.");
    }
    return list.slice(0, 4);
  }

  function renderCategories() {
    categoryGrid.innerHTML = "";
    categories.forEach((cat) => {
      const isSelected = cat.id === selectedCategoryId;
      const card = document.createElement("div");
      card.className = "jg-cat-card" + (isSelected ? " is-selected" : "");
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(isSelected));
      card.setAttribute("tabindex", "0");

      const top = document.createElement("div");
      top.className = "jg-cat-card-top";

      const head = document.createElement("div");
      head.className = "jg-cat-card-head";

      const title = document.createElement("span");
      title.className = "jg-cat-card-title";
      title.textContent = cat.name;
      head.appendChild(title);

      const desc = document.createElement("p");
      desc.className = "jg-cat-card-desc";
      desc.textContent = cat.summary;

      top.appendChild(head);
      top.appendChild(desc);

      const foot = document.createElement("div");
      foot.className = "jg-cat-card-foot";

      const skillCount = resolveSkills(cat).length;
      const meta = document.createElement("span");
      meta.className = "jg-cat-meta";
      meta.textContent = `${skillCount} skills`;

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "jg-cat-edit-link";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openEditor(cat.id);
      });

      foot.appendChild(meta);
      foot.appendChild(editBtn);

      card.appendChild(top);
      card.appendChild(foot);

      const selectCard = () => {
        selectedCategoryId = cat.id;
        renderCategories();
        renderRecommendation();
      };
      card.addEventListener("click", selectCard);
      card.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectCard();
        }
      });

      categoryGrid.appendChild(card);
    });
  }

  function renderRecommendation() {
    const cat = getSelectedCategory();
    if (!cat) return;

    const platformLabels = {
      gss: "Google Skills Studio (GSS)",
      pls: "HTML5 lessons on GitHub (PLS)",
      workspace: "Google Workspace only"
    };
    const startLabels = {
      new: "New task or course",
      existing: "Existing project",
      drive: "Google Drive folder link"
    };

    const projectName = nameInput.value.trim();
    resultTitle.textContent = projectName
      ? `Your Jetski plan: ${cat.name} (${projectName})`
      : `Your Jetski plan: ${cat.name}`;
    resultSubtitle.textContent = `${startLabels[selectedStart]} | ${platformLabels[selectedPlatform]}`;

    // 1. Setup verdict & steps
    const setup = resolveSetup(cat);
    verdictPill.textContent = setup.verdict;
    verdictReason.textContent = setup.reason;
    verdictSteps.innerHTML = "";
    setup.steps.forEach((step) => {
      const li = document.createElement("li");
      li.textContent = step;
      verdictSteps.appendChild(li);
    });

    // 2. Skills (split into Built-in Jetski vs CLS custom skills) & commands
    const skillNames = resolveSkills(cat);
    const builtinSkills = skillNames.filter((n) => BUILTIN_SKILL_NAMES.has(n));
    const clsSkills = skillNames.filter((n) => !BUILTIN_SKILL_NAMES.has(n));

    function renderSkillGroup(container, wrap, names, isCls) {
      container.innerHTML = "";
      wrap.classList.toggle("hidden", names.length === 0);
      names.forEach((name) => {
        const item = document.createElement("div");
        item.className = "jg-skill-item";

        const badge = document.createElement("span");
        badge.className = "jg-skill-name" + (isCls ? " jg-skill-name--cls" : "");
        badge.textContent = name;

        const desc = document.createElement("span");
        desc.className = "jg-skill-desc";
        desc.textContent = SKILL_GLOSSARY[name] || "Custom skill configured for this task category.";

        item.appendChild(badge);
        item.appendChild(desc);
        container.appendChild(item);
      });
    }

    renderSkillGroup(builtinSkillsList, builtinSkillsWrap, builtinSkills, false);
    renderSkillGroup(clsSkillsList, clsSkillsWrap, clsSkills, true);

    const cmds = Array.isArray(cat.commands) && cat.commands.length > 0 ? cat.commands : ["/plan", "/compact"];
    commandsRow.innerHTML = "";
    const cmdLabel = document.createElement("span");
    cmdLabel.textContent = "Useful Jetski slash commands:";
    commandsRow.appendChild(cmdLabel);
    cmds.forEach((cmd) => {
      const code = document.createElement("code");
      code.textContent = cmd;
      if (COMMAND_GLOSSARY[cmd]) {
        code.title = COMMAND_GLOSSARY[cmd];
      }
      commandsRow.appendChild(code);
    });

    // 3. Copy-ready prompts
    const prompts = resolveRawPrompts(cat).map(fillPromptTemplate);
    promptsList.innerHTML = "";
    prompts.forEach((promptText, idx) => {
      const row = document.createElement("div");
      row.className = "jg-prompt-row";

      const pre = document.createElement("p");
      pre.className = "jg-prompt-text";
      pre.textContent = promptText;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "jg-btn jg-btn-sm";
      copyBtn.textContent = "Copy prompt";
      copyBtn.setAttribute("aria-label", `Copy starter prompt ${idx + 1}`);
      copyBtn.addEventListener("click", () => copyText(promptText, copyBtn, "Copied"));

      row.appendChild(pre);
      row.appendChild(copyBtn);
      promptsList.appendChild(row);
    });

    // 4. Tips
    const tips = resolveTips(cat);
    tipsList.innerHTML = "";
    tips.forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      tipsList.appendChild(li);
    });
  }

  async function copyText(text, btn, doneLabel) {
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
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = doneLabel || "Copied";
      window.setTimeout(() => {
        btn.textContent = orig;
      }, 1800);
    }
    showToast("Copied to clipboard");
  }

  function buildFullKickoffBrief() {
    const cat = getSelectedCategory();
    const setup = resolveSetup(cat);
    const skills = resolveSkills(cat);
    const builtinSkills = skills.filter((n) => BUILTIN_SKILL_NAMES.has(n));
    const clsSkills = skills.filter((n) => !BUILTIN_SKILL_NAMES.has(n));
    const prompts = resolveRawPrompts(cat).map(fillPromptTemplate);
    const lines = [
      `Task category: ${cat.name}`,
      `Recommended Jetski setup: ${setup.verdict}`,
      `Why: ${setup.reason}`
    ];
    if (builtinSkills.length) {
      lines.push(`Built-in Jetski skills: ${builtinSkills.join(", ")}`);
    }
    if (clsSkills.length) {
      lines.push(`CLS custom skills: ${clsSkills.join(", ")}`);
    }
    lines.push("", "Starter prompt:", prompts[0] || "");
    return lines.join("\n");
  }

  // Category Editor
  function openEditor(catId) {
    editingCategoryId = catId;
    catEditorError.classList.add("hidden");
    catEditorError.textContent = "";
    catDeleteBtn.textContent = "Delete category";
    catDeleteBtn.dataset.armed = "0";
    window.clearTimeout(deleteConfirmTimer);

    if (catId === "__new__") {
      catEditorTitle.textContent = "Add custom category";
      catDeleteBtn.classList.add("hidden");
      edName.value = "";
      edSetup.value = "platform";
      edSummary.value = "";
      edWhy.value = "";
      edSkills.value = "gdrive, gdocs, cls-master-style-guide";
      edCommands.value = "/plan, /compact";
      edPrompts.value = "Read the project files in {drive_link} for {project_name}. Help me complete this goal using CLS writing guidelines: {goal}.";
      edTips.value = "Ask Jetski to list open questions before editing shared documents.";
    } else {
      const cat = categories.find((c) => c.id === catId);
      if (!cat) return;
      catEditorTitle.textContent = `Edit category: ${cat.name}`;
      catDeleteBtn.classList.toggle("hidden", categories.length <= 1);
      edName.value = cat.name || "";
      edSetup.value = cat.setupMode || "platform";
      edSummary.value = cat.summary || "";
      edWhy.value = cat.setupAdvice || "";
      edSkills.value = resolveSkills(cat).join(", ");
      edCommands.value = (cat.commands || ["/plan", "/compact"]).join(", ");
      edPrompts.value = resolveRawPrompts(cat).join("\n");
      edTips.value = (cat.tips || []).join("\n");
    }

    catEditor.classList.remove("hidden");
    edName.focus();
  }

  function closeEditor() {
    editingCategoryId = null;
    catEditor.classList.add("hidden");
    catEditorError.classList.add("hidden");
  }

  catEditor.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const name = edName.value.trim();
    const summary = edSummary.value.trim();
    if (!name) {
      catEditorError.textContent = "Enter a category name before saving.";
      catEditorError.classList.remove("hidden");
      edName.focus();
      return;
    }
    if (!summary) {
      catEditorError.textContent = "Enter a short description before saving.";
      catEditorError.classList.remove("hidden");
      edSummary.focus();
      return;
    }

    const skills = parseCsv(edSkills.value);
    const commands = parseCsv(edCommands.value);
    const prompts = parseLines(edPrompts.value);
    const tips = parseLines(edTips.value);

    const payload = {
      name,
      summary,
      setupMode: edSetup.value || "platform",
      setupAdvice: edWhy.value.trim(),
      skills: skills.length ? skills : ["gdrive", "gdocs", "cls-master-style-guide"],
      commands: commands.length ? commands : ["/plan", "/compact"],
      prompts: prompts.length
        ? prompts
        : ["Read {drive_link} for {project_name}. Help me complete this goal using CLS writing guidelines: {goal}."],
      tips
    };

    if (editingCategoryId === "__new__") {
      let newId = slugify(name);
      let suffix = 2;
      while (categories.some((c) => c.id === newId)) {
        newId = `${slugify(name)}-${suffix}`;
        suffix += 1;
      }
      categories.push({ id: newId, ...payload });
      selectedCategoryId = newId;
      showToast(`Added category: ${name}`);
    } else {
      const idx = categories.findIndex((c) => c.id === editingCategoryId);
      if (idx !== -1) {
        categories[idx] = { id: categories[idx].id, ...payload };
        selectedCategoryId = categories[idx].id;
        showToast(`Updated category: ${name}`);
      }
    }

    closeEditor();
    renderCategories();
    renderRecommendation();
    await persistCategories();
  });

  catDeleteBtn.addEventListener("click", async () => {
    if (!editingCategoryId || editingCategoryId === "__new__") return;
    if (categories.length <= 1) return;
    if (catDeleteBtn.dataset.armed !== "1") {
      catDeleteBtn.dataset.armed = "1";
      catDeleteBtn.textContent = "Confirm delete";
      deleteConfirmTimer = window.setTimeout(() => {
        catDeleteBtn.dataset.armed = "0";
        catDeleteBtn.textContent = "Delete category";
      }, 4000);
      return;
    }
    const removed = categories.find((c) => c.id === editingCategoryId);
    categories = categories.filter((c) => c.id !== editingCategoryId);
    if (!categories.some((c) => c.id === selectedCategoryId)) {
      selectedCategoryId = categories[0].id;
    }
    closeEditor();
    renderCategories();
    renderRecommendation();
    await persistCategories();
    showToast(`Deleted category: ${removed ? removed.name : ""}`);
  });

  addCatBtn.addEventListener("click", () => {
    if (editingCategoryId === "__new__" && !catEditor.classList.contains("hidden")) {
      closeEditor();
    } else {
      openEditor("__new__");
    }
  });

  catEditorCancel.addEventListener("click", closeEditor);

  resetCatsBtn.addEventListener("click", async () => {
    if (resetCatsBtn.dataset.armed !== "1") {
      resetCatsBtn.dataset.armed = "1";
      resetCatsBtn.textContent = "Confirm reset";
      resetConfirmTimer = window.setTimeout(() => {
        resetCatsBtn.dataset.armed = "0";
        resetCatsBtn.textContent = "Reset 6 defaults";
      }, 4000);
      return;
    }
    resetCatsBtn.dataset.armed = "0";
    resetCatsBtn.textContent = "Reset 6 defaults";
    window.clearTimeout(resetConfirmTimer);
    categories = cloneCategories(DEFAULT_CATEGORIES);
    selectedCategoryId = categories[0].id;
    closeEditor();
    renderCategories();
    renderRecommendation();
    await persistCategories();
    showToast("Restored 6 default categories");
  });

  // Wire Step 1 & Step 2 radios
  startOptions.querySelectorAll("[data-start]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedStart = btn.dataset.start;
      startOptions.querySelectorAll("[data-start]").forEach((el) => {
        const active = el === btn;
        el.classList.toggle("is-selected", active);
        el.setAttribute("aria-checked", String(active));
      });
      driveInput.classList.toggle("is-highlighted", selectedStart === "drive");
      if (selectedStart === "drive") {
        driveInput.focus();
      }
      renderRecommendation();
    });
  });

  platformOptions.querySelectorAll("[data-platform]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedPlatform = btn.dataset.platform;
      platformOptions.querySelectorAll("[data-platform]").forEach((el) => {
        const active = el === btn;
        el.classList.toggle("is-selected", active);
        el.setAttribute("aria-checked", String(active));
      });
      renderCategories();
      renderRecommendation();
    });
  });

  [driveInput, nameInput, goalInput].forEach((input) => {
    input.addEventListener("input", renderRecommendation);
  });

  copyBriefBtn.addEventListener("click", () => {
    copyText(buildFullKickoffBrief(), copyBriefBtn, "Copied brief");
  });

  // Glossary rendering (separate Jetski vs CLS lists)
  function renderGlossaryEntries(container, terms, filterQuery) {
    const q = String(filterQuery || "").trim().toLowerCase();
    container.innerHTML = "";
    let visibleCount = 0;
    terms.forEach((item) => {
      const hay = `${item.term} ${item.def}`.toLowerCase();
      if (q && !hay.includes(q)) return;
      visibleCount += 1;
      const wrap = document.createElement("div");
      wrap.className = "jg-glossary-entry";

      const dt = document.createElement("dt");
      dt.textContent = item.term;

      const dd = document.createElement("dd");
      dd.textContent = item.def;

      wrap.appendChild(dt);
      wrap.appendChild(dd);
      container.appendChild(wrap);
    });
    return visibleCount;
  }

  // Search filter across guide sections and both glossaries
  function applySearch() {
    const q = searchInput.value.trim().toLowerCase();
    searchClear.classList.toggle("hidden", !q);
    const allSections = Array.from(document.querySelectorAll("#jg-main > section.jg-section"));
    const partHeaders = Array.from(document.querySelectorAll("#jg-main > .jg-part-divider"));
    const jetskiGlossaryMatches = renderGlossaryEntries(jetskiGlossaryList, JETSKI_GLOSSARY_TERMS, q);
    const clsGlossaryMatches = renderGlossaryEntries(clsGlossaryList, CLS_GLOSSARY_TERMS, q);

    if (!q) {
      allSections.forEach((sec) => sec.classList.remove("hidden"));
      partHeaders.forEach((hdr) => hdr.classList.remove("hidden"));
      searchStatus.classList.add("hidden");
      searchStatus.textContent = "";
      return;
    }

    let matchedSections = 0;
    const partVisibility = { jetski: false, cls: false };

    allSections.forEach((sec) => {
      let match = false;
      if (sec.id === "jetski-glossary") {
        match = jetskiGlossaryMatches > 0 || (sec.dataset.searchable || "").includes(q);
      } else if (sec.id === "cls-glossary") {
        match = clsGlossaryMatches > 0 || (sec.dataset.searchable || "").includes(q);
      } else {
        const text = `${sec.dataset.searchable || ""} ${sec.textContent || ""}`.toLowerCase();
        match = text.includes(q);
      }
      sec.classList.toggle("hidden", !match);
      if (match) {
        matchedSections += 1;
        if (sec.dataset.part && sec.dataset.part in partVisibility) {
          partVisibility[sec.dataset.part] = true;
        }
      }
    });

    partHeaders.forEach((hdr) => {
      const key = hdr.dataset.partHeader;
      hdr.classList.toggle("hidden", !partVisibility[key]);
    });

    searchStatus.classList.remove("hidden");
    searchStatus.textContent = matchedSections > 0
      ? `Showing ${matchedSections} matching guide sections for "${searchInput.value.trim()}". Clear search to restore all 10 sections.`
      : `No guide sections match "${searchInput.value.trim()}". Try searching for Project, Skill, GSS, Course Map, or /plan.`;
  }

  searchInput.addEventListener("input", applySearch);
  searchClear.addEventListener("click", () => {
    searchInput.value = "";
    applySearch();
    searchInput.focus();
  });

  // Theme toggle synced with CLS ID Hub
  themeBtn.addEventListener("click", () => {
    const nextDark = !document.documentElement.classList.contains("dark-mode");
    document.documentElement.classList.toggle("dark-mode", nextDark);
    try {
      window.localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
    } catch (_) {
      // Ignore storage errors
    }
  });

  // Scroll-spy for left Contents navigation
  const tocLinks = Array.from(document.querySelectorAll(".jg-toc-link"));
  const sections = tocLinks
    .map((link) => {
      const id = link.getAttribute("href").replace(/^#/, "");
      return { link, el: document.getElementById(id) };
    })
    .filter((entry) => entry.el);

  function updateActiveToc() {
    let current = sections[0];
    const offset = 110;
    for (const entry of sections) {
      if (entry.el.classList.contains("hidden")) continue;
      const rect = entry.el.getBoundingClientRect();
      if (rect.top <= offset) {
        current = entry;
      }
    }
    tocLinks.forEach((l) => l.classList.remove("is-active"));
    if (current) {
      current.link.classList.add("is-active");
    }
  }

  window.addEventListener("scroll", updateActiveToc, { passive: true });

  // Initial render
  renderGlossaryEntries(jetskiGlossaryList, JETSKI_GLOSSARY_TERMS, "");
  renderGlossaryEntries(clsGlossaryList, CLS_GLOSSARY_TERMS, "");
  renderCategories();
  renderRecommendation();
  loadCategories();
})();
