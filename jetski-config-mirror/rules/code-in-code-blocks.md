---
trigger: always_on
---

# Code always goes in a code block

Whenever you output code in a chat response (for example a script, a
configuration snippet, a command, or a `javascript:` bookmarklet), put it inside
a fenced Markdown code block with a language tag, such as ```` ```javascript ````.
Never paste code as plain text in the body of a response. This applies to long
one-line code too: a minified bookmarklet still goes in its own code block,
with nothing else on the same lines.
