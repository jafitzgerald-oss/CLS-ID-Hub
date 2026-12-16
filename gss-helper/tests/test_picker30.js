// Tests openTablePicker() keyboard/hover logic from bookmarklet_v21 with a fake DOM.
imports.gi.versions.GLib = '2.0';
const GLib = imports.gi.GLib;
const text = new TextDecoder().decode(GLib.file_get_contents('chk_v30.js')[1]);
function grab(name) {
  const a = text.indexOf('function ' + name + '(');
  let i = text.indexOf('{', a), d = 0;
  for (; i < text.length; i++) { if (text[i] === '{') d++; else if (text[i] === '}') { d--; if (!d) break; } }
  return text.slice(a, i + 1);
}
const mk = () => {
  const cls = new Set(); const kids = []; const ls = {};
  return { style: {}, kids, _cls: cls, offsetWidth: 150, offsetHeight: 260,
    set className(v) { cls.clear(); v.split(' ').filter(Boolean).forEach((c) => cls.add(c)); }, get className() { return [...cls].join(' '); },
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
    setAttribute() {}, appendChild(k) { kids.push(k); }, append(...k) { kids.push(...k); }, remove() { this.removed = true; },
    addEventListener(t, f) { ls[t] = f; }, fire(t, e) { ls[t](e); }, focus() {} };
};
let lastPicker = null;
globalThis.window = { innerWidth: 1600, innerHeight: 900 };
globalThis.document = { createElement: () => mk(), body: { appendChild(p) { lastPicker = p; } } };
eval('let tablePicker=null;' + grab('closeTablePicker') + grab('openTablePicker') + ';globalThis.openTablePicker=openTablePicker;globalThis.isOpen=()=>!!tablePicker;');
const key = (k) => ({ key: k, preventDefault() {}, stopPropagation() {} });
let fails = 0; const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; print((ok ? 'ok ' : 'FAIL ') + name + ' ' + JSON.stringify(got)); };

let picked = null;
openTablePicker({ left: 100, top: 100, width: 40, height: 20, bottom: 120 }, (c, r) => { picked = [c, r]; });
const p = lastPicker; const label = p.kids[2]; const grid = p.kids[1];
check('default label', label.textContent, '2 columns \u00d7 2 rows');
check('cells', grid.kids.length, 36);
['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown'].forEach((k) => p.fire('keydown', key(k)));
check('clamped label', label.textContent, '4 columns \u00d7 3 rows');
for (let i = 0; i < 9; i++) p.fire('keydown', key('ArrowUp'));
for (let i = 0; i < 9; i++) p.fire('keydown', key('ArrowLeft'));
check('min label', label.textContent, '1 column \u00d7 1 row');
check('highlighted (heading + 1 body)', grid.kids.filter((d) => d._cls.has('ql-on')).length, 2);
p.fire('keydown', key('Enter'));
check('enter picks', picked, [1, 1]);
check('closed after pick', isOpen(), false);

picked = null;
openTablePicker({ left: 100, top: 100, width: 40, height: 20, bottom: 120 }, (c, r) => { picked = [c, r]; });
const g2 = lastPicker.kids[1];
const cell = g2.kids.find((d) => d._x === 2 && d._y === 6);
cell.onmouseenter();
check('hover label', lastPicker.kids[2].textContent, '3 columns \u00d7 6 rows');
check('heading cells lit', g2.kids.filter((d) => d._y === 0 && d._cls.has('ql-on')).length, 3);
cell.onclick({ preventDefault() {}, stopPropagation() {} });
check('click picks', picked, [3, 6]);

picked = null;
openTablePicker({ left: 100, top: 100, width: 40, height: 20, bottom: 120 }, (c, r) => { picked = [c, r]; });
lastPicker.fire('keydown', key('Escape'));
check('esc cancels', [picked, isOpen()], [null, false]);
const head = lastPicker.kids[1].kids[0];
check('heading not clickable', head.onclick === undefined, true);
print(fails ? 'FAILURES: ' + fails : 'ALL PICKER TESTS PASSED');
