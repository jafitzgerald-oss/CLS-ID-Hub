imports.gi.versions.GLib = '2.0';
const GLib = imports.gi.GLib;
const text = new TextDecoder().decode(GLib.file_get_contents('chk_v30.js')[1]);
function grab(name) {
  const a = text.indexOf('function ' + name + '(');
  if (a < 0) throw new Error('missing ' + name);
  let i = text.indexOf('{', a), d = 0, q = null;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === '/' && /[(,=:!&|?{};]/.test(text[i - 1])) { i++; let cls = false; for (; i < text.length; i++) { const c = text[i]; if (c === '\\') { i++; continue; } if (c === '[') cls = true; else if (c === ']') cls = false; else if (c === '/' && !cls) break; } continue; }
    if (ch === '{') d++; else if (ch === '}') { d--; if (!d) break; }
  }
  return text.slice(a, i + 1);
}
let fails = 0; const check = (n, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; print((ok ? 'ok ' : 'FAIL ') + n + (ok ? '' : ' got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want))); };
globalThis.mdCodeAttr = null;
eval(['mdRuns', 'panelSpec', 'parsePanelsMd', 'fmtN', 'mdCellSpec'].map(grab).join('\n') + ';Object.assign(globalThis,{mdRuns,panelSpec,parsePanelsMd,fmtN,mdCellSpec});');

const md = [
  '# Kubernetes basics',
  '',
  '## What is a **Pod**?',
  'A Pod is the smallest unit. See [docs](https://kubernetes.io).',
  '- Runs one or more containers',
  '  - Shares a network',
  '1. First step',
  '### Key point',
  'Use `kubectl get pods` to list them.',
  '```',
  'kubectl get pods',
  '',
  'kubectl describe pod',
  '```',
  '## Deployments',
  'Line one<br>Line two',
].join('\n');
const r = parsePanelsMd(md, false);
check('no error', r.err, undefined);
check('ref', r.ref, 'Kubernetes basics');
check('2 panels', r.panels.length, 2);
check('title stripped', r.panels[0].title, 'What is a Pod?');
const b = r.panels[0].body;
check('body text', b.text.split('\n'), ['A Pod is the smallest unit. See docs.', 'Runs one or more containers', 'Shares a network', 'First step', 'Key point', 'Use kubectl get pods to list them.', 'kubectl get pods', '', 'kubectl describe pod']);
const at = (s) => b.text.indexOf(s);
check('link fmt', b.fmts.some((f) => f[0] === at('docs') && f[2] === 'link' && f[3] === 'https://kubernetes.io'), true);
check('inline code size', b.fmts.some((f) => f[0] === at('kubectl get pods to') && f[1] === 16 && f[2] === 'size' && f[3] === 'code'), true);
check('bullet line', b.lines.some((l) => l[0] === at('Runs') && l[1] === 'list' && l[2] === 'bullet'), true);
check('nested indent', b.lines.some((l) => l[0] === at('Shares') && l[1] === 'indent' && l[2] === 1), true);
check('ordered line', b.lines.some((l) => l[0] === at('First') && l[1] === 'list' && l[2] === 'ordered'), true);
check('header 3', b.lines.some((l) => l[0] === at('Key point') && l[1] === 'header' && l[2] === 3), true);
check('code-block lines', b.lines.filter((l) => l[1] === 'code-block').length, 3);
check('br split', r.panels[1].body.text, 'Line one\nLine two');
check('no warnings', r.warns, []);
check('one panel', parsePanelsMd('## Only\nBody', false).err, 'Found 1 panel. A Panels component needs at least 2.');
check('no panels', parsePanelsMd('Just text', false).err.startsWith('Start each panel'), true);
check('no headings at all', parsePanelsMd('# Ref only', false).err, 'No panels found. Start each panel with a ## heading.');
check('long title', parsePanelsMd('## ' + 'x'.repeat(61) + '\nb\n## B\nc', false).err, 'Panel 1 title is 61 characters. The limit is 60.');
check('long front ok for flipcards', parsePanelsMd('## ' + 'x'.repeat(61) + '\nb\n## B\nc', true).err, undefined);
check('long ref', parsePanelsMd('# ' + 'r'.repeat(31) + '\n## A\nb\n## B\nc', false).err, 'The reference title is 31 characters. The limit is 30.');
check('unclosed fence', parsePanelsMd('## A\n```\ncode\n## B\nc', false).err.startsWith('A code block isn'), true);
check('empty heading', parsePanelsMd('## A\nb\n##\nc', false).err, 'Panel 2 has an empty ## heading.');
check('long body', parsePanelsMd('## A\n' + 'y'.repeat(3001) + '\n## B\nc', false).err, 'Panel 1 body is 3,001 characters. The limit is 3,000.');
const f = parsePanelsMd('## **Term** one\n- back item\n- second\n## Term two\n', true);
check('flip warnings', f.warns, ['Card 1 back has a list. Flipcard backs can\u2019t show lists, so the items will be plain lines.', 'Card 2 has no back text.']);
check('flip back plain lines', [f.panels[0].body.text, f.panels[0].body.lines], ['back item\nsecond', []]);
check('flip front keeps bold', f.panels[0].titleSpec.fmts, [[0, 4, 'bold', true]]);
check('flag reset after panels', globalThis.mdCodeAttr, null);
check('table cells still drop code style', mdCellSpec('a `x` b').fmts, []);
check('ref with markdown stripped', parsePanelsMd('# **Ref**\n## A\nb\n## B\nc', false).ref, 'Ref');
check('star italic not a list', parsePanelsMd('## A\n*Note* text\n## B\nc', false).panels[0].body.lines, []);
print(fails ? 'FAILURES: ' + fails : 'ALL PANEL TESTS PASSED');
