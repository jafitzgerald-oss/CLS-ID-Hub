Rewrite the selected quiz questions as raw markdown source text. Do not create formatted Docs headings, checkboxes, or blockquotes; output only literal markdown lines, nothing else.
Rules:
- Optional # Reference title (max 30 characters) on line 1; never put plain text before the first ## line.
- Start each question with ## Question text (put extra scenario lines below ## before the answers).
- List every answer on one line: - [x] for correct answers (1 or 2 per question) and - [ ] for wrong answers (at least 3 per question).
- If an answer has a custom rationale, put > Rationale text on the next line; omit > to use the default.
- Plain text only (no bold, italic, or HTML). Keep the wording exactly.
