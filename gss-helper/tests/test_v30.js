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

// ---------- markdown cell -> plain text + formats
globalThis.mdCodeAttr=null;eval(['mdRuns', 'mdCellSpec', 'mdSplitRow', 'parseMdTable'].map(grab).join('\n') + ';globalThis.T={mdCellSpec,parseMdTable};');
const S = T.mdCellSpec;
check('plain', S('Hello'), { text: 'Hello', fmts: [], lines: [] });
check('empty', S('   '), { text: '', fmts: [], lines: [] });
check('bold', S('a **b** c'), { text: 'a b c', fmts: [[2, 1, 'bold', true]], lines: [] });
check('bold underscores', S('__b__'), { text: 'b', fmts: [[0, 1, 'bold', true]], lines: [] });
check('italic star', S('x *i* y'), { text: 'x i y', fmts: [[2, 1, 'italic', true]], lines: [] });
check('italic underscore', S('_i_'), { text: 'i', fmts: [[0, 1, 'italic', true]], lines: [] });
check('snake_case untouched', S('my_var_name'), { text: 'my_var_name', fmts: [], lines: [] });
check('bold italic', S('***bi***'), { text: 'bi', fmts: [[0, 2, 'bold', true], [0, 2, 'italic', true]], lines: [] });
check('code -> plain, no backticks', S('Run `gcloud init` now'), { text: 'Run gcloud init now', fmts: [], lines: [] });
check('code keeps stars literal', S('`a*b*c`'), { text: 'a*b*c', fmts: [], lines: [] });
check('link', S('[Docs](https://cloud.google.com)'), { text: 'Docs', fmts: [[0, 4, 'link', 'https://cloud.google.com']], lines: [] });
check('bad link scheme -> text only', S('[x](javascript:alert(1))'), { text: 'x', fmts: [], lines: [] });
check('bold link', S('**[D](https://a.b)**'), { text: 'D', fmts: [[0, 1, 'bold', true], [0, 1, 'link', 'https://a.b']], lines: [] });
check('escaped star', S('2 \\* 3'), { text: '2 * 3', fmts: [], lines: [] });
check('lone star', S('5 * 3'), { text: '5 * 3', fmts: [], lines: [] });
check('br lines', S('a<br>b<br/>c'), { text: 'a\nb\nc', fmts: [], lines: [] });
check('bullets', S('- one<br>- **two**'), { text: 'one\ntwo', fmts: [[4, 3, 'bold', true]], lines: [[0, 'bullet'], [4, 'bullet']] });
check('star bullets', S('* one<br>* two'), { text: 'one\ntwo', fmts: [], lines: [[0, 'bullet'], [4, 'bullet']] });
check('numbered', S('Steps:<br>1. a<br>2) b'), { text: 'Steps:\na\nb', fmts: [], lines: [[7, 'ordered'], [9, 'ordered']] });
check('html tags left as text', S('<u>x</u>'), { text: '<u>x</u>', fmts: [], lines: [] });
const p = T.parseMdTable('| A | B |\n| --- | --- |\n| `x` | **y** |');
check('table parse', [p.cols, p.head, p.rows], [2, ['A', 'B'], [['`x`', '**y**']]]);

// ---------- fill: an app that only saves after a native edit, then keeps API formatting
globalThis.MouseEvent = class { constructor(t, o) { this.type = t; Object.assign(this, o); } };
globalThis.PointerEvent = globalThis.MouseEvent;
const saved = {}; let active = null; let focusedEd = null; const neverOpens = '2,1';
const editors = {};
function closeActive() { if (active && editors[active]) editors[active].close(); active = null; }
function mkEditor(key) {
  const st = { text: saved[key] ? saved[key].text : '', fmts: [], lines: [], dirty: false };
  const q = {
    getLength: () => st.text.length + 1,
    removeFormat: (i, n, src) => { if (src === 'user') { st.fmts = []; st.lines = []; } },
    formatText: (i, n, k, v, src) => { if (src === 'user') st.fmts.push([i, n, k, v]); },
    formatLine: (i, n, k, v, src) => { if (src === 'user') st.lines.push([i, v]); },
  };
  const ed = {
    get textContent() { return st.text.replace(/\n/g, ''); },
    focus() { focusedEd = ed; },
    closest: (sel) => (sel === '.ql-container' ? { __quill: q } : null),
    _native(t) { st.text = t; st.dirty = true; },
    close() { if (st.dirty) saved[key] = { text: st.text, fmts: st.fmts.slice(), lines: st.lines.slice() }; },
  };
  return ed;
}
function mkCell(r, c) {
  const key = r + ',' + c;
  const td = {
    focus() { td._focused = true; },
    scrollIntoView() {},
    dispatchEvent(ev) {
      if (ev.type === 'click' && ev.detail === 1 && td._focused && key !== neverOpens) setTimeout(() => { closeActive(); editors[key] = mkEditor(key); active = key; }, 120);
      return true;
    },
    querySelector(sel) {
      if (sel === '.ql-editor[contenteditable="true"]' || sel === '.ql-editor') return active === key ? editors[key] : null;
      if (sel === '.cell-html-content, .ql-editor' || sel === '.cell-html-content') return { textContent: saved[key] ? saved[key].text.replace(/\n/g, '') : '', getBoundingClientRect: td.getBoundingClientRect, dispatchEvent: (ev) => td.dispatchEvent(ev) };
      if (sel === '.cell-content') return td;
      return null;
    },
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 100, height: 20 }),
  };
  return td;
}
const cells = {}; for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) cells[r + ',' + c] = mkCell(r, c);
saved['2,0'] = { text: 'old text', fmts: [], lines: [] };
const host = { isConnected: true, querySelector(sel) { const m = sel.match(/data-row-index="(\d+)"\]\[data-column-index="(\d+)"/); return m ? cells[m[1] + ',' + m[2]] : null; } };
globalThis.window = globalThis;
globalThis.getSelection = () => ({ removeAllRanges() {}, addRange() {} });
globalThis.document = {
  activeElement: null,
  createRange: () => ({ selectNodeContents() {} }),
  execCommand: (cmd, ui, val) => { if (!focusedEd) return false; if (cmd === 'insertText') focusedEd._native(val); else if (cmd === 'delete') focusedEd._native(''); return true; },
};
globalThis.veilEl = { classList: { add() {}, remove() {} } };
eval(['fillEditor', 'realClick', 'cellTarget', 'normTxt', 'sqTxt', 'fillTableCells'].map(grab).join('') + ';globalThis.fill=fillTableCells;');
const loop = new GLib.MainLoop(null, false);
const plan = [
  { r: 0, c: 0, spec: S('Name') }, { r: 0, c: 1, spec: S('**Role**') },
  { r: 1, c: 0, spec: S('Run `ls`') }, { r: 1, c: 1, spec: S('- a<br>- [b](https://x.y)') },
  { r: 2, c: 0, spec: S('') }, { r: 2, c: 1, spec: S('c') },
];
fill(host, plan, (bad) => {
  closeActive();
  check('heading text saved', [saved['0,0'].text, saved['0,1'].text], ['Name', 'Role']);
  check('bold saved', saved['0,1'].fmts, [[0, 4, 'bold', true]]);
  check('code as plain text', saved['1,0'].text, 'Run ls');
  check('list + link saved', [saved['1,1'].text, saved['1,1'].lines, saved['1,1'].fmts], ['a\nb', [[0, 'bullet'], [2, 'bullet']], [[2, 1, 'link', 'https://x.y']]]);
  check('old text cleared', saved['2,0'].text, '');
  check('unopenable cell reported', bad.map((b) => b.r + ',' + b.c), ['2,1']);
  print(fails ? 'FAILURES: ' + fails : 'ALL V24 TESTS PASSED');
  loop.quit();
});
loop.run();
