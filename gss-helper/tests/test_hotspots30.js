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
let fails = 0;
const check = (n, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  print((ok ? 'ok ' : 'FAIL ') + n + (ok ? '' : ' got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)));
};

globalThis.mdCodeAttr = null;
globalThis.Event = class { constructor(t) { this.type = t; } };
globalThis.FocusEvent = class { constructor(t) { this.type = t; } };
let modals = [], veilMsgs = [];
globalThis.veilEl = null;
globalThis.showVeil = (m) => { veilMsgs.push(m); };
globalThis.setVeilText = (m) => { veilMsgs.push(m); };
globalThis.hideVeil = (cb) => { if (cb) cb(); };
globalThis.reduceMotion = () => true;
globalThis.openModal = (cfg) => { modals.push(cfg); };

let activeEdEl = null;
const mkDom = (tag) => ({
  tagName: tag, className: '', textContent: '', children: [],
  appendChild(c) { this.children.push(c); return c; },
});
globalThis.window = globalThis;
globalThis.window.getSelection = () => ({ removeAllRanges() {}, addRange() {} });
globalThis.document = {
  body: mkDom('body'),
  createElement: mkDom,
  createRange: () => ({ selectNodeContents() {} }),
  getElementById: () => null,
  execCommand(cmd, _, val) {
    if (!activeEdEl) return false;
    if (cmd === 'insertText') { activeEdEl._nativeEdits++; activeEdEl.textContent = val; return true; }
    if (cmd === 'delete') { activeEdEl._nativeEdits++; activeEdEl.textContent = ''; return true; }
    return false;
  },
};

const q = [];
let tid = 1;
const cleared = new Set();
globalThis.setTimeout = (fn) => { const id = tid++; q.push({ id, fn, repeat: false }); return id; };
globalThis.setInterval = (fn) => { const id = tid++; q.push({ id, fn, repeat: true }); return id; };
globalThis.clearInterval = (id) => { cleared.add(id); };
function drain(maxSteps) {
  let steps = 0;
  while (q.length && steps < (maxSteps || 5000)) {
    const t = q.shift();
    if (cleared.has(t.id)) continue;
    steps++;
    t.fn();
    if (t.repeat && !cleared.has(t.id)) q.push(t);
  }
  if (steps >= (maxSteps || 5000)) throw new Error('timer loop did not settle');
}

eval(['mdRuns', 'panelSpec', 'fmtN', 'sqTxt', 'setFormInput', 'fillRich', 'parseHotspotsMd', 'hotspotFormHasText', 'hotspotHasImage', 'setupHotspotsMd', 'fillHotspots'].map(grab).join('\n') +
  ';Object.assign(globalThis,{mdRuns,panelSpec,fmtN,sqTxt,setFormInput,fillRich,parseHotspotsMd,hotspotFormHasText,hotspotHasImage,setupHotspotsMd,fillHotspots});');

// ---------------- 1. Parser unit tests
const md1 = [
  '# **Cloud** architecture',
  'Alt: Diagram showing Cloud Run calling Cloud SQL and Pub/Sub.',
  '',
  '## **Cloud Run**',
  'Runs **stateless** containers with `gcloud run deploy`. See [docs](https://cloud.google.com/run).',
  '### Key trait',
  '```',
  'gcloud run deploy',
  '```',
  '',
  '## Cloud SQL',
  'Line one<br>Line two',
  '',
  '## Pub/Sub',
  '- Async messaging',
  '- Decouples services',
].join('\n');

const r1 = parseHotspotsMd(md1);
check('valid no err', r1.err, undefined);
check('ref stripped', r1.ref, 'Cloud architecture');
check('alt text', r1.alt, 'Diagram showing Cloud Run calling Cloud SQL and Pub/Sub.');
check('3 spots', r1.spots.length, 3);
check('spot 1 title stripped', r1.spots[0].title, 'Cloud Run');
const b0 = r1.spots[0].body;
check('spot 1 body text', b0.text.split('\n'), ['Runs stateless containers with gcloud run deploy. See docs.', 'Key trait', 'gcloud run deploy']);
const at = (s) => b0.text.indexOf(s);
check('spot 1 bold fmt', b0.fmts.some((f) => f[0] === at('stateless') && f[1] === 9 && f[2] === 'bold' && f[3] === true), true);
check('spot 1 inline code size', b0.fmts.some((f) => f[0] === at('gcloud run deploy.') && f[1] === 17 && f[2] === 'size' && f[3] === 'code'), true);
check('spot 1 link fmt', b0.fmts.some((f) => f[0] === at('docs') && f[2] === 'link' && f[3] === 'https://cloud.google.com/run'), true);
check('spot 1 header 3', b0.lines.some((l) => l[0] === at('Key trait') && l[1] === 'header' && l[2] === 3), true);
check('spot 1 code-block', b0.lines.some((l) => l[1] === 'code-block'), true);
check('spot 2 br split', r1.spots[1].body.text, 'Line one\nLine two');
check('spot 3 list flattened', [r1.spots[2].body.text, r1.spots[2].body.lines], ['Async messaging\nDecouples services', []]);
check('spot 3 list warning', r1.warns, ['Spot 3 has a list. Hotspot descriptions can\u2019t show lists, so the items will be plain lines.']);

// Order & Alt variants & 1-spot support
const rAltFirst = parseHotspotsMd('Alt text: Reversed order alt\n# My ref\n## Solo spot\nOnly one spot here.');
check('alt before ref ok', [rAltFirst.err, rAltFirst.ref, rAltFirst.alt, rAltFirst.spots.length], [undefined, 'My ref', 'Reversed order alt', 1]);
const rImgAlt = parseHotspotsMd('![Image alt syntax](arch.png)\n## Spot A\nBody A');
check('markdown image alt syntax ok', [rImgAlt.err, rImgAlt.alt, rImgAlt.spots.length], [undefined, 'Image alt syntax', 1]);
const rEmptyDesc = parseHotspotsMd('## Spot A\n');
check('empty desc warns not errors', [rEmptyDesc.err, rEmptyDesc.warns], [undefined, ['Spot 1 has no description.']]);
check('mdCodeAttr reset', globalThis.mdCodeAttr, null);

// Error cases
check('err no spots', parseHotspotsMd('# Ref only\nAlt: Just alt').err, 'No spots found. Start each spot with a ## heading.');
check('err text before ##', parseHotspotsMd('Stray text\n## A\nb').err.startsWith('Start each spot'), true);
check('err unclosed fence', parseHotspotsMd('## A\n```\ncode').err.startsWith('A code block isn'), true);
check('err long ref', parseHotspotsMd('# ' + 'r'.repeat(31) + '\n## A\nb').err, 'The reference title is 31 characters. The limit is 30.');
check('err long alt', parseHotspotsMd('Alt: ' + 'a'.repeat(5001) + '\n## A\nb').err, 'The alt text is 5,001 characters. The limit is 5,000.');
check('err empty heading', parseHotspotsMd('##\nBody').err, 'Spot 1 has an empty ## heading.');
check('err long spot title', parseHotspotsMd('## ' + 't'.repeat(31) + '\nBody').err, 'Spot 1 title is 31 characters. The limit is 30.');
check('err long spot desc', parseHotspotsMd('## A\n' + 'd'.repeat(301)).err, 'Spot 1 description is 301 characters. The limit is 300.');

// ---------------- 2. Fake Angular Hotspots editor for hotspotFormHasText & fillHotspots
function makeFakeHotspotEditor(initialSpots, opts) {
  opts = opts || {};
  let activeIdx = 0;
  const refInput = { value: '', focus() {}, dispatchEvent() {} };
  const altInput = { value: '', focus() {}, dispatchEvent() {} };
  const makeSpot = () => {
    const title = { value: '', focus() {}, dispatchEvent() {} };
    const fmts = [], lines = [];
    const edEl = {
      textContent: '', _nativeEdits: 0,
      focus() { activeEdEl = edEl; },
      closest(sel) { return sel === '.ql-container' ? ctn : null; },
    };
    const quill = {
      getText: () => edEl.textContent + '\n',
      getLength: () => edEl.textContent.length + 1,
      setText: (t) => { edEl.textContent = t; },
      removeFormat: () => { fmts.length = 0; lines.length = 0; },
      formatText: (a, b, c, d) => { fmts.push([a, b, c, d]); },
      formatLine: (a, b, c, d) => { lines.push([a, b, c, d]); },
    };
    const ctn = { __quill: quill };
    const he = {
      title, edEl, fmts, lines,
      querySelector(sel) {
        if (sel === 'input[formcontrolname=title]') return title;
        if (sel === '.ql-editor') return edEl;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'input[formcontrolname=title]') return [title];
        if (sel === '.ql-editor') return [edEl];
        return [];
      },
    };
    return he;
  };
  const spots = [];
  for (let i = 0; i < initialSpots; i++) spots.push(makeSpot());
  const delBtn = {
    classList: { contains: () => spots.length <= 1 },
    getAttribute(a) { return a === 'aria-disabled' ? String(spots.length <= 1) : null; },
    click() {
      if (spots.length <= 1) return;
      spots.splice(activeIdx, 1);
      if (activeIdx >= spots.length) activeIdx = spots.length - 1;
    },
  };
  const activeBody = {
    querySelector(sel) {
      if (sel === 'ql-hotspot-editor') return spots[activeIdx] || null;
      if (sel === 'a.delete-button') return delBtn;
      return null;
    },
  };
  return {
    isConnected: true, refInput, altInput, spots,
    getActiveIdx: () => activeIdx,
    querySelector(sel) {
      if (sel === 'input[formcontrolname=referenceTitle]') return refInput;
      if (sel === 'input[formcontrolname=imageAltText]') return altInput;
      if (sel === 'ql-hotspot-editor') return spots[activeIdx] || null;
      if (sel === '.mat-mdc-tab-body-active') return activeBody;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'ql-dynamic-tab-group [role=tab]') {
        const tabs = spots.map((_, idx) => ({
          textContent: 'Spot ' + (idx + 1),
          getAttribute(a) { return a === 'aria-selected' ? String(idx === activeIdx) : null; },
          click() {
            if (opts.dropSpot2 && activeIdx === 1 && idx !== 1) spots[1].edEl.textContent = '';
            activeIdx = idx;
          },
        }));
        tabs.push({
          textContent: '+',
          getAttribute() { return 'false'; },
          click() { spots.push(makeSpot()); activeIdx = spots.length - 1; },
        });
        return tabs;
      }
      return [];
    },
  };
}

// hotspotFormHasText checks
const edH = makeFakeHotspotEditor(2);
check('fresh hotspots form hasText=false', hotspotFormHasText(edH), false);
edH.altInput.value = 'Alt';
check('alt text triggers hasText=true', hotspotFormHasText(edH), true);
edH.altInput.value = '';
edH.spots[0].title.value = 'T';
check('spot title triggers hasText=true', hotspotFormHasText(edH), true);
edH.spots[0].title.value = '';
edH.spots[0].edEl.textContent = 'Body';
check('spot body triggers hasText=true', hotspotFormHasText(edH), true);

// Test A: 2 default tabs -> 3 spots with ref + alt + rich text
const edA = makeFakeHotspotEditor(2);
modals = [];
fillHotspots(edA, r1);
drain();
check('Test A no error modal', modals.length, 0);
check('Test A tabs expanded 2->3', edA.spots.length, 3);
check('Test A ends on Spot 1', edA.getActiveIdx(), 0);
check('Test A ref', edA.refInput.value, 'Cloud architecture');
check('Test A alt', edA.altInput.value, 'Diagram showing Cloud Run calling Cloud SQL and Pub/Sub.');
check('Test A spot 1 title', edA.spots[0].title.value, 'Cloud Run');
check('Test A spot 1 native edit used', edA.spots[0].edEl._nativeEdits > 0, true);
check('Test A spot 1 text', edA.spots[0].edEl.textContent, b0.text);
check('Test A spot 1 fmts applied', edA.spots[0].fmts.length, b0.fmts.length);
check('Test A spot 1 lines applied', edA.spots[0].lines.length, b0.lines.length);
check('Test A spot 3 title', edA.spots[2].title.value, 'Pub/Sub');

// Test B: 2 default tabs -> 1 spot (trims extra spot, leaves existing ref/alt untouched when omitted)
const edB = makeFakeHotspotEditor(2);
edB.refInput.value = 'Keep ref';
edB.altInput.value = 'Keep alt';
modals = [];
fillHotspots(edB, parseHotspotsMd('## Only spot\nShort description.'));
drain();
check('Test B no error modal', modals.length, 0);
check('Test B tabs trimmed 2->1', edB.spots.length, 1);
check('Test B ref kept when omitted', edB.refInput.value, 'Keep ref');
check('Test B alt kept when omitted', edB.altInput.value, 'Keep alt');
check('Test B spot 1 filled', [edB.spots[0].title.value, edB.spots[0].edEl.textContent], ['Only spot', 'Short description.']);

// Test C: Verification catches dropped text on Spot 2
const edC = makeFakeHotspotEditor(2, { dropSpot2: true });
modals = [];
fillHotspots(edC, r1);
drain();
check('Test C warning modal opened', modals.length, 1);
check('Test C modal title', modals[0].title, 'Some spots couldn\u2019t be filled');
check('Test C failed spot listed', modals[0].body[1].children.map((c) => c.textContent), ['Spot 2']);

// Test D: setupHotspotsMd disables button until img.hotspot-image exists, then enables it
let modalOpened = 0;
globalThis.openHotspotsMdModal = () => { modalOpened++; };
let hasImgFlag = false, upText = 'Add', btnRef = null;
const fakeUp = {
  get textContent() { return upText; },
  parentNode: {
    insertBefore(el) { btnRef = el; },
  },
};
const fakeEdForBtn = {
  isConnected: true,
  querySelector(sel) {
    if (sel === 'button.upsert-entity-button') return fakeUp;
    if (sel === '.ql-hmd-btn') return btnRef;
    if (sel === 'img.hotspot-image') return hasImgFlag ? {} : null;
    return null;
  },
};
globalThis.hotspotEditor = () => fakeEdForBtn;
const origCreate = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const el = origCreate(tag);
  el.attrs = {};
  el.setAttribute = (k, v) => { el.attrs[k] = v; };
  el.remove = () => { if (btnRef === el) btnRef = null; };
  return el;
};
setupHotspotsMd();
check('Test D button created before upload', !!btnRef, true);
check('Test D disabled before upload', btnRef.disabled, true);
check('Test D tooltip before upload', btnRef.title, 'Upload an image first');
btnRef.onclick({ preventDefault() {}, stopPropagation() {} });
check('Test D click ignored before upload', modalOpened, 0);
hasImgFlag = true;
setupHotspotsMd();
check('Test D enabled after upload', btnRef.disabled, false);
check('Test D tooltip after upload', btnRef.title, 'Fill these hotspots from markdown');
btnRef.onclick({ preventDefault() {}, stopPropagation() {} });
check('Test D click opens modal after upload', modalOpened, 1);
upText = 'Save';
setupHotspotsMd();
check('Test D removed in Edit mode', btnRef, null);

print(fails ? 'FAILURES: ' + fails : 'ALL HOTSPOTS TESTS PASSED');
if (fails) throw new Error('Hotspots tests failed: ' + fails);
