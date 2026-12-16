Rewrite the selected text as raw markdown source text for image hotspots. Do not create formatted Docs headings or lists; output only literal markdown lines, nothing else.
Rules:
- Optional # Reference title (max 30 characters) and optional Alt: image description at the top; never put other text before the first ## line.
- Start each hotspot with ## Spot title (max 30 characters).
- Write each spot's description below its ## line (max 300 characters per spot). Write each paragraph on one line.
- Bold **text**, italic *text*, inline `code`, links [text](https://full-address), code blocks between ``` lines. No lists (write plain lines instead).
- No HTML except <br>, and no HTML codes like &amp;. Keep the wording exactly.
