// Simulates the page's table + mat-menu to test resizeTable() from bookmarklet_v21.
imports.gi.versions.GLib = '2.0';
const GLib = imports.gi.GLib;
const src = GLib.file_get_contents('chk_v30.js')[1];
const text = new TextDecoder().decode(src);
function grab(name) {
  const a = text.indexOf('function ' + name + '(');
  if (a < 0) throw new Error('missing ' + name);
  let i = text.indexOf('{', a), d = 0;
  for (; i < text.length; i++) { if (text[i] === '{') d++; else if (text[i] === '}') { d--; if (!d) break; } }
  return text.slice(a, i + 1);
}
// fake table
let C = 2, R = 2, openMenu = null, log = [];
const mkTrigger = () => ({ click() { openMenu = true; } });
const grid = {
  querySelectorAll(sel) {
    if (sel === 'tr.header-row>td.header-cell') return Array(C).fill(0);
    if (sel === 'tr.data-row') return Array.from({ length: R }, () => ({ querySelectorAll: () => Array.from({ length: C }, () => ({ querySelector: () => mkTrigger() })) }));
    return [];
  },
  querySelector(sel) { return { querySelectorAll: () => Array.from({ length: C }, () => ({ querySelector: () => mkTrigger() })) }; },
};
const host = { isConnected: true, querySelector: (s) => (s === 'table.table-grid' ? grid : null) };
const ops = {
  'add-column-right-option': () => C++, 'delete-column-option': () => C--,
  'add-row-below-option': () => R++, 'delete-row-option': () => R--,
};
let panelSeq = 0, stalePanel = { id: 'stale' };
globalThis.document = {
  documentElement: { classList: { add() {}, remove() {} } },
  querySelector() { return null; },
  querySelectorAll(sel) {
    if (sel === '.cdk-overlay-container .mat-mdc-menu-panel') return [stalePanel];
    const m = sel.match(/button\.(\S+)$/);
    if (!m || m[1] === 'main-action') return [];
    // a closing (stale) panel always lingers with the same option; it must never be clicked
    const stale = { closest: () => stalePanel, click() { log.push('STALE'); } };
    if (!openMenu) return [stale];
    const panel = { id: ++panelSeq };
    return [stale, { closest: () => panel, click() { openMenu = null; log.push(m[1]); setTimeout(ops[m[1]], 120); } }];
  },
};
globalThis.clickedDialogBtns = new WeakSet();
globalThis.showVeil = () => {}; globalThis.closeMatMenu = () => {};
eval(grab('tableCounts') + ';globalThis.tableCounts=tableCounts;');
eval(grab('waitTableChange') + ';globalThis.waitTableChange=waitTableChange;');
eval(grab('resizeTable') + ';globalThis.resizeTable=resizeTable;');

const loop = new GLib.MainLoop(null, false);
const cases = [[4, 8], [1, 1], [3, 5], [2, 2]];
let k = 0, fails = 0;
function next() {
  if (k >= cases.length) { print(fails ? 'FAILURES: ' + fails : 'ALL TABLE TESTS PASSED'); loop.quit(); return; }
  const [wc, wr] = cases[k++]; C = 2; R = 2; log = [];
  resizeTable(host, wc, wr, () => {
    const ok = C === wc && R === wr && !log.includes('STALE');
    if (!ok) fails++;
    print((ok ? 'ok ' : 'FAIL ') + wc + 'x' + wr + ' -> ' + C + 'x' + R + ' ops=' + log.length);
    next();
  });
}
next();
loop.run();
