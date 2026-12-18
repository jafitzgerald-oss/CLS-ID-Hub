---
name: cls-lesson-authoring-gate
description: >-
  Pre-publish quality gate for authoring or editing Google Cloud training
  lessons, worked examples, inline knowledge checks, and quizzes. Prevents
  misplaced assessments, premature concepts, weak MCQ distractors, answer-key
  patterns, and worked-example math or logic contradictions before pushing
  edits. Use whenever drafting or revising lesson prose, scenarios, tables,
  knowledge checks, or final quiz items; pair with cls-master-style-guide for
  CLS style rules and cls-id-pedagogical-review for cold-read audits.
---

# CLS Lesson and Assessment Authoring Gate

Run this five-part quality gate **before** committing or suggesting any new lesson content, worked example, inline knowledge check, or graded quiz item.

## 1. Placement and Scaffolding Order Gate

- **Place formative checks directly after the taught concept:** Insert every inline knowledge check immediately after the subsection that teaches its target ELO, never nested inside an unrelated later section.
- **Zero premature concepts:** Verify that every technical term, product, or failure mode appearing in a question stem, correct option, distractor, or Pro tip has already been introduced earlier in that same standalone lesson.
- **Course-level first-mention expansions only:** Define Google Cloud product names (such as `Customer Experience Agent Studio (CX Agent Studio)`) and non-elementary domain acronyms (`SAIF`, `RAG`, `MCP`, `A2A`, `ADK`, `OIDC`, `SCRAPI`, `IDOR`) **once on their first appearance in the course** (usually in the Course introduction, or on first prose appearance in the earliest lesson where a lesson-specific term appears). After that single course-level definition, use only the short form across all remaining lessons and the Course summary. Never re-expand already-defined terms in later lessons, and never expand elementary skip-list acronyms (`IAM`, `LLM`, `API`, `HTTP`, `JSON`, `SQL`, `VPC`). Still briefly introduce recurring scenario entities (such as Cymbal Direct) where needed for cold-read clarity.
- **Define product controls functionally:** Whenever naming a Google Cloud product (such as Model Armor or Sensitive Data Protection), include a brief clause stating what it inspects or enforces.
- **Purposeful topic transitions:** Bridge consecutive sections or interactive components with 1-2 short transition sentences when a topic shifts; leave existing smooth transitions untouched.

## 2. Assessment and Item-Writing Rigor Gate

- **Match the ELO's exact cognitive level and scope:**
  - Verify the question requires the exact verb in the target ELO (for example, `Distinguish` where an exposure arises or `Apply` policy rules, rather than recall `"Which problem is this?"`).
  - Never tie learning objectives to on-page widgets (`"in the comparison board"`, `"in the interactive tabs"`). Focus every objective on a durable, transferable job skill.
  - When a conceptual walkthrough lesson has no inline knowledge check, either add a brief inline check or align its learning objectives to comprehension-level CLS verbs (`Distinguish`, `Describe`, `Explain`, `Identify`) that match the lesson's instructional scope.
  - Verify the item set covers every dimension named in the ELO (for example, all 5 SAIF stages, not 4; all 4 inherent traits, not 1; both data-disclosure exits, not 1).
- **Eliminate test-taking cues in MCQs:**
  - Vary the correct option letter across consecutive questions (never default to `B` on every item).
  - Match option lengths, grammatical form, and technical specificity across the correct answer and all distractors so the longest or most detailed option does not give away the answer.
  - Write plausible domain misconceptions as distractors. Never use absurd or trivially false options (such as `"disable all logging"` or `"LLMs cannot read documents"`).
  - **Per-option misconception feedback:** Provide tailored feedback for every MCQ answer choice explaining why the correct option works and why each distractor reflects a misconception, rather than a single generic rationale.
- **Enforce matching-item rigor:**
  - Shuffle prompt order so correct answers never follow the exact left-to-right order of the category header (`1-2-3-4`).
  - When a scenario involves chained concepts (such as indirect prompt injection causing memory poisoning or exfiltration), state an explicit classification precedence rule upfront.
  - Apply key analytical terms (`entry point`, `cause`, `outcome`) identically across every answer rationale.

## 3. Worked-Example Math, Logic, and Continuity Gate

- **Verify all numbers against rule tables:** Cross-check every dollar figure, threshold, quantity, and policy outcome in narrative prose and confirmation prompts against the lesson's own rule table (for example, never describe an amount above the auto-allow cap as "routine," and never use a `Block`-tier action as an example `Require confirmation` prompt).
- **Verify explicit counts and labels:** Confirm that stated counts match the actual items (`"two groups"` describes two groups, `"five stages"` is numbered `1` to `5`, `"three agents"` names all three).
- **Check scenario identifier continuity:** Verify claim IDs, dealer IDs, product models, addresses, and part names remain identical from the opening scenario through the closing resolution.
- **Reconcile absolute claims across sections:** Before writing an unconditional claim (such as `"An agent can only take a rogue action by calling a tool"`), verify no later subsection contradicts it (such as XSS executing browser actions without agent tools).

## 4. Manuscript Structure and OneCLS Gate

- **Clean heading hierarchy, gerund-free titles, and interactive cues:** Never put a full multi-sentence question stem inside a heading (`###`); keep headings scannable, avoid `-ing` gerunds in titles and headings unless industry-standard, and place stems in body text. Maintain strict `H1 -> H2 -> H3 -> H4` nesting with no skipped levels, duplicate headings, or consecutive stacked headings without intervening text. Include an explicit, device-independent interaction cue before interactive components (for example, `"Select each tab to review..."`).
- **Verify numbered lists, parallelism, and formatted blocks:** In Google Docs XML, verify every multi-step walkthrough and numbered knowledge check shares a single `list-id` so items render `1, 2, 3...` rather than repeated `1.` items. Check all bulleted and inline lists for grammatical parallelism, omit periods on fragment bullets, and keep each cited line visibly separate when prose references lines by ordinal (`"the second line"`).
- **Visuals, alt-text reality check, and code formatting hygiene:** Open and visually inspect every actual image asset before authoring or approving alt text; never copy template `"Editorial ink"` descriptions onto full-color shaded illustrations, and verify paired `data-alt-without` and `data-alt-with` strings match both images. Keep image alt-text **under 125 characters**, keep illustrations free of embedded text, format UI element names in **bold**, remove outline letter prefixes (`a.`, `b.`, `c.`) from `h3` headings, link Google Cloud products to official docs on first body mention, and wrap SQL, code, and prompt snippets in `code formatting`.
- **Align intro and summary tense and milestones:** Use retrospective mastery phrasing in summaries (never pasted future-tense `"By the end of this course, you’ll be able to:"`) and align completion statements with any final graded quiz.
- **Preserve OneCLS reusability and CLS style:** Keep universal lessons free of hardcoded years (`2025`), sequence-dependent phrases (`"This time"`), hardcoded cross-lesson numbers (`"Lesson 2"`), individual Googler attributions (except explicitly verified SME Pro Tips required by `course_manifest.yaml`), Latinisms (`"via"`, `"e.g."`, `"i.e."`, `"etc."`), software-engineering colloquialisms, phrasal verbs, sensory/spatial cues, non-Google collective pronouns (`"we"`, `"us"`, `"our"`, `"Let's"`), inconsistent terminology, and em dashes.

## 5. Course Introduction and Course Summary Blueprint

When authoring or revising course-level orientation (`Course introduction`) and wrap-up (`Course summary`) pages, apply these clean, OneCLS-reusable patterns:

- **Course introduction structure:**
  - Open with a concise 2-paragraph Overview (problem hook, target audience, and course format/modality expectations).
  - Place collapsible **Course objectives** (`By the end of this course, you'll be able to:`) below the Overview (defining key course-wide products and domain acronyms intact on first mention here, then using only short forms in later lessons).
  - Follow with **Who this course is for** and **Prerequisites** (instead of a generic `To know before you begin` card), a **Scenario** section introducing the running company/story with a 2-column split illustration, and a **Course structure** overview (3 to 5 bold-lead items free of brittle sequence labels).
- **Course summary structure:**
  - Open with a before-to-after **mindset shift** that accurately matches completion status (if a graded final quiz follows the summary, state that learners have reviewed the core lessons and bridge into the quiz rather than congratulating full course completion prematurely).
  - Provide a concise topic recap free of hardcoded sequence labels (`"In the first section..."`) or brittle cross-course links.
  - Distill durable job-transfer takeaways into **2–3 imperative Core Principle cards** (each with a short action headline and 2–3 sentence explanation rendered visibly in accessible cards rather than hidden flip-card text).
  - Present a retrospective **What you can now do** list aligned 1-to-1 with the course TLOs, followed by a workflow-driven, catalog-agnostic **What’s next** section (graded quiz handoff, direct link to any practical job aid or self-assessment tool, and sequence-agnostic learning-path direction without naming brittle downstream course titles).
- **Audio and video callout hygiene:** When an intro or summary embeds an audio overview or closing video, use task-oriented, device-independent instructions (`Play this audio overview...`, `Select the media player...`, `open the transcript option...`) with zero sensory verbs (`Watch`, `Listen in`), spatial cues (`below`), host names, or idioms.
