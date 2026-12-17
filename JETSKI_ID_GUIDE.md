# Jetski Guide for Instructional Designers

Jetski is an AI assistant that helps you plan, write, review, and organize learning content. You don't need to be a software engineer to use it. Use this guide to understand how Jetski works, choose the right setup for your task, and copy ready-to-use prompts.

This guide separates **Jetski features and terms** (built into Google's Jetski app for every user) from **CLS tools, skills, and terms** (custom workflows and tools added by Cloud Learning Services).

> Open the interactive version of this guide (including the **Help me decide** tool and custom category editor) in CLS ID Hub at `http://127.0.0.1:8780/jetski-guide`.

---

## Part 1: Help me decide

Use the interactive **Help me decide** tool in CLS ID Hub (`http://127.0.0.1:8780/jetski-guide`) to select your starting point, publishing platform, and task category, paste your Google Drive folder link, and copy ready-to-use prompts. You can also add, edit, or delete categories directly in that tool.

### Task quick reference

#### Script writing
- **Recommended Jetski setup:** **No Project** for Google Drive scripts, or **Create Project** if you keep local Markdown drafts.
- **Built-in Jetski and Google Workspace skills:** `gdocs`, `gdrive`.
- **CLS custom skills:** `cls-master-style-guide`, `cls-lesson-authoring-gate`, `cls-id-pedagogical-review`, `lesson-researcher` (for Partner Learning Services).
- **Starter prompt:** `Read the Course Design Document in this Google Drive folder: [PASTE GOOGLE DRIVE FOLDER LINK]. Draft a lesson script for [LESSON TOPIC] using CLS writing guidelines and plain, direct language.`

#### Video production
- **Recommended Jetski setup:** **No Project** for Google Slides and Google Vids prep, or **Create Project** if you inspect exported MP4 files on your computer.
- **Built-in Jetski and Google Workspace skills:** `gslides`, `gdocs`, `gdrive`.
- **CLS custom skills:** `google-vids-animation-fix`, `cls-master-style-guide`.
- **Starter prompt:** `Review this Google Slides deck and lesson script in [PASTE GOOGLE DRIVE FOLDER LINK]. Use google-vids-animation-fix to check grouping, z-order, banner clearance, and speaker-note beats before converting to Google Vids.`

#### Slide production
- **Recommended Jetski setup:** **No Project** for decks in Google Drive, or **Create Project** if you generate local illustration files first.
- **Built-in Jetski and Google Workspace skills:** `gslides`, `gdrive`, `gdocs`.
- **CLS custom skills:** `cls-master-style-guide`, `google-illustrator`, `adk-illustrator`, `ink-illustrator`.
- **Starter prompt:** `Read the lesson script in [PASTE GOOGLE DRIVE FOLDER LINK] and create a Google Slides outline with Sentence case headings, concise bullets, and speaker notes that follow CLS writing guidelines.`

#### Webpage production
- **Recommended Jetski setup:** **Create Project** linked to your local GitHub repository for HTML5 lessons (Partner Learning Services), or **No Project** for drafting Google Skills Studio lesson blocks in Google Drive.
- **Built-in Jetski and Google Workspace skills:** `gdocs`, `gdrive`.
- **CLS custom skills (HTML5 on GitHub):** `course-builder`, `lesson-html-writer`, `lesson-editor`, `cls-lesson-authoring-gate`, `cls-master-style-guide`, `google-illustrator`, `preview-html-on-cloudtop`.
- **CLS custom skills (Google Skills Studio):** `cls-lesson-authoring-gate`, `cls-master-style-guide`, `cls-id-pedagogical-review`, `google-illustrator`.
- **Starter prompt:** `Build or update the lesson for [LESSON TOPIC] from [PASTE GOOGLE DRIVE FOLDER LINK]. Check that every sentence follows CLS style standards, every knowledge check matches a learning objective, and all components work cleanly.`

#### Course administration
- **Recommended Jetski setup:** **No Project** when all tracking files live in Google Drive, or **Create Project** if you also update a local manifest file.
- **Built-in Jetski and Google Workspace skills:** `gdrive`, `gsheets`, `gdocs`, `gmail`, `gchat`, `gcalendar`.
- **CLS custom skills:** `course-outliner`, `cls-master-style-guide`, `cls-lesson-authoring-gate`.
- **Starter prompt:** `Inspect this course Google Drive folder: [PASTE GOOGLE DRIVE FOLDER LINK]. List the Course Design Document, Course Map, lesson scripts, quiz, and Launch Announcement, and identify any missing or outdated items.`

#### Course deployment
- **Recommended Jetski setup:** **Create Project** in your local GitHub folder for HTML5 bundling and Cloud Run previews, or **No Project** for final Google Skills Studio Drive and Course Map checks.
- **Built-in Jetski and Google Workspace skills:** `gdrive`, `gsheets`, `gdocs`.
- **CLS custom skills (HTML5 on GitHub):** `course-bundler`, `preview-cloud-run-deployer`, `preview-html-on-cloudtop`, `cls-master-style-guide`.
- **CLS custom skills (Google Skills Studio):** `cls-master-style-guide`, `cls-id-pedagogical-review`.
- **Starter prompt:** `Run a final pre-publish check on [COURSE NAME] using [PASTE GOOGLE DRIVE FOLDER LINK]. Verify CLS style compliance, Course Map filenames, quiz answer keys, and working links before deployment.`

---

## Part 2: Jetski features and terms

Everything in this part is built into Jetski itself and works the same way for any Google user.

### Choose your setup: Projects, Workspaces, and No Project

Compare these 3 built-in Jetski choices to school folders:

- **No Project:** A clean notebook page with no local folder attached. Choose **No Project** when all your files live in Google Drive, Google Docs, Google Sheets, Google Slides, or other web tools.
- **Project:** A binder that groups your chats and a local folder on your computer together. Select **Create Project** when you work with local folders or local Git repositories outside `google3`.
- **Workspace:** The real folder of files on your computer or in a code repository. Inside Google's internal `google3` repository, Jetski calls this a **CitC Workspace**. For Android or Chromium repositories, Jetski calls it a **Cog Workspace**. A **Worktree** is a second copy of the same repository so 2 agents can edit files at the same time without clashing.

| Built-in choice | Best for | When to select it |
| :--- | :--- | :--- |
| **No Project** | Work that lives completely in Google Drive and Google Workspace | You only paste web links or Google Drive links and do not edit files on your computer |
| **Create Project** | Work that uses a local folder or local Git repository outside `google3` | You edit files saved on your computer and want related chats grouped together |
| **CitC Workspace** | Work inside Google's internal `google3` code repository | Your task requires editing files stored in Piper (`google3`) |

### How Jetski remembers your work

Jetski keeps your chats, review files, and temporary notes in 4 separate places:

- **Conversations:** Each chat records your messages, Jetski's replies, and every tool step. You can rewind to an earlier step, fork a chat to try a different idea, or run `/compact` to shorten a long chat.
- **Artifacts:** Reviewable files that Jetski creates for you, such as plans, checklists, summaries, and link cards. Artifacts stay outside your folders and repositories so they never clutter your files.
- **Brain and Scratch folders:** Jetski saves chat history and artifacts in your **Brain** folder (`~/.gemini/jetski/brain/`). Jetski stores temporary scripts and logs in a **Scratch** folder so your working folders stay clean.
- **Memory and `/learn`:** Turn on the **memory** plugin so Jetski remembers helpful context across chats. Type `/learn` after teaching Jetski a preference so it saves that lesson as a lasting rule or skill.

### Understand Rules, Skills, Plugins, Agents, and Connectors

Compare these 6 built-in Jetski customization blocks to everyday kitchen tools:

| Jetski feature | Everyday comparison | How it works |
| :--- | :--- | :--- |
| **Rules** | House rules on the fridge | Short guidelines that Jetski follows automatically in every chat. |
| **Skills** | Recipe cards in a box | Step-by-step instructions that Jetski opens only when your task needs them, keeping chats fast. |
| **Plugins** | A packed lunchbox | A single bundle that packages skills, rules, agents, and companion tools so you can turn them on or off with 1 switch. |
| **Custom Agents and Subagents** | Specialist teammates | Focused helpers with their own instructions and tool limits that run a job in the background and report back. |
| **Hooks** | An automatic checklist | Fast scripts that run automatically before or after a Jetski step (such as when a chat starts or before a command runs). |
| **MCP Servers and UI Sidecars** | Power adapters and companion screens | Connectors that link Jetski to external tools (**MCP Servers**), interactive tool widgets (**MCP Apps**), or companion web panels (**UI Sidecars**). |

### Helpful Jetski slash commands

Type `/` in the Jetski message box to run built-in shortcuts:

| Command | What it does | When to use it |
| :--- | :--- | :--- |
| `/plan` | Creates a clear step-by-step plan and waits for your approval | Before starting a multi-file update or complex rewrite |
| `/grill-me` | Asks focused questions to help you settle open choices | When a new task or document still has open design decisions |
| `/compact` | Summarizes a long conversation to free memory space | When a chat grows long and you want to continue in the same thread |
| `/btw` | Answers a quick side question without stopping the main task | When you want to check a term or rule mid-task |
| `/learn` | Saves a correction you gave Jetski as a lasting rule or skill | After teaching Jetski a preference you want every future chat to follow |
| `/schedule` | Sets a timer or repeating reminder inside the open chat | For short reminders while your chat stays open |
| `/automation` | Creates a background job that runs on a schedule even when chat is closed | For repeating daily or weekly summaries or checks |
| `/browser` | Connects a helper agent to your Chrome browser | When you want Jetski to inspect a live webpage or capture screenshots |

For large jobs that span many files at once, Jetski also includes **Workflows** (`/run-workflow`) for scripted multi-step checklists and **Swarms** (`/swarm`) for a small team of helper agents that divide big jobs and verify each other's work.

### Stay safe: Permissions, Sandbox, and Capsules

Jetski uses built-in safety guards so nothing changes without your knowledge:

- **Terminal Sandbox:** A fenced area for safe local commands. Commands inside the sandbox can only access your active folder and temporary files. Any command that connects to Google Drive, Google Docs, or the web asks for your approval first.
- **3 permission presets:** You can choose **Request Review** (safest default; prompts for actions outside the sandbox), **Auto** (approves safe reversible actions automatically and prompts for risky ones), or **Turbo** (runs most actions without prompts, but still blocks denied rules).
- **Capsules:** Ready-to-use cloud computers managed by Google so you can run Jetski without installing local tools. Your settings back up automatically when the capsule renews.

### Glossary of Jetski terms

Every term in this glossary is a built-in Jetski feature or concept.

- **Artifact:** A reviewable file (such as a plan, summary, or link card) saved outside your working folder.
- **Brain folder:** The folder on your machine (`~/.gemini/jetski/brain/`) where Jetski saves chat history and artifacts.
- **Capsule:** A ready-to-use cloud computer managed by Google for running Jetski without local setup.
- **Conversation:** A single Jetski chat session that stores your prompts, replies, and tool steps, with rewind and fork controls.
- **Custom Agent (Subagent):** A specialist helper with its own instructions and tools that completes a focused task and reports results.
- **Hook:** A small script that runs automatically at a set moment in a Jetski chat.
- **MCP App:** An interactive user interface returned directly by an MCP tool inside Jetski.
- **MCP Server:** A connector that lets Jetski use tools from another service or data source.
- **Memory:** A built-in plugin that helps Jetski remember helpful facts and preferences across chats.
- **No Project:** A standalone Jetski chat with no local folder attached.
- **Plugin:** A single toggleable package that bundles skills, rules, agents, and companion tools together.
- **Project:** A Jetski container that groups your chats and a local folder on your computer together.
- **Rule:** A short instruction that Jetski follows automatically in every chat.
- **Scratch folder:** A temporary folder inside your Brain folder where Jetski stores helper scripts and logs so your working folders stay clean.
- **Skill:** A step-by-step recipe card that Jetski loads only when a task calls for it.
- **Swarm:** An ad-hoc team of Jetski helper agents coordinating on a shared message board (`/swarm`).
- **Terminal Sandbox:** A fenced area that limits local commands to your active folder and temporary files.
- **UI Sidecar:** A companion web app that runs beside Jetski inside a panel or tab.
- **Workflow:** A scripted Python checklist (`/run-workflow`) that runs multiple Jetski agent steps in parallel or in sequence.
- **Workspace:** The actual folder or repository checkout on your computer (such as a CitC Workspace in `google3`, a Cog Workspace, or a local Git folder).
- **Worktree:** A second copy of the same repository so 2 agents can edit files at the same time without overwriting each other's changes.

---

## Part 3: CLS tools, skills, and terms

Everything in this part is specific to Cloud Learning Services (CLS) instructional design workflows and custom tools installed on top of Jetski.

### Compare CLS course tools: Google Skills Studio versus HTML5 on GitHub

Instructional designers often build courses for 2 different publishing tools. The final build step differs, but the core development structure is the same.

- **Google Skills Studio (GSS):** Google Cloud's internal authoring tool, similar to Articulate Rise, with a smaller set of interactive blocks. You draft and review your content in Google Drive, then transfer approved text, images, and quiz items into Google Skills Studio.
- **HTML5 lessons on GitHub (Partner Learning Services):** Standalone interactive HTML webpages stored in a local GitHub repository (`Partner enablement github`). Jetski can edit the HTML files directly, synchronize them with your Google Doc, and preview them in CLS ID Hub.

Both CLS course formats share the same core development structure inside a project Google Drive folder:

- A **Google Drive folder** for the entire course project.
- A **Course Design Document** that defines your audience, objectives, and structure.
- **Lesson design scripts** for each module or lesson.
- A **Course Map** spreadsheet that tracks titles, asset types, and filenames.
- **Assessment and launch files**, such as a Course Quiz document and a Launch Announcement.

### CLS custom skills, subagent, and CLS ID Hub

Your team installs custom CLS skills, a review subagent, and CLS ID Hub on top of Jetski so Jetski follows CLS standards automatically.

| CLS addition | Type | What it does for instructional designers |
| :--- | :--- | :--- |
| `cls-master-style-guide` | CLS skill | Audits prose, titles, transcripts, and slides against all 9 CLS writing standards. |
| `cls-lesson-authoring-gate` | CLS skill | Checks lesson order, worked examples, knowledge checks, and quiz distractors before publishing. |
| `cls-id-pedagogical-review` | CLS skill | Runs a structured instructional design audit across all 7 pedagogical and accessibility principles. |
| `cls-peer-review` | CLS skill | Runs a 3-lens (Writing, Graphics/UX, Technical Accuracy) peer review for HTML5 courses and syncs findings to CLS ID Hub, Google Docs, or Google Sheets. |
| `cls-id-reviewer` | CLS subagent | Runs an unbiased cold-read review of a lesson in the background and returns a formatted issue list. |
| `google-vids-animation-fix` | CLS skill | Prepares Google Slides for Google Vids, builds timing cues, and audits exported MP4 videos. |
| `google-illustrator`, `adk-illustrator`, `ink-illustrator` | CLS skills | Create Google Cloud illustrations in approved CLS styles with zero embedded text. |
| `course-builder`, `course-outliner`, `lesson-researcher`, `lesson-html-writer`, `lesson-editor`, `course-bundler` | PLS course skills | Plan, research, write, edit in place, and package HTML5 lessons for Partner Learning Services. |
| `preview-html-on-cloudtop`, `preview-cloud-run-deployer` | PLS preview skills | Serve local HTML5 previews or deploy tagged Cloud Run preview links for reviewers. |
| `thread-length-check` | Personal skill | Creates a clean handoff note when a long Jetski conversation needs a fresh start. |
| **CLS ID Hub** | CLS companion app (UI Sidecar) | Local web app (`http://127.0.0.1:8780/`) for previewing HTML5 lessons, comparing Markdown and Google Docs side by side, tracking jobs, and browsing the Component Catalog. |

### Glossary of CLS terms

Every term in this glossary belongs to Cloud Learning Services (CLS) course development rather than Jetski itself.

- **CLS ID Hub:** The local companion web app for previewing HTML5 lessons, checking Google Doc sync, managing jobs, and browsing the Component Catalog.
- **CLS Master Style Guide:** The 9-part Cloud Learning Services writing standard covering inclusivity, plain language, capitalization, punctuation, brand voice, accessibility, learning objectives, reusability, and asset naming.
- **Component Catalog:** The visual reference library inside CLS ID Hub showing interactive course blocks and UI components.
- **Course Design Document:** The planning document in your Google Drive project folder that defines target audience, learning objectives, and course structure.
- **Course Map:** The Google Sheets file that tracks course metadata, module titles, asset types, and upload filenames.
- **Course Quiz:** The graded assessment document formatted for upload to the external learning platform.
- **Enabling Learning Objective (ELO):** A specific building-block skill or piece of knowledge needed to achieve a broader Terminal Learning Objective.
- **Google Skills Studio (GSS):** Google Cloud's internal authoring tool, similar to Articulate Rise, with a focused set of interactive lesson blocks.
- **Launch Announcement:** The internal communication document introducing a newly published course.
- **Lesson design script:** The draft document containing lesson prose, narration, visual cues, and knowledge checks before final build or recording.
- **Partner Learning Services (PLS):** The team and course workflow that publishes standalone interactive HTML5 lessons stored in GitHub.
- **Terminal Learning Objective (TLO):** A broad, measurable outcome describing what someone can do by the end of a course or module.
