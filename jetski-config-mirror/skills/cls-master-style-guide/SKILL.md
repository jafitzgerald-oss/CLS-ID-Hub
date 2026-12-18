---
name: cls-master-style-guide
description: >-
  Perform a single-pass comprehensive audit or edit of technical content and transcripts
  against all Google Cloud and Content Writing Standards (CLS): inclusivity, language/style,
  capitalization, punctuation, brand voice, accessibility, learning objectives, content
  reusability, and course/asset naming. Use when reviewing, auditing, rewriting, or polishing
  courses, slides, labs, docs, learning objectives, titles, or transcripts according to CLS rules.
---

# CLS Master Style Guide

Perform a single-pass comprehensive audit or edit of technical content against all Google Cloud and Content Writing Standards (CLS): inclusivity, language/style, capitalization, punctuation, brand voice, accessibility, learning objectives, content reusability, and course/asset naming.

## When to Use

- Performing a full editorial review or audit of draft content (courses, slides, labs, docs).
- Rewriting or polishing technical text in a single step without needing multiple separate checks.
- Verifying adherence to voice/tone, capitalization, punctuation, word usage, accessibility, and localization rules.

## Core Audit Workflow

When reviewing or editing text, evaluate it against all nine CLS standards in a single pass:

1. **Inclusivity and Representation**: Gender-neutral language, person-first phrasing, inclusive technical terms, avoiding ableism and stereotyping, appropriate demographic context, and topic boundaries.
2. **Language and Style**: Standard American English, simple translation-friendly vocabulary, phrasal verb replacement, preferred terms, and elimination of forbidden phrases.
3. **Capitalization Rules**: Title Case for main document, course, lab, and skill badge titles; Sentence case for module, lesson, and video titles; Hybrid Case for section headings; Sentence case for body text; initial caps for formal roles/proper nouns; and restricted ALL CAPS.
4. **Punctuation**: Internal placement of periods/commas in quotes, Oxford comma, proper semicolons/colons, correct hyphen/dash usage, slashes, forbidden em dashes, bullet list formatting, and ending punctuation rules.
5. **Brand Voice and Perspective**: Google Cloud brand voice (knowledgeable peer), direct address ("you"), present tense, paragraph structure, avoiding "the learner"/"the customer" and non-Google "we/us/our".
6. **Accessibility and Cognitive Load**: Readability, concise sentences, avoiding spatial/visual directional cues, conceptual UI references, and plain-text alternatives for media.
7. **Learning Objectives**: Measurable outcomes, standard CLS stems, classic six-level Bloom's taxonomy, approved CLS verbs, assessment-type alignment, TLO/ELO hierarchy, and single-lesson self-containment.
8. **Content Reusability and Audience-Agnostic Standards**: Universal vs. custom separation, standalone time- and sequence-agnostic lessons, version-agnostic official product names, internal-jargon bans, and modality length guardrails.
9. **Course, Skill Badge, and Asset Naming**: Character limits, imperative verbs, level-appropriate terminology, acronym/SEO handling, skill badge formula, and unique number-free asset titles.

---

## 1. Inclusivity and Representation

- **Stereotyping and Personas**: Avoid unintentional stereotyping based on gender, ethnicity, or socioeconomic status. Do not assign masculine personas exclusively to executive roles or feminine personas to entry-level positions. Avoid using masculine personas with Asian or South Asian names solely for developer or engineering roles.
- **Gender-Neutral Language**: Use gender-neutral pronouns such as "they." Avoid examples dependent on a gender binary (for example, prefer color differences over gender-specific purchasing trends).
- **Topic Boundaries**: Avoid violent imagery and geopolitical topics.
- **Demographic Context**: Include individuals with diverse careers, cultural contexts, and backgrounds. Assign demographic descriptors (such as ethnicity, gender, health condition, age, or socioeconomic status) only when strictly necessary to the context. Write with the perspective that any individual represented could read the text directly.
- **Person-First Language**: Place the person before the characteristic or condition (for example, "person with [disability]" or "person from [place]").
- **Ableism**: Avoid ableist terminology. Replace words such as "crazy" with "nonsensical," and "blind to" with "unaware of."
- **Inclusive Technical Terminology** (`go/dgc-word-list`):
  - Replace "whitelist" / "blacklist" with "allowlist" / "denylist," "blocklist," or "includelist" / "excludelist."
  - Replace "master" / "slave" with "primary" / "secondary," "leader" / "follower," or "controller" / "worker."
  - Replace violent or harsh action verbs such as "kill" or "terminate" (meaning stop) with "stop," "end," or "cancel."

## 2. Language and Style

- **Base Language**: Use Standard American English (SAE).
- **Clarity, Verbs, and Conciseness**:
  - **Imperative and Transitive Verbs**: Use imperative verbs for instructions and action steps ("Select a load balancer"). Use transitive verbs (`complete`, `display`, `execute`, `load`) with a direct object or passive construction ("Display the results," not "The results display").
  - **Single Strong Verbs and Unpacked Nouns**: Replace multi-word verb phrases (such as "make better") with single strong verbs ("improve"). Break up confusing noun stacks (such as "Key Systems Operations Data Scenarios") into clear phrases.
  - **Fewer Words**: Remove empty adverbs ("very likely"), filler praise ("the best possible"), and padding qualifiers ("concrete," "further").
  - **Articles, Contractions, and Consistent Terms**: Include articles (`a`, `an`, `the`) in sentences and headings, use natural contractions for a conversational tone, and keep one consistent term for each concept across a lesson or course.
- **No Latinisms (Global English)**: Do not use `"via"`, `"e.g."`, `"i.e."`, or `"etc."` Replace them with plain English (`"using"`, `"for example"`, `"that is"`, `"such as"`).
- **Simplicity and Translation**: Avoid slang, idioms, figures of speech, and phrasal verbs to ensure clear comprehension and ease of translation. Apply the following mandatory replacements:
  - Replace "add up to" with "equal" or "result in."
  - Replace "break down" with "divide," "analyze," or "stop working."
  - Replace "find out" with "discover" or "realize."
  - Replace "go back to" with "return to."
  - Replace "go over" with "review."
  - Replace "look for" with "seek" or "want."
  - Replace "show up" with "appear."
  - Replace "take out" with "remove."
  - Replace "come up with" with "develop."
- **Forbidden Phrases and Colloquialisms**: Do not use the following phrases, idioms, or software-engineering colloquialisms under any circumstances:
  - "Keep in mind," "Keep these ... takeaways in mind," "No way around this," "Keep an eye out for," "On the other hand," "In the long run," "On top of that," "In the end," "On paper"
  - "Pitfall" / "pitfalls" (use "mistake," "failure," or "common issue"), "wire" / "wire boundary" / "wired together" (use "network," "message," or "connect"), "chatty" (use "unnecessary" or "excessive"), "exposes every crack," "fishing for"
  - "Smoke test," "rule of thumb," "under the hood," "under real traffic" / "under traffic" (spatial metaphor: use "during real customer sessions" or "at production scale"), "out of the box," "from scratch," "hit the ground running" (use literal alternatives such as "connection test," "general guideline," or "configured correctly")
- **No Internal Component Jargon in Learner Prose**: Never refer to page widgets by internal catalog names such as "in the following board," "in the comparison board," "in the interactive tabs," or "walkthrough" when describing an activity to learners. Use plain learner-facing terms such as "comparison," "diagram," "steps," or "review."
- **Consistent Scenario Naming and Digits**: Keep one consistent role term across a course (for example, "customer" instead of mixing "shopper" and "customer"; use the full proper persona name such as "Cymbal Direct Concierge" for the scenario agent and "primary agent" or "customer-facing agent" for generic agents). Use digits (`3`, `4`, `6-digit`) instead of spelled-out numbers for counts and metrics in scannable copy and UI labels.
- **First-Mention Official Google Cloud Documentation Links**: Link every named Google Cloud product (such as CX Agent Studio, Cloud Run, BigQuery, Integration Connectors, Google Kubernetes Engine, Compute Engine, Agent Runtime, ADK, Gemini) to its official documentation page on its first mention in body text.
- **Plain-English Word Substitutions**:
  - `"able to"` -> `"can"`
  - `"a number of"` -> `"several"` or `"many"`
  - `"as"` / `"since"` (meaning because) -> `"because"`
  - `"as long as"` -> `"if"`
  - `"as well"` -> `"and"` or `"also"`
  - `"hit"` -> `"select"` (for interface elements) or `"press"` (for named keyboard keys)
  - `"impact"` (verb) -> `"affect"`
  - `"in order to"` -> `"to"`
  - `"like"` / `"wish (to)"` / `"would like (to)"` -> `"want (to)"`
  - `"likely"` (meaning probable) -> `"probable"` or `"probably"`
  - `"may"` -> `"can"` or `"might"`
  - `"once"` (meaning after) -> `"after"` or `"when"`
  - `"rather"` -> `"want"` or `"prefer to"`
  - `"utilize"` / `"utilization"` -> `"use"` (except when referring strictly to resource utilization)
  - `"vs."` -> `"versus"` (unless space is limited)
  - `"while"` (contrastive) -> `"but"` or `"although"`
  - **Conditional and Clarity Connectors**: Use `"if"` for a condition and `"whether"` for a choice between alternatives; include `"then"` in technical `"if...then"` conditionals for clarity; follow `"ensure"` with `"that"` unless it takes a direct noun phrase.
- **Preferred Terms, Tech Spelling, and Formatting** (`go/cls-course-names`):
  - **Foundations**, not Foundation; **Introduction**, not Introductions; **Multi-Cluster**, not Multi Cluster; **Operations**, not Operation; **Real Time** (noun phrase) and **Real-Time** (adjective preceding a noun), not Realtime or Real-time.
  - **Google Cloud Brand Naming**: Always write **Google Cloud** (never `"GCP"` or `"Google Cloud Platform"`). Lowercase generic terms: `cloud`, `internet`, `web`, `webpage`.
  - **One Word**: `backend`, `frontend`, `dataset`, `datastore`, `filename`, `prebuilt`, `pretrained`, `presubmit`, `timeframe`.
  - **Two Words**: `data center`, `data source`.
  - **Hyphenated**: `drop-down`, `on-premises`, `pre-existing`, `read-only`, `retrieval-augmented generation`.
  - **Noun vs. Verb/Adjective Pairs**: `login` (n.) / `log in` (v.) / `log in to` (never `"log into"`); `sign-in` (n.) / `sign in` (v.) / `sign in to` (never `"sign into"`); `setup` (n.) / `set up` (v.); `timeout` (n.) / `time out` (v.); `walkthrough` (n.) / `walk through` (v.); `end user` (n.) / `end-user` (adj.); `third party` (n.) / `third-party` (adj.).
  - **UI, Code, and Time Formatting**: Use `dialog` (not `"dialogue"`) for UI elements; place a space before AM/PM (`10 AM`); format UI element names in **bold** and SQL, code, and prompt snippets in `code formatting`.

## 3. Capitalization Rules

- **Main Document, Course, Lab, and Skill Badge Titles**: Use Title Case. Capitalize the first and last words, as well as all nouns, pronouns, verbs, adjectives, and adverbs. Lowercase articles, coordinating conjunctions, and prepositions under five letters unless they are the first or last word. Capitalize the second word after a hyphen in a compound modifier.
- **Module, Lesson, and Video Titles**: Use Sentence case (`go/cls-course-names`).
- **Section Headings (##, ###)**: Use Hybrid Case. Capitalize the first word of the heading, proper nouns, and the first word after a colon or semicolon. Use lowercase for all other words. Do not use Title Case for section headings.
- **Body Text**: Use Sentence case. Capitalize only the first word of a sentence, proper nouns, and the first word after a colon if it introduces a complete sentence.
- **General Usage**: Use initial capitalization only for proper nouns and formal role names. Limit ALL CAPS exclusively to trademarked names and industry-standard acronyms; flag any other use of ALL CAPS intended for emphasis.

## 4. Punctuation

- **Quotation Marks**: Place periods and commas inside closing quotation marks. Do not place periods after user-entered text unless the period is part of the verbatim text.
- **Commas**: Use the Oxford comma for series containing three or more items.
- **Semicolons**: Use semicolons to separate series items that contain internal commas, or to join two closely related independent clauses.
- **Colons**: Use colons to separate elements, introduce definitions, or introduce related thoughts.
- **Hyphens**: Use hyphens to join compound words ("low-cost solution") and number ranges ("1-5"). Do not use hyphens to separate clauses.
- **En Dashes**: Use en dashes to join complex compound words ("paper towel–lined plate") or to separate phrases in a title or heading that contains a colon.
- **Em Dashes**: Do not use em dashes under any circumstances. Writing using the em dash is strictly forbidden.
- **Forward Slashes**: Use forward slashes for pairs of alternatives ("allowlist/denylist") without spaces.
- **Lists and Bullet Points**:
  - **Lead-In Colons**: Use a colon when a complete sentence introduces a list. Keep colon usage consistent when fragment stems introduce lists.
  - **Representative Lists**: Never start a list with `"such as"` or `"including"` and end it with `"etc."`
  - **Capitalization and Ending Punctuation**: Capitalize the first word of every list item. End items with periods when they are complete sentences or complete an introductory phrase; omit periods on sentence fragments.
  - **Grammatical Parallelism**: Audit both bulleted and inline lists so every item shares the same grammatical structure (never mix noun phrases with complete sentences).
  - **Final Item ("And")**: In written content (courses, docs, slides, labs, and UI copy), do **not** start the final bullet or numbered item with "And." Reserve starting the final list item with "And" strictly for spoken video scripts and narration so that listeners hear when a spoken list is ending.
- **Ending Punctuation**: Do not end document titles or slide headings with a period. End learning objectives with a period.

## 5. Brand Voice and Perspective

- **Tone**: Maintain the Google Cloud brand voice (knowledgeable, approachable, friendly, respectful, optimistic, and patient). Sound like a technically knowledgeable peer talking to a colleague. Avoid stiff or condescending language, avoid associating fear or negative experiences with Google Cloud services, and pair any acknowledged challenge immediately with a constructive solution.
- **Structure and Perspective**: Speak directly to the learner using the second-person pronoun "you." Write in the present tense (reserve past or future tense for introductions and conclusions). Use paragraph format as the primary structure; reserve bulleted lists for essential itemization. Do not open a lesson with a rhetorical question learners cannot yet answer or with an unqualified broad generalization; lead with a clear, grounded statement of the engineering problem and goal.
- **Reference Rules**: Do not refer to the audience as "the learner" or "the customer," and avoid first-person "I" or "me" in learner-facing prose. Avoid collective pronouns such as "we," "us," "our," and "Let's" ("Let us") when referring to Google and the learner together. The only allowed `"we"` exception is in a spoken video script describing a shared view; when referring exclusively to Google, prefer "Google" or "Google Cloud" for clarity.

## 6. Accessibility and Cognitive Load

- **Readability**: Aim for concise sentences **under 40 words** for clarity, and flag overly long or complex sentences (**over 60 words**) that are hard for screen readers or learners with verbal differences to process. Omit unnecessary complex vocabulary, detailed digressions, and non-essential technical descriptions, preferring simpler alternatives without sacrificing technical accuracy.
- **Spatial and Visual Language**: Avoid directional language (such as "above," "below," "right-hand side") and metaphors dependent on visual or spatial cues.
- **Sensory Language**: Don't write instructions that assume the reader can see or hear. Replace sensory verbs with verbs that describe the task:
  - Replace "see" with "review," "explore," or "find" (for example, "Select a tab to review how each category works," not "Select a tab to see how each category works").
  - Replace "look," "look at," "spot," and "view" with "review," "examine," "identify," or "inspect," and replace "watch" with "play" or "review."
  - Replace visual UI verbs ("shows," "showed," "shown," "showing," "Show all," "Show the answer") with neutral alternatives ("presents," "illustrates," "lists," "appears," "Display all" / "Expand all," or a collapsible chevron toggle).
  - Replace "hear" and "listen to" with "play."
  - In headings, replace "See" with a task verb, such as "Explore" or "Review."
  - Sensory verbs are fine when they describe a system, not the reader (for example, "the model never sees the credential").
- **Device-Independent Verbs**: Use "select" instead of "click," "tap," or "press" for interface elements. Use "press" only for named keyboard keys.
- **Conceptual UI References**: Refer to UI areas conceptually rather than by visual appearance, location, or fragile button labels (for example, "Navigate to the project settings" instead of "Click the blue button in the upper left corner" or "Click Start to begin your project").
- **Interactive Cues**: Before interactive components, include an explicit, device-independent instruction explaining how to interact (for example, "Select each tab to review the steps").
- **Media and Alt-Text**: Do not embed essential text or words inside illustrations (when briefing visual designers, specify a simple flat illustration on a white background using Google Cloud core colors with zero embedded text). Provide plain-text alternatives for visual elements and write descriptive alt-text **under 125 characters**.

## 7. Learning Objectives (CLS Standards and Bloom's Taxonomy)

Based on `go/cls-learning-objectives` (*Learning Objectives Overview | Cloud Learning Services*):

### Core Rules
- **Purpose and Measurability**: Learning objectives identify each skill or piece of knowledge acquired upon completing a training and scope course content. Every learning objective must be **measurable** and **assessed in some way** (flag any objective with no mapped formative or summative assessment).
- **Stem and Format**: Always start every learning objective with an approved CLS verb completing the standard stem (`By the end of this training, you’ll be able to:`, `By the end of this course, you’ll be able to:`, or `By the end of this lesson, you’ll be able to:`). Measure one skill per objective, use second-person `"you"`, use Oxford commas, avoid phrasal/sensory verbs and em dashes, and end every learning objective with a period.

### Classic Six-Level Bloom's Taxonomy (Cognitive Domain)
Google Cloud CLS uses the **classic six-level Bloom's taxonomy** (Knowledge through Evaluation), **not** Revised Bloom's (Remember/Understand/Create):

| Level | Cognitive Domain | Approved CLS Verbs | What Could an Assessment Look Like? |
| :--- | :--- | :--- | :--- |
| **Level 1** | **Knowledge**: Recognize or remember facts, terms, basic concepts, or answers. | Define, Identify, Explore, Describe, Recognize, Explain, Recite, Memorize, Tell, Outline | Simple multiple choice emphasizing memorization of facts/info, matching. |
| **Level 2** | **Comprehension**: Demonstrate understanding by organizing, summarizing, translating, generalizing, describing, or stating main ideas. | Summarize, Interpret, Classify, Compare, Infer, Paraphrase, Relate, Extract, Cite, Convert | Multiple choice, matching. |
| **Level 3** | **Application**: Use acquired knowledge, facts, techniques, and rules to solve problems in new situations. | Solve, Change, Relate, Complete, Use, Teach, Articulate, Transfer, Sketch, Apply | Scenario-based questions, hands-on labs. |
| **Level 4** | **Analysis**: Break information into component parts, determine relationships, identify motives or causes, make inferences, and find evidence. | Contrast, Connect, Relate, Devise, Correlate, Illustrate, Distill *(source table: "Destill")*, Categorize, Take apart *(avoid: phrasal verb per Section 2)*, Distinguish | Long-form responses, matching, scenario-based questions. |
| **Level 5** | **Synthesis**: Build a structure or pattern from diverse elements; combine parts into a whole or new meaning. | Appraise, Categorize, Code, Design, Develop, Rearrange, Facilitate, Produce, Assess, Rank | Projects, reports, long-form responses. |
| **Level 6** | **Evaluation**: Present and defend opinions by making judgments about information, validity of ideas, or quality of work based on criteria. | Role play, Defend, Determine, Evaluate, Measure, Validate, Criticize, Transform, Configure | Projects, models, demonstrations, recreations. |

### Learning Objective Audit Checks
- **Strict Verb-to-Level Matching**: Verify every verb against the exact CLS table above. Watch for common misclassifications: `Assess` is **Level 5 (Synthesis)** (not Level 6 Evaluation); `Determine` and `Evaluate` are **Level 6 (Evaluation)**; `Categorize` appears in Levels 4 and 5; `Relate` appears in Levels 2, 3, and 4.
- **Avoid Phrasal Verbs Even When Listed**: Although `"Take apart"` appears in the source Level 4 column, prefer single-word alternatives (`Distinguish`, `Contrast`, `Categorize`) to comply with Section 2.
- **Assessment-Type Alignment**: Multiple choice, matching, and scenario-based questions validly assess **Levels 1-4**. Flag any **Level 5 (Synthesis)** or **Level 6 (Evaluation)** objective paired solely with multiple-choice items (Level 5 requires projects, reports, or long-form responses; Level 6 requires projects, models, demonstrations, or recreations).
- **TLO vs. ELO Hierarchy**:
  - **Terminal Learning Objectives (TLOs)** are broad statements describing overall goals at the end of a course, lesson, or unit. In a course, each module or lesson should correlate to a TLO.
  - **Enabling Learning Objectives (ELOs)** are specific building-block knowledge and skills needed to achieve the parent TLO. An ELO's Bloom's level should build toward, and not exceed, its parent TLO's cognitive level.
  - Every TLO and every ELO must map to at least one explicit formative or summative assessment item.
- **Reusability and Skills Alignment** (`go/CLScontent-reuse`):
  - **Self-Contained per Lesson**: Focus each lesson objective on a single task or concept taught completely within that lesson so a learner completing only that lesson still acquires the skill.
  - **Modality- and Audience-Agnostic**: Keep objectives universal; separate audience-specific tasks (for example, how to sell a product vs. how to use a product) into their own objective and custom lesson.
  - **1-to-1 Mapping for Skills Metadata**: Map objectives and assessments 1-to-1 to lessons and ensure objectives accurately reflect lesson content, since Google Skills Studio uses them to auto-generate competencies and skill facets.

## 8. Content Reusability and Audience-Agnostic Standards

Based on `go/CLScontent-reuse` (*OneCLS: Reusability Playbook*):

### Universal vs. Custom Content Separation
- **60/40 Reusability Target**: Design non-lab content to publish across multiple catalogs (Public, Partner, Internal) simultaneously. Aim for at least **60% universal** lessons (up to 100%) and at most **40% custom** lessons reserved strictly for audience-specific needs.
- **Isolate Custom-Only Assets**: Keep internal `go/` links, internal Drive links, confidential Google information, competitive sales content, and NDA Partner content strictly inside custom lessons (never in universal lessons).
- **Audience-Agnostic Assessments**: Keep multiple-choice assessments and knowledge checks generic and audience-agnostic. Place audience-specific scenarios inside custom lessons only.

### Standalone, Sequence- and Time-Agnostic Lessons
- **No Cross-Lesson or Temporal References**: Design every lesson, page, slide, and video to stand on its own. In universal content, avoid phrasing such as "As we mentioned in the last video," "As seen in the previous video," "Later in this course," "In the next lesson, you will learn," "Module 1," "Yesterday we learned," or specific years/dates in evergreen body text.
- **Generic Titles and Resource Pointers**: Use generic module/topic titles without numerals so lessons can be reshuffled across curricula. Do not name specific courses or link names inside a lesson; point learners generically to "the Course Resources section" or public documentation.
- **Self-Contained Case Studies**: A running scenario may span a course, but each lesson's part must be isolated to that lesson with its own beginning, middle, and end.
- **Knowledge Check in Every Lesson**: Include a knowledge check (short quiz, interactive activity, or flip cards) in every lesson.

### Audience-Agnostic Language, Product Naming, and Internal-Jargon Bans
- **Avoid Audience Labels in Universal Lessons**: Do not address or name a specific catalog audience (such as "your customer," "FSR," "Googlers," or deep Partner Advantage program mechanics).
- **Official, Version-Agnostic Product Names and Course-Level First Mention**: Use marketing-approved external names (`go/cloudproductnames`), write the full product name followed by its approved short name intact on its **first mention in the course** (typically in the Course introduction, for example `Customer Experience Agent Studio (CX Agent Studio)`, never split as `Customer Experience (CX) Agent Studio`), and use only the short name (`CX Agent Studio`) across all subsequent lessons and the Course summary. Apply the same course-level first-mention-only rule to domain acronyms (`MCP`, `A2A`, `ADK`, `RAG`, `OIDC`, `SCRAPI`, `IDOR`): define once at first course appearance, never re-expand in later lessons, never expand elementary skip-list acronyms (`IAM`, `LLM`, `API`, `HTTP`, `JSON`, `SQL`, `VPC`), avoid unapproved abbreviations (`CXAS`, `GCE`, `GCS`, `GAE` per `go/cloud-branding-list`), and omit version numbers (write "Gemini," not "Gemini 2.5") unless the training exclusively covers that version.
- **Mandatory Replacements for Internal Google Terms**:

| Category | Avoid in Universal / External Content | Use Instead |
| :--- | :--- | :--- |
| **Product Codenames** | Internal codenames (BigCluster, Argentum, Prometheus, Helix, Speckle) | Official marketing-approved names (`go/cloudproductnames`) |
| **Internal Systems** | Borg, Colossus, Cider, Critique, Ariane, Turbolaunch, Sawmill, Dremel, Plx | General equivalents ("internal infrastructure," "code review tools," "logging systems," "query engines") |
| **Org Structure** | PA, PG, EA, SPA, Org, Team Graph | "product team," "engineering team," "organization" |
| **Release Stages** | "Dogfood," "Fishfood," "Teamfood" | "preview," "private preview," "early access program," "testing phase" |
| **Draft Placeholders** | "TBD," "TBA" | Omit, or use "future release" / "information to be provided later" |
| **Internal Links** | Internal `go/` links | Public documentation on `cloud.google.com` or `developers.google.com` |
| **Data Classes** | CCC, GGCM, CDA (`go/cloud-data-classification`) | "customer data," "service data," "metadata" (per public terms) |

### Modality Length and Cognitive-Load Guardrails

| Modality | Target Length / Duration | Reusability Practice |
| :--- | :--- | :--- |
| **On-demand video** | `<= 5 minutes` (ILT video `<= 20 minutes`) | Split longer topics into chapter videos; omit "before/after" transitions. |
| **Fundamental text-only lesson** | `500-800 words` (~3-5 min reading) | Separate "What it is" (concepts) from "How we do it here" (context). |
| **Advanced text-only lesson** | `800-1,500 words` (~5-10 min reading) | Use progressive disclosure ("Read More" toggles or external doc links) to keep core content reusable. |
| **Individual text page** | `250-500 words` | Keep scannable with headers and bullets; use topic titles instead of "previous video" references. |
| **Interactive simulations** | `5-10 minutes` | Split into ~2-minute single-task micro-simulations. |
| **Audio / podcasts** | `10-15 minutes` | Keep evergreen body free of dates/course mentions; record intro/outro separately. |
| **ILT / VILT** | Chapters `60-90 minutes`; shift modality every `20 minutes` | Keep slides time- and sequence-agnostic; target one ELO per fundamental segment. |

- **Pacing and Topic Transitions**: Target roughly **140 words per minute** when estimating narration or timed lesson length. Bridge consecutive topics with 1-2 short transition sentences where needed, and leave smooth existing transitions unchanged.

## 9. Course, Skill Badge, and Asset Naming

Based on `go/cls-course-names` (*CLS Course and Asset Naming Guidelines*):

### Course Title Rules
- **Length Limits**: **60 characters is the hard maximum** across hosting platforms. Aim for **<= 55 characters** (ideally **< 40 characters** for mobile/search readability). Put additional SEO keywords in the course description rather than stuffing the title.
- **Imperative Verbs over Gerunds**: If a course title starts with a verb, use the imperative form ("Debug Apps on Google Kubernetes Engine," not "Debugging Apps..."). Use the `-ing` form only when it is industry-standard and avoids ambiguity ("Architecting with Google Kubernetes Engine," not "Architect with...").
- **Specificity and Word Order**: Pair `[Action or concept: job-relevant skill/knowledge]` with `[Context: product and/or audience]` (for example, "Create ML Models with BigQuery ML"). Lead with unique course or series information and place generic descriptors last ("Transformer Models and BERT Model: Lab Walkthrough," not "Walkthrough of...").
- **Level-Appropriate Naming**: Never include a mismatched level term (no "Introduction" or "Getting Started" in Intermediate or Advanced courses). Use **Fundamentals** for Introductory first-in-path courses; **Foundations** fits Introductory or Intermediate entry points to an Advanced topic (if Intermediate with prerequisites, add "This course presumes familiarity with the basics of [topic]." in the long description).
- **Acronyms and Branding**: Follow `go/cloud-branding-guidelines` and `go/cloud-branding-list`. Spell out product names when space allows; if an acronym is required to stay within 60 characters, include the full spelled-out name in the course or lab description for SEO.
- **Uniqueness, Consistency, and Series**: Confirm the title is unique (`go/drinkelixir`) and identical across platforms. For series/specializations, prefer `Series Name: Course Name` (or parallel grammatical order within 60 characters). For overlapping ILT and OD versions, reuse key signal phrases (`ILT: [Shared topic]` vs. `OD: [Shared topic]: [Course topic]`) and note overlap in the descriptions.

### Skill Badge Title Rules
- Follow the same **Title Case**, **< 55-character target / 60-character hard limit**, and imperative-verb rules (no `-ing` gerunds unless industry-standard).
- **Formula**: `Verb + Object + Preposition ("with"/"in") + Official Product Name` (for example, "Optimize Costs with Google Kubernetes Engine"). Prefer one active verb; connect two distinct verbs with "and" only when required (for example, "Develop and Secure APIs with Apigee X").

### Course Asset Titles (Modules, Lessons, Labs, and Videos)
- The 60-character cap does not apply; use **Title Case** for labs and **Sentence case** for modules, lessons, and videos.
- **Avoid Gerunds in All Titles and Headings**: Prefer imperative verbs or clean noun phrases over `-ing` gerunds across course, asset, and section headings ("Troubleshoot," not "Troubleshooting"), unless the `-ing` form is industry-standard and avoids ambiguity.
- **Unique and Substantive**: Every asset title must be unique within the course and reference its specific contents (never repeat generic "Module Introduction" or "Introduction").
- **Topic First, Descriptor After Colon**: Lead with the unique topic and put generic descriptors after a colon ("Attention Mechanism: Overview," not "Overview of Attention Mechanism"). Name intro and summary assets/videos `[Course or Module Name]: Introduction` or `: Summary`.
- **No Module Numbers**: Never embed module or lesson numbers ("Module 1," "Lesson 1") in asset titles, since numbering shifts across platforms.

---

## Transcript Rewrite and Editing Rule

When editing transcripts according to CLS standards:

- Perform a sentence-by-sentence line edit. Do not summarize, condense, or collapse detailed explanations into high-level overviews.
- Strip out spoken filler ("um," "you know," false starts), but maintain full contextual depth and explanation volume.
- Enforce CLS guidelines strictly on every sentence (replace phrasal verbs, eliminate idioms, apply correct punctuation without em dashes, and maintain second-person "you").
- Do not prioritize brevity over completeness when source material is provided.
