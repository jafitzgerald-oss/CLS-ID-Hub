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
globalThis.window = globalThis;
print('has setInterval', typeof setInterval, 'performance', typeof performance);

// ---------- network hook
class FakeXHR { open() { this.opened = true; } send() { this.sent = true; } addEventListener(t, f) { if (t === 'loadend') this.le = f; } }
globalThis.XMLHttpRequest = FakeXHR;
const origOpen = FakeXHR.prototype.open, origSend = FakeXHR.prototype.send;
let resolveFetch; const origFetch = (u) => new Promise((r) => { resolveFetch = r; });
globalThis.fetch = origFetch;
globalThis.netBusy = 0; globalThis.netLastStart = -1e9; globalThis.netLastEnd = -1e9; globalThis.savePO = null; globalThis.saveStarts = []; globalThis.netOrig = {};
globalThis.veilEl = null; globalThis.reordering = false;
eval(['pnow', 'isSaveUrl', 'netStart', 'netEnd', 'hookNet', 'unhookNet', 'waitIdle', 'waitForSave', 'moveItemTo', 'isDragNode'].map(grab).join('\n') + ';Object.assign(globalThis,{pnow,isSaveUrl,netStart,netEnd,hookNet,unhookNet,waitIdle,waitForSave,moveItemTo,isDragNode});');
hookNet(); hookNet();
check('xhr wrapped', FakeXHR.prototype.open !== origOpen && FakeXHR.prototype.send !== origSend, true);
const x = new XMLHttpRequest(); x.open('POST', '/QwiklabsCreatorSuiteUi/data/batchexecute?rpcids=1'); x.send('body');
check('save xhr counted', [netBusy, x.opened, x.sent], [1, true, true]);
x.le(); x.le();
check('save xhr done (once)', netBusy, 0);
const y = new XMLHttpRequest(); y.open('POST', '/_/QwiklabsCreatorSuiteUi/jserror'); y.send();
check('jserror not counted', netBusy, 0);
const fp = fetch('/data/batchexecute'); check('save fetch counted', netBusy, 1);
resolveFetch('r');
fp.then((v) => { check('fetch result passed through', v, 'r'); check('save fetch done', netBusy, 0); });
unhookNet();
check('xhr restored', FakeXHR.prototype.open === origOpen && FakeXHR.prototype.send === origSend, true);
check('fetch restored', globalThis.fetch === origFetch, true);

// ---------- fake lesson: drops made while a save is in flight are ignored (like the real page)
function mkList(n) {
  const list = { arr: [], get children() { return this.arr; } };
  for (let i = 0; i < n; i++) {
    const it = { id: 'c' + i, isConnected: true, parentElement: list, classList: { contains: (c) => c === 'cdk-drag' }, hasAttribute: () => false,
      get previousElementSibling() { return list.arr[list.arr.indexOf(this) - 1] || null; }, get nextElementSibling() { return list.arr[list.arr.indexOf(this) + 1] || null; } };
    list.arr.push(it);
  }
  return list;
}
const log = [];
let pageMode = 'normal', drops = 0, ignored = 0;
globalThis.showVeil = (m, cb) => { log.push(['veil', m]); setTimeout(cb, 0); };
globalThis.setVeilText = (m) => log.push(['label', m]);
globalThis.hideVeil = (f) => { if (f) f(); };
globalThis.settleOn = (it) => log.push(['settle', it.id]);
globalThis.refreshAll = () => {};
globalThis.findHandle = () => ({});
globalThis.openModal = (o) => log.push(['modal', o.title, o.body[0]]);
globalThis.simulateDragSwap = (a, b, h, dir, done) => {
  setTimeout(() => {
    drops++;
    const busy = netBusy > 0;
    if (pageMode === 'dead' || busy) { ignored++; } else {
      const L = a.parentElement.arr; const i = L.indexOf(a), j = L.indexOf(b); L[i] = b; L[j] = a;
      setTimeout(() => { netStart(); setTimeout(netEnd, 500); }, 70);
    }
    setTimeout(done, 50);
  }, 100);
};
const loop = new GLib.MainLoop(null, false);
const list1 = mkList(8); const mover = list1.arr[6];
reordering = true; moveItemTo(mover, 1);
const t1 = Date.now();
const wait1 = setInterval(() => {
  if (reordering && Date.now() - t1 < 30000) return; clearInterval(wait1); setTimeout(after1, 400); }, 50);
function after1() {
  check('long move lands on target', list1.arr.indexOf(mover), 1);
  check('no drop hit a save in progress', ignored, 0);
  check('exactly 5 drops', drops, 5);
  check('progress labels', log.filter((l) => l[0] === 'label').map((l) => l[1]), [1, 2, 3, 4, 5].map((k) => 'Moving component\u2026 ' + k + ' of 5'));
  check('first cover text', log[0], ['veil', 'Moving component\u2026 1 of 5']);
  check('settled, no modal', [log.some((l) => l[0] === 'settle' && l[1] === 'c6'), log.some((l) => l[0] === 'modal')], [true, false]);
  check('reordering released', reordering, false);
  // page that ignores every drop -> stops after 3 failed tries with a modal
  log.length = 0; drops = 0; ignored = 0; pageMode = 'dead';
  const list2 = mkList(5); const m2 = list2.arr[4];
  reordering = true; moveItemTo(m2, 2);
  const t2 = Date.now();
  const wait2 = setInterval(() => {
    if (reordering && Date.now() - t2 < 30000) return; clearInterval(wait2);
    setTimeout(() => {
      check('dead page: 3 tries then stop', drops, 3);
      const md = log.find((l) => l[0] === 'modal');
      check('dead page: modal', md && [md[1], md[2]], ['Couldn\u2019t finish the move', 'The component is at position 5 of 5. You moved it to position 3.']);
      check('dead page: reordering released', reordering, false);
      // one-place move uses the plain label
      log.length = 0; pageMode = 'normal'; drops = 0;
      const list3 = mkList(3); const m3 = list3.arr[0];
      reordering = true; moveItemTo(m3, 1);
      const wait3 = setInterval(() => {
        if (reordering) return; clearInterval(wait3);
        check('one-place move', [list3.arr.indexOf(m3), log[0][1]], [1, 'Moving component\u2026']);
        print(fails ? 'FAILURES: ' + fails : 'ALL MOVE TESTS PASSED'); loop.quit();
      }, 50);
    }, 500);
  }, 50);
}
loop.run();
