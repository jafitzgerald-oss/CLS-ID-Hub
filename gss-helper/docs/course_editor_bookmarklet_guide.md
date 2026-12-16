# Course editor bookmarklet: Overview and training guide

> **Note:** This guide supports a short presentation and hands-on training. It explains what the course editor bookmarklet is, what it does, the problems it solves, and how to start using it.

## At a glance

| Question | Answer |
|---|---|
| **What** | A one-click browser bookmark that adds editing tools to the **Compose modules** step of the course editor. |
| **Who** | Anyone who builds or maintains courses in the course editor. |
| **Why** | It makes long lessons easier to navigate, reorder, and fill with content, and it warns you before content is lost. |
| **Setup** | No installation and no extension. You add one bookmark, then click it when you open a course. |

## What it is

A bookmarklet is a browser bookmark that runs a small script on the page you're viewing, instead of opening a website. When you click the course editor bookmarklet on the **Compose modules** step (step 3 of 4), it restyles the editor and adds new controls to it.

The bookmarklet works through the editor's own buttons, menus, and drag-and-drop. Everything it does is saved the same way as if you had done it by hand. Nothing is installed, and reloading the page removes it completely.

## The problems it solves

| Problem when you build a course | What the bookmarklet does |
|---|---|
| Long lessons are hard to work in. You scroll past other modules and lessons, and it's easy to lose your place. | **Focus mode** shows one lesson at a time. An **outline** lists every component in the lesson so that you can jump straight to it. |
| Moving a component means dragging a tall card across several screens. In large lessons, drags often land in the wrong place. | **Up and down arrows** move a component one place per click. You can also **drag an entry in the outline** to move a component any distance. Every move waits for the editor to save before the next step, so it lands exactly where you put it. |
| To add a component in the middle of a lesson, you add it at the end, then drag it up. | **Insert zones** between components let you add a component exactly where you want it. |
| Building a table cell by cell is slow, especially when the content is already in a Google Doc. | A **table size picker** creates a table at the right size, and **Insert from markdown** fills the whole table in one step. |
| Filling an accordion, tab group, or flipcard set means clicking between tabs and copying each title and body separately. | **Fill from markdown** in the Panels side panel creates the needed tabs and fills every panel or flipcard in one step. |
| Building a quiz means clicking between question tabs, copying stems and options, checking answer keys, and editing each rationale separately. | **Fill from markdown** in the Quiz side panel adjusts question tabs and answer options, checks the right answers, and fills stems, options, and custom rationales in one step. |
| Filling an image hotspots component means clicking between spot tabs and copying each title and description one at a time. | **Fill from markdown** in the Image hotspots side panel fills the reference title, alt text, and every spot's title and description in one step once you upload your image. |
| Text boxes hold 3,000 characters. If you paste more, the extra text is cut off without a warning. | A **character counter** turns amber at 90% and red at 100%. If a paste goes over the limit, a message tells you that text may be missing. |
| Code pasted into a text box loses its code formatting. | **Code paste** keeps code text in the editor's code style. |
| Empty lines are invisible, so stray blank lines end up in published content. | **Empty lines are highlighted**, so you can spot and remove them. |
| A new split row starts with two empty columns, and deleting a split row takes several steps. | **New split rows are filled with two Text components**, and one **Delete** button removes the whole row. |
| The page is visually busy, so it's hard to see which component you're working on. | **Cleaner component cards**, faded toolbars, and dimming of the components you aren't working on keep your attention on the current task. |

## What it does

### Navigate long lessons

*   **Focus mode:** Click the focus button on a lesson header to show only that lesson, in a clean, centered column. A bar at the top shows the module name, an editable lesson title, the lesson duration, a **Preview** button, previous and next lesson buttons, and an exit button.
*   **Outline:** A panel lists every component in the lesson, with an icon for its type and its first words of text. Click an entry to jump to that component. Drag an entry to move the component.
*   **Lesson switching:** Move to the previous or next lesson without leaving focus mode.
*   **Tidy expanding:** When you expand a module or lesson, the others collapse, so the page stays short.
*   **Soft focus:** The module or lesson you're working in stays at full strength, and the others dim.

### Reorder content reliably

*   **Arrow buttons** on every component, lesson, and module move it one place per click.
*   **Outline drag** moves a component any distance in one action. During the move, a cover shows progress, for example **Moving component… 5 of 17**.
*   **Save-aware moves:** Each step waits for the editor to finish saving before the next step starts. This makes moves reliable in large lessons, where moving too fast used to leave components in the wrong place.
*   **Clear outcome:** When a move finishes, the page scrolls to the component and highlights it briefly. If a move can't finish, a message tells you which position the component is in, instead of failing silently.

### Add content where you want it

*   **Insert zones:** Hover between two components to show a **+** line. Click it, then choose the component type. The new component appears in that spot.
*   **Add component** in the outline adds a component after the one you selected.
*   **Split rows** are filled with two Text components automatically.

### Build tables faster

*   **Table size picker:** When you add a table, choose its size, up to 4 columns and 8 rows plus a heading row. You can use the mouse or the arrow keys.
*   **Insert from markdown:** Click the markdown button on a table's toolbar, then paste a markdown table. The bookmarklet resizes the table and fills every cell, including bold, italic, links, and bulleted or numbered lists. It supports up to 6 columns and 30 rows.
*   **Checks before and after:** The markdown box flags common problems before you insert, such as a row split across lines. After filling, it checks every cell and lists any that didn't fill.

### Build panels from markdown

*   **Fill from markdown:** When you add a new **Panels** component, choose the panel type (**Accordions**, **Tabs**, or **Flipcards**), then click **Fill from markdown** next to **Add**.
*   **Heading-based sections:** Start an optional reference title with `#` (up to 30 characters), then start each panel with `##` (at least 2 panels). For accordions and tabs, `##` sets the panel title (up to 60 characters) and the lines after it set the body. For flipcards, `##` sets the card front and the lines after it set the card back.
*   **Rich body formatting:** Panel bodies support bold, italic, links, bulleted and numbered lists (indent 2 spaces to nest), `###` subheadings, inline `code`, fenced code blocks, and `<br>` line splits. Flipcard backs don't support lists, so the modal warns you and turns list items into plain lines.
*   **Verification before saving:** The bookmarklet adds any needed tabs, fills each panel, and reads every panel back to confirm that nothing was missed. You then review the result and click **Add** to save.

### Build quizzes from markdown

*   **Fill from markdown:** When you add a new **Quiz** component, choose the **Passing threshold** if needed, then click **Fill from markdown** next to **Add**.
*   **Question, answer, and rationale syntax:** Start an optional reference title with `#` (up to 30 characters), then start each question with `##` (pure numbering labels such as `## Question 1` or `## Q1` are skipped automatically when question text follows on the next line). List each answer with `- [x]` for correct answers and `- [ ]` for wrong answers. Add an optional custom rationale on the next line with `>` or `Rationale:`; omitting it keeps the platform default (`That's correct` or `Incorrect. Review the content to find the answer.`).
*   **Built-in validation:** The modal enforces the platform rules before filling (1–2 correct answers and at least 3 wrong answers per question), keeps plain-text characters such as `*` and backticks literal, and shows an amber warning if the selected passing threshold needs more questions (at least 2 for 50% and at least 4 for 75%).
*   **Auto-resize and verification:** The bookmarklet adds or removes question tabs and answer options to match your markdown, checks the correct boxes, fills every field, and reads every tab back to verify nothing was missed before you click **Add**.

### Build image hotspots from markdown

*   **Upload the image first:** When you add a new **Image hotspots** component, upload your image first. **Fill from markdown** starts disabled (with the tooltip **Upload an image first**) and enables automatically once the image appears.
*   **Spot syntax and limits:** Add an optional `# Reference title` (up to 30 characters) and optional `Alt:` or `Alt text:` line (up to 5,000 characters) at the top, then start each spot (1 or more) with `## Spot title` (up to 30 characters) followed by its description (up to 300 characters).
*   **Rich description formatting:** Spot descriptions support bold, italic, links, `###` subheadings, inline `code`, fenced code blocks, and `<br>` line splits. Because hotspot descriptions don't support lists, the modal warns you and turns list items into plain lines.
*   **Place pins and save:** The bookmarklet adds or removes spot tabs, fills the reference title, alt text, and every spot, verifies each tab, and returns to Spot 1. Click the image to place each spot's pin, then click **Add** to save.

### Protect your text

*   **Character counter:** Hidden until a text box reaches 90% of its 3,000-character limit, then amber, then red at the limit.
*   **Paste warnings:** If a paste goes over the limit, a message tells you how much text may have been cut off. A warning icon stays on the component until you fix it.
*   **Empty line highlights** and **code formatting on paste**.

### See your work clearly

*   Components appear as clean cards with consistent spacing.
*   Toolbars fade until you hover over or select a component.
*   Panel badges show whether a panels component is an accordion, tabs, or flipcards.
*   A clock icon shows each lesson's duration.
*   Images appear at half width in the editor so that long lessons are easier to scan. This doesn't change the published course.

## Why it's useful for course creators

*   **You save time on everyday tasks.** Reordering, inserting, and building tables, panels, quizzes, or image hotspots take one action instead of many, especially in long lessons.
*   **You make fewer mistakes.** Components land where you put them, structured components fill completely, and stray empty lines are visible.
*   **You don't lose content silently.** Every risky situation, such as a paste over the limit, a field that didn't fill, or a move that couldn't finish, shows a clear message.
*   **You keep your place.** Focus mode and the outline make a 20-component lesson as easy to work in as a short one.
*   **You can start immediately.** There's nothing to install or request. If anything looks wrong, reload the page and you're back to the standard editor.

## Get started

### Add the bookmarklet to your browser

1.  Copy the latest bookmarklet code: **[add link to the bookmarklet code here]**.
2.  In Chrome, open the bookmarks manager (**Ctrl+Shift+O**, or **Cmd+Option+B** on a Mac).
3.  Click the **More** menu, then click **Add new bookmark**.
4.  For **Name**, enter `Course editor tools`.
5.  For **URL**, paste the bookmarklet code. It starts with `javascript:`.
6.  Click **Save**. If the bookmarks bar is hidden, press **Ctrl+Shift+B** (or **Cmd+Shift+B**) to show it.

### Use it

1.  Open a course in the course editor and go to **Compose modules** (step 3 of 4).
2.  Click **Course editor tools** on your bookmarks bar.
3.  The editor restyles, and the new controls appear.

Click the bookmark again each time you reload the page or open another course. To update to a new version, replace the URL of the bookmark with the new code. You can check the active version in the browser Console or at the bottom of any **Fill from markdown** dialog (for example, `Course editor tools v30`).

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| **Esc** | Exit focus mode |
| **Alt+Shift+Up arrow** | Previous lesson (in focus mode) |
| **Alt+Shift+Down arrow** | Next lesson (in focus mode) |
| **Alt+Shift+O** | Show or hide the outline (in focus mode) |

## Training walkthrough

Use these exercises in a practice course. Each one takes 1 to 2 minutes.

1.  **Focus on a lesson.** Click the bookmarklet, then click the focus button on a lesson header. Use the outline to jump to a component. Press **Alt+Shift+Down arrow** to open the next lesson, then press **Esc** to exit.
2.  **Reorder components.** In focus mode, click the up arrow on a component. Then drag an entry in the outline several places and watch the progress count on the cover.
3.  **Insert in the middle.** Hover between two components, click the **+** line, and add a Text component.
4.  **Build a table from markdown.** Add a table with the size picker. Click the markdown button on the table toolbar, paste the sample, and click **Insert table**.

    ```markdown
    | Term | Definition |
    | --- | --- |
    | **Module** | A group of lessons |
    | **Lesson** | A group of components |
    ```

5.  **Check the paste warning.** Paste a long piece of text into a text box and watch the character counter. If the paste goes over the limit, read the message that appears.
6.  **Build panels from markdown.** Add a **Panels** component, keep **Accordions** selected, click **Fill from markdown**, paste the sample, and click **Fill panels**. Then click **Add**.

    ```markdown
    # Key concepts

    ## Pods
    A **Pod** is the smallest deployable unit.
    - Runs one or more containers
    - Shares networking and storage

    ## Deployments
    A *Deployment* keeps a set number of Pods running.
    ```

7.  **Build a quiz from markdown.** Add a **Quiz** component, click **Fill from markdown**, paste the sample, and click **Fill quiz**. Check both questions, then click **Add**.

    ```markdown
    # Module 1 quiz

    ## Which Google Cloud service runs stateless containers on demand?
    - [x] Cloud Run
      > Cloud Run executes stateless containers and scales to zero.
    - [ ] Compute Engine
    - [ ] Cloud Storage
    - [ ] Cloud DNS

    ## Question 2
    Which two statements describe Cloud Run?
    - [x] Scales automatically with traffic
    - [x] Supports custom container images
    - [ ] Requires managing OS patches
    - [ ] Only runs Python workloads
    - [ ] Cannot connect to VPC networks
    ```

8.  **Build image hotspots from markdown.** Add an **Image hotspots** component. Notice that **Fill from markdown** starts disabled until you upload an image. Upload a test image, click **Fill from markdown**, paste the sample, and click **Fill spots**. Click the image to place each spot's pin, then click **Add**.

    ```markdown
    # Architecture overview
    Alt: Diagram showing Cloud Run calling Cloud SQL.

    ## Cloud Run
    Runs **stateless containers** on demand with `gcloud run deploy`.

    ## Cloud SQL
    Managed relational database supporting *PostgreSQL* and *MySQL*.
    ```

## Convert a Google Docs table to markdown

Many course tables start in Google Docs. You can use Gemini in Docs to turn a table into markdown, then paste it into **Insert from markdown**.

1.  In the Google Doc, select the table.
2.  Use **Refine** with a custom prompt, and paste this prompt:

    ```markdown
    Rewrite the selected table as markdown table source text. Do not create a real table. Output only the markdown lines, nothing else.
    Rules:
    - Line 1: heading row. Line 2: | --- | for each column. Then one line per row.
    - Every line starts and ends with | and has the same number of cells as the heading row.
    - Never break a line inside a cell. Use <br> for line breaks.
    - Lists in a cell: - item<br>- item or 1. item<br>2. item
    - Bold **text**, italic *text*, links [text](https://full-address).
    - Write a literal | as \| and a literal * as \*.
    - No blank lines, no HTML except <br>, no backticks, no HTML codes like &amp;.
    - Keep the wording exactly. Max 6 columns and 30 rows.
    ```

3.  Choose **Insert below**. Check that every line starts and ends with `|`.
4.  Copy the lines, and paste them into **Insert from markdown** in the course editor.
5.  Delete the inserted lines from your Google Doc.

## Convert Google Docs text to panels markdown

You can also use Gemini in Google Docs to turn headings and paragraphs into markdown for **Fill from markdown** in a new Panels component.

1.  In the Google Doc, select the sections that will become your panels or flipcards.
2.  Choose **Refine**, enter the custom prompt shown after these steps, and choose **Insert below**.
3.  Check that each panel starts with `##`.
4.  In the course editor, add a new **Panels** component, choose **Accordions**, **Tabs**, or **Flipcards**, click **Fill from markdown**, and paste the lines.
5.  Delete the inserted lines from your Google Doc.

```markdown
Rewrite the selected text as raw markdown source text for course panels. Do not create formatted Docs headings or lists; output only literal markdown lines, nothing else.
Rules:
- Start each panel (minimum 2) with ## Panel title (max 60 characters). Optional # Reference title (max 30 characters) on line 1; never put plain text before the first ## line.
- Write each paragraph on one line.
- Lists: - item or 1. item (indent 2 spaces to nest). Subheadings: ### Heading.
- Bold **text**, italic *text*, inline `code`, links [text](https://full-address), code blocks between ``` lines.
- No HTML except <br>, and no HTML codes like &amp;.
- Keep the wording exactly. Max 3,000 characters per panel.
```

## Convert Google Docs quizzes to markdown

You can use Gemini in Google Docs to convert draft quiz questions into markdown for **Fill from markdown** in a new Quiz component.

1.  In the Google Doc, select the quiz questions, answers, and any rationales.
2.  Choose **Refine**, enter the custom prompt shown after these steps, and choose **Insert below**.
3.  Check that each question starts with `##`, correct answers use `- [x]`, and wrong answers use `- [ ]`.
4.  In the course editor, add a new **Quiz** component, set **Passing threshold** if needed, click **Fill from markdown**, and paste the lines.
5.  Delete the inserted lines from your Google Doc.

```markdown
Rewrite the selected quiz questions as raw markdown source text. Do not create formatted Docs headings, checkboxes, or blockquotes; output only literal markdown lines, nothing else.
Rules:
- Optional # Reference title (max 30 characters) on line 1; never put plain text before the first ## line.
- Start each question with ## Question text (put extra scenario lines below ## before the answers).
- List every answer on one line: - [x] for correct answers (1 or 2 per question) and - [ ] for wrong answers (at least 3 per question).
- If an answer has a custom rationale, put > Rationale text on the next line; omit > to use the default.
- Plain text only (no bold, italic, or HTML). Keep the wording exactly.
```

## Convert Google Docs text to image hotspots markdown

You can use Gemini in Google Docs to convert hotspot callout notes into markdown for **Fill from markdown** in a new Image hotspots component.

1.  In the Google Doc, select the hotspot titles, descriptions, and any image alt text.
2.  Choose **Refine**, enter the custom prompt shown after these steps, and choose **Insert below**.
3.  Check that each spot starts with `##` (30 characters max) and its description is 300 characters or fewer.
4.  In the course editor, add a new **Image hotspots** component, **upload your image first**, click **Fill from markdown**, and paste the lines.
5.  Click the image to place each spot's pin, then click **Add**.
6.  Delete the inserted lines from your Google Doc.

```markdown
Rewrite the selected text as raw markdown source text for image hotspots. Do not create formatted Docs headings or lists; output only literal markdown lines, nothing else.
Rules:
- Optional # Reference title (max 30 characters) and optional Alt: image description at the top; never put other text before the first ## line.
- Start each hotspot with ## Spot title (max 30 characters).
- Write each spot's description below its ## line (max 300 characters per spot). Write each paragraph on one line.
- Bold **text**, italic *text*, inline `code`, links [text](https://full-address), code blocks between ``` lines. No lists (write plain lines instead).
- No HTML except <br>, and no HTML codes like &amp;. Keep the wording exactly.
```

## Tips and limitations

*   **Moves take about 2 seconds per place**, because each step waits for the editor to save. A move of 17 places takes about 30 seconds. While the cover is showing, clicks are ignored.
*   **The bookmarklet works only on the Compose modules step.** It doesn't change other steps.
*   **Click it after every page reload.** Reloading removes it.
*   **Insert from markdown (tables)** supports bold, italic, links, and lists. Underline isn't supported, and code in table cells becomes plain text, because table cells don't have a code style.
*   **Fill from markdown (panels, quizzes, and image hotspots)** appears only when you add a **new** component, not when you click **Edit content** on an existing one.
    *   For **Panels**, choose **Accordions**, **Tabs**, or **Flipcards** before filling.
    *   For **Quizzes**, set **Passing threshold** before or after filling (each question requires 1–2 correct answers and at least 3 wrong answers).
    *   For **Image hotspots**, **upload your image first** so **Fill from markdown** enables, then click the image to place each spot's pin after filling.
*   **This is a productivity tool, not part of the official course editor.** If the course editor changes, some features might stop working until the bookmarklet is updated. Reload the page at any time to return to the standard editor.

## FAQ

**Does the bookmarklet change my course in ways I can't see?**
No. It works through the editor's own controls, and the editor saves every change in the usual way. The visual changes, such as half-width images and highlighted empty lines, appear only in your editor view.

**What happens if I reload the page in the middle of a move?**
The editor keeps the steps that it has already saved. Check the order of the lesson, then move the component again if needed.

**A move stopped with a message. What should I do?**
Wait a few seconds for the editor to finish saving, then move the component again from the position shown in the message.

**Some table cells, panels, questions, or spots didn't fill. Why?**
The message lists any items that need attention. Check those items and fill them manually, or run the markdown import again. Table issues are usually caused by a row split across lines. For Quizzes and Image hotspots, extra tabs are deleted automatically; for Panels, extra tabs are cleared because tabs can't be deleted inside the side panel (click **Cancel** and add a fresh Panels component to remove them).

**Why don't I see Fill from markdown when editing an existing Panels, Quiz, or Image hotspots component?**
**Fill from markdown** is enabled only when adding a new component so that existing saved content isn't overwritten by accident. To rebuild one from markdown, add a new component, fill it, click **Add**, and delete the old one.

**Do other people see my changes to the editor's appearance?**
No. The appearance changes exist only in your browser tab. Your course content is saved as normal, so collaborators see the content changes.
