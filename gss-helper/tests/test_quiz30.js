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

globalThis.QZ_OK_RAT = "That's correct";
globalThis.QZ_NO_RAT = 'Incorrect. Review the content to find the answer.';
globalThis.Event = class { constructor(t) { this.type = t; } };
globalThis.FocusEvent = class { constructor(t) { this.type = t; } };
let modals = [], veilMsgs = [];
globalThis.veilEl = null;
globalThis.showVeil = (m) => { veilMsgs.push(m); };
globalThis.setVeilText = (m) => { veilMsgs.push(m); };
globalThis.hideVeil = (cb) => { if (cb) cb(); };
globalThis.reduceMotion = () => true;
globalThis.openModal = (cfg) => { modals.push(cfg); };
const mkDom = (tag) => ({
  tagName: tag, className: '', textContent: '', children: [],
  appendChild(c) { this.children.push(c); return c; },
});
globalThis.document = {
  body: mkDom('body'),
  createElement: mkDom,
  getElementById: () => null,
};
// Run timers synchronously in queue order so async fillQuiz completes deterministically under gjs.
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

eval(['parseQuizMd', 'quizFormHasText', 'setFormInput', 'fillQuiz'].map(grab).join('\n') +
  ';Object.assign(globalThis,{parseQuizMd,quizFormHasText,setFormInput,fillQuiz});');

// ---------------- 1. Parser unit tests
const md1 = [
  '# Cloud Run basics',
  '',
  '## Which service runs stateless containers with `*.yaml`?',
  '- [x] Cloud Run',
  '  > Cloud Run runs containers on demand.',
  '  > It scales to zero.',
  '- [ ] Compute Engine',
  '  Rationale: Runs VMs, not serverless containers.',
  '- [ ] Cloud Storage',
  '- [ ] Cloud DNS',
  '',
  '## Question 2',
  'Your team runs **microservices** and needs two features.',
  '',
  'Which two statements are true?',
  '* [X] Supports `SELECT * FROM` style code',
  '  > Rationale: Auto-stripped prefix.',
  '+ [x] Scales automatically',
  '- [ ] Requires managing *OS* patches',
  '  - Rationale: Bullet rationale supported.',
  '- [] Limited to 1 CPU',
  '- [ ] Only runs Java',
].join('\n');

const r1 = parseQuizMd(md1, '50%');
check('valid no err', r1.err, undefined);
check('ref title', r1.ref, 'Cloud Run basics');
check('2 questions', r1.qs.length, 2);
check('totalOpts 9', r1.totalOpts, 9);
check('customRats 4', r1.customRats, 4);
check('warns empty for 50% with 2q', r1.warns, []);
check('Q1 stem literal', r1.qs[0].stem, 'Which service runs stateless containers with `*.yaml`?');
check('Q1 multi-line > rat', r1.qs[0].opts[0].rat, 'Cloud Run runs containers on demand.\nIt scales to zero.');
check('Q1 Rationale: rat', r1.qs[0].opts[1].rat, 'Runs VMs, not serverless containers.');
check('Q1 omitted rat is null', r1.qs[0].opts[2].rat, null);
check('Q2 label stripped + paragraph preserved', r1.qs[1].stem, 'Your team runs **microservices** and needs two features.\n\nWhich two statements are true?');
check('Q2 literal option text', r1.qs[1].opts[0].text, 'Supports `SELECT * FROM` style code');
check('Q2 > Rationale: prefix stripped', r1.qs[1].opts[0].rat, 'Auto-stripped prefix.');
check('Q2 + [x] checked', r1.qs[1].opts[1].ok, true);
check('Q2 - Rationale: supported', r1.qs[1].opts[2].rat, 'Bullet rationale supported.');
check('Q2 [] unchecked', r1.qs[1].opts[3].ok, false);

// Heading label edge cases
const rLblOnly = parseQuizMd('## Question 1\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', 'Not required');
check('label without body kept as stem', rLblOnly.qs[0].stem, 'Question 1');
const rPrefixed = parseQuizMd('## Q1: Real question?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', 'Not required');
check('Q1: with text kept', rPrefixed.qs[0].stem, 'Q1: Real question?');
const rEmptyH2 = parseQuizMd('##\nStem on next line?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', 'Not required');
check('bare ## with body ok', rEmptyH2.qs[0].stem, 'Stem on next line?');
const rStemAppend = parseQuizMd('## Context line\nActual question?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', 'Not required');
check('non-label ## + body joined', rStemAppend.qs[0].stem, 'Context line\nActual question?');

// Threshold warnings
check('50% with 1q warns', parseQuizMd('## Q?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '50%').warns, ['Passing threshold is set to 50%, which needs at least 2 questions.']);
check('75% with 3q warns', parseQuizMd('## Q1?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D\n## Q2?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D\n## Q3?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '75%').warns, ['Passing threshold is set to 75%, which needs at least 4 questions.']);
check('75% with 4q no warn', parseQuizMd('## Q1?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D\n## Q2?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D\n## Q3?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D\n## Q4?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '75%').warns, []);
check('100% with 1q no warn', parseQuizMd('## Q?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '100%').warns, []);

// Parser error cases
check('err no questions', parseQuizMd('# Ref only', '').err, 'No questions found. Start each question with a ## heading.');
check('err text before ##', parseQuizMd('Oops\n## Q?', '').err.startsWith('Start each question'), true);
check('err long ref', parseQuizMd('# ' + 'a'.repeat(31) + '\n## Q?\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '').err, 'The reference title is 31 characters. The limit is 30.');
check('err empty question', parseQuizMd('##\n- [x] A\n- [ ] B\n- [ ] C\n- [ ] D', '').err, 'Question 1 has no question text.');
check('err no options', parseQuizMd('## Q?\nJust text', '').err.startsWith('Question 1 has no answer options'), true);
check('err empty answer', parseQuizMd('## Q?\n- [x] \n- [ ] B\n- [ ] C\n- [ ] D', '').err, 'Question 1, answer 1 is empty.');
check('err 0 keys', parseQuizMd('## Q?\n- [ ] A\n- [ ] B\n- [ ] C\n- [ ] D', '').err.startsWith('Question 1 has no correct answer'), true);
check('err 3 keys', parseQuizMd('## Q?\n- [x] A\n- [x] B\n- [x] C\n- [ ] D\n- [ ] E\n- [ ] F', '').err, 'Question 1 has 3 correct answers. A question can have at most 2.');
check('err <3 wrong (1 key, 3 opts)', parseQuizMd('## Q?\n- [x] A\n- [ ] B\n- [ ] C', '').err, 'Question 1 needs at least 3 wrong answers (found 2).');
check('err <3 wrong (2 keys, 4 opts)', parseQuizMd('## Q?\n- [x] A\n- [x] B\n- [ ] C\n- [ ] D', '').err, 'Question 1 needs at least 3 wrong answers (found 2).');
check('err bullet without checkbox', parseQuizMd('## Q?\n- [x] A\n- B\n- [ ] C\n- [ ] D', '').err.startsWith('Question 1 has a list item without [ ] or [x]'), true);
check('err stray line after option', parseQuizMd('## Q?\n- [x] A\nStray text\n- [ ] B\n- [ ] C\n- [ ] D', '').err.startsWith('Question 1 has unexpected text after an answer'), true);

// ---------------- 2. Fake Angular Quiz editor for quizFormHasText & fillQuiz
function makeFakeQuizEditor(initialTabCount, opts) {
  opts = opts || {};
  let maxCheckedEver = 0;
  let activeIdx = 0;
  const refInput = { value: '', focus() {}, dispatchEvent() {} };
  const makeOpt = () => {
    const title = { value: '', focus() {}, dispatchEvent() {} };
    const rationale = { value: QZ_NO_RAT, focus() {}, dispatchEvent() {} };
    const cb = {
      checked: false,
      click() {
        this.checked = !this.checked;
        rationale.value = this.checked ? QZ_OK_RAT : QZ_NO_RAT;
        const nChecked = curOptsRef().filter((x) => x.cb.checked).length;
        if (nChecked > maxCheckedEver) maxCheckedEver = nChecked;
      },
    };
    let curOptsRef = () => [];
    const optEl = {
      title, rationale, cb,
      bind(fn) { curOptsRef = fn; },
      querySelector(sel) {
        if (sel === 'textarea[formcontrolname=title]') return title;
        if (sel === 'textarea[formcontrolname=rationale]') return rationale;
        if (sel === 'input[type=checkbox]') return cb;
        if (sel === 'button') return cancelBtn;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'button') return curOptsRef().length > 4 ? [cancelBtn] : [];
        return [];
      },
    };
    const cancelBtn = {
      textContent: 'cancel', disabled: false,
      getAttribute() { return ''; },
      click() { optEl._onDelete && optEl._onDelete(); },
    };
    return optEl;
  };
  const makeQuestion = () => {
    const stem = { value: '', focus() {}, dispatchEvent() {} };
    const qOpts = [];
    const addOpt = () => {
      const o = makeOpt();
      o.bind(() => qOpts);
      o._onDelete = () => {
        const idx = qOpts.indexOf(o);
        if (idx >= 0 && qOpts.length > 4) qOpts.splice(idx, 1);
      };
      qOpts.push(o);
    };
    for (let i = 0; i < 4; i++) addOpt();
    const addBtn = { disabled: false, click() { addOpt(); } };
    const itemEl = {
      stem, qOpts,
      querySelector(sel) {
        if (sel === 'textarea[formcontrolname=stem]') return stem;
        if (sel === 'button.add-answer-button') return addBtn;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'div.option') return qOpts.slice();
        if (sel === 'textarea[formcontrolname=title]') return qOpts.map((o) => o.title);
        if (sel === 'textarea[formcontrolname=rationale]') return qOpts.map((o) => o.rationale);
        if (sel === 'input[type=checkbox]') return qOpts.map((o) => o.cb);
        return [];
      },
    };
    return itemEl;
  };
  const questions = [];
  for (let i = 0; i < initialTabCount; i++) questions.push(makeQuestion());
  const delBtn = {
    classList: { contains: () => questions.length <= 1 },
    getAttribute(a) { return a === 'aria-disabled' ? String(questions.length <= 1) : null; },
    click() {
      if (questions.length <= 1) return;
      questions.splice(activeIdx, 1);
      if (activeIdx >= questions.length) activeIdx = questions.length - 1;
    },
  };
  const activeBody = {
    querySelector(sel) {
      if (sel === 'ql-knowledge-check-item-editor') return questions[activeIdx] || null;
      if (sel === 'a.delete-button') return delBtn;
      return null;
    },
  };
  const ed = {
    isConnected: true, refInput, questions,
    getActiveIdx: () => activeIdx,
    getMaxCheckedEver: () => maxCheckedEver,
    querySelector(sel) {
      if (sel === 'input[formcontrolname=referenceTitle]') return refInput;
      if (sel === '.mat-mdc-tab-body-active') return activeBody;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'ql-knowledge-check-item-editor') return questions[activeIdx] ? [questions[activeIdx]] : [];
      if (sel === 'ql-dynamic-tab-group [role=tab]') {
        const tabs = questions.map((_, idx) => ({
          textContent: 'Question ' + (idx + 1),
          getAttribute(a) { return a === 'aria-selected' ? String(idx === activeIdx) : null; },
          click() {
            if (opts.dropQ2 && activeIdx === 1 && idx !== 1) questions[1].stem.value = '';
            activeIdx = idx;
          },
        }));
        tabs.push({
          textContent: '+',
          getAttribute() { return 'false'; },
          click() { questions.push(makeQuestion()); activeIdx = questions.length - 1; },
        });
        return tabs;
      }
      return [];
    },
  };
  return ed;
}

// quizFormHasText checks
const edFresh = makeFakeQuizEditor(4);
check('fresh form hasText=false (ignores default rationales)', quizFormHasText(edFresh), false);
edFresh.questions[0].qOpts[0].rationale.value = QZ_OK_RAT;
check('default ok rationale alone hasText=false', quizFormHasText(edFresh), false);
edFresh.questions[0].qOpts[0].rationale.value = 'Custom';
check('custom rationale hasText=true', quizFormHasText(edFresh), true);
edFresh.questions[0].qOpts[0].rationale.value = QZ_NO_RAT;
edFresh.questions[0].qOpts[0].cb.checked = true;
check('checked box hasText=true', quizFormHasText(edFresh), true);
edFresh.questions[0].qOpts[0].cb.checked = false;
edFresh.refInput.value = 'Ref';
check('ref title hasText=true', quizFormHasText(edFresh), true);

// End-to-end fillQuiz Test A: 4 default tabs -> 2 questions (1-key 4-opt + 2-key 5-opt)
const edA = makeFakeQuizEditor(4);
modals = [];
fillQuiz(edA, r1);
drain();
check('Test A no error modal', modals.length, 0);
check('Test A tabs trimmed 4->2', edA.questions.length, 2);
check('Test A ends on Q1', edA.getActiveIdx(), 0);
check('Test A ref', edA.refInput.value, 'Cloud Run basics');
check('Test A Q1 opts', edA.questions[0].qOpts.length, 4);
check('Test A Q1 checked', edA.questions[0].qOpts.map((o) => o.cb.checked), [true, false, false, false]);
check('Test A Q1 rats', edA.questions[0].qOpts.map((o) => o.rationale.value), [
  'Cloud Run runs containers on demand.\nIt scales to zero.',
  'Runs VMs, not serverless containers.',
  QZ_NO_RAT,
  QZ_NO_RAT,
]);
check('Test A Q2 opts expanded 4->5', edA.questions[1].qOpts.length, 5);
check('Test A Q2 checked', edA.questions[1].qOpts.map((o) => o.cb.checked), [true, true, false, false, false]);
check('Test A Q2 rats', edA.questions[1].qOpts.map((o) => o.rationale.value), [
  'Auto-stripped prefix.',
  QZ_OK_RAT,
  'Bullet rationale supported.',
  QZ_NO_RAT,
  QZ_NO_RAT,
]);

// End-to-end fillQuiz Test B: Replace 2-tab (with 5-opt 2-key Q1) -> 3-tab (with 4-opt 1-key Q1, omitted rationales reset!)
const mdB = [
  '## New Q1?',
  '- [ ] Wrong 1',
  '- [ ] Wrong 2',
  '- [x] Right 3',
  '- [ ] Wrong 4',
  '## New Q2?',
  '- [ ] W1',
  '- [ ] W2',
  '- [ ] W3',
  '- [x] R4',
  '- [x] R5',
  '## New Q3?',
  '- [x] Only right',
  '- [ ] W1',
  '- [ ] W2',
  '- [ ] W3',
].join('\n');
const rB = parseQuizMd(mdB, 'Not required');
// Swap edA's Q1 to have 5 opts and 2 checked keys + custom rationales first
const edB = makeFakeQuizEditor(2);
edB.questions[0].querySelector('button.add-answer-button').click();
edB.questions[0].qOpts[0].cb.click();
edB.questions[0].qOpts[1].cb.click();
edB.questions[0].qOpts[0].rationale.value = 'Stale custom 0';
edB.questions[0].qOpts[2].rationale.value = 'Stale custom 2';
modals = [];
fillQuiz(edB, rB);
drain();
check('Test B no error modal', modals.length, 0);
check('Test B tabs expanded 2->3', edB.questions.length, 3);
check('Test B never >2 checkboxes checked simultaneously', edB.getMaxCheckedEver() <= 2, true);
check('Test B Q1 trimmed 5->4', edB.questions[0].qOpts.length, 4);
check('Test B Q1 checked', edB.questions[0].qOpts.map((o) => o.cb.checked), [false, false, true, false]);
check('Test B Q1 stale rationales reset to defaults', edB.questions[0].qOpts.map((o) => o.rationale.value), [
  QZ_NO_RAT, QZ_NO_RAT, QZ_OK_RAT, QZ_NO_RAT,
]);
check('Test B Q2 5 opts 2 keys', edB.questions[1].qOpts.map((o) => o.cb.checked), [false, false, false, true, true]);
check('Test B Q3 stem', edB.questions[2].stem.value, 'New Q3?');

// End-to-end fillQuiz Test C: Verification catches dropped stem on Q2
const edC = makeFakeQuizEditor(2, { dropQ2: true });
modals = [];
fillQuiz(edC, r1);
drain();
check('Test C error modal opened', modals.length, 1);
check('Test C modal title', modals[0].title, 'Some questions couldn\u2019t be filled');
check('Test C failed item listed', modals[0].body[1].children.map((c) => c.textContent), ['Question 2']);

print(fails ? 'FAILURES: ' + fails : 'ALL QUIZ TESTS PASSED');
if (fails) throw new Error('Quiz tests failed: ' + fails);
