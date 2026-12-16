// Lifecycle test for Chrome MV3 MAIN-world wrapper (extension/course_editor_tools.js + extension/main_entry.js)
imports.gi.versions.GLib = '2.0';
const GLib = imports.gi.GLib;

function assert(cond, msg) {
  if (!cond) {
    throw new Error('FAIL: ' + msg);
  }
}

// Track DOM listeners added by the bookmarklet vs extension controller
const allListeners = [];
let onComposeStep = false;
let observerCallbacks = [];
let pendingTimers = [];
let nextTimerId = 1;
const postedMessages = [];

const noop = () => {};
const mkEl = () => ({
  style: { setProperty: noop, removeProperty: noop },
  dataset: {},
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  append: noop,
  appendChild: noop,
  insertBefore: noop,
  remove: noop,
  setAttribute: noop,
  addEventListener: noop,
  removeEventListener: noop,
  querySelector: () => null,
  querySelectorAll: () => [],
  closest: () => null,
  children: [],
  textContent: '',
  isConnected: true,
});

const modulesListNode = mkEl();
const docListeners = [];

globalThis.window = globalThis;
globalThis.location = { origin: 'https://skills-studio.corp.google.com' };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.requestAnimationFrame = () => 0;
globalThis.setTimeout = (fn) => {
  const id = nextTimerId++;
  pendingTimers.push({ id, fn });
  return id;
};
globalThis.clearTimeout = (id) => {
  pendingTimers = pendingTimers.filter((t) => t.id !== id);
};

function flushTimers() {
  const copy = pendingTimers.slice();
  pendingTimers = [];
  copy.forEach((t) => t.fn());
}

const winListeners = [];
globalThis.addEventListener = (type, fn, cap) => {
  winListeners.push([type, fn, cap]);
};
globalThis.removeEventListener = (type, fn, cap) => {
  for (let i = winListeners.length - 1; i >= 0; i--) {
    if (winListeners[i][0] === type && winListeners[i][1] === fn && winListeners[i][2] === cap) {
      winListeners.splice(i, 1);
    }
  }
};
globalThis.postMessage = (data, origin) => {
  postedMessages.push({ data, origin });
};

globalThis.MutationObserver = class {
  constructor(cb) {
    this._cb = cb;
    this._active = false;
  }
  observe() {
    this._active = true;
    observerCallbacks.push(this);
  }
  disconnect() {
    this._active = false;
  }
  trigger() {
    if (this._active) {
      this._cb([]);
    }
  }
};

globalThis.document = {
  head: mkEl(),
  body: mkEl(),
  documentElement: mkEl(),
  createElement: mkEl,
  querySelector: (sel) => {
    if (sel === '#modules-list') {
      return onComposeStep ? modulesListNode : null;
    }
    return null;
  },
  querySelectorAll: () => [],
  addEventListener: (type, fn, cap) => {
    docListeners.push([type, fn, cap]);
  },
  removeEventListener: (type, fn, cap) => {
    for (let i = docListeners.length - 1; i >= 0; i--) {
      if (docListeners[i][0] === type && docListeners[i][1] === fn && docListeners[i][2] === cap) {
        docListeners.splice(i, 1);
      }
    }
  },
};

function sendBridgeMsg(payload) {
  const ev = {
    source: globalThis.window,
    origin: 'https://skills-studio.corp.google.com',
    data: Object.assign({ source: 'gss-tools-bridge' }, payload),
  };
  winListeners.filter((l) => l[0] === 'message').forEach((l) => l[1](ev));
}

function lastStatus() {
  for (let i = postedMessages.length - 1; i >= 0; i--) {
    if (postedMessages[i].data && postedMessages[i].data.type === 'STATUS') {
      return postedMessages[i].data;
    }
  }
  return null;
}

// Load generated extension core + MAIN entry controller
const extCore = new TextDecoder().decode(GLib.file_get_contents('../extension/course_editor_tools.js')[1]);
const mainEntry = new TextDecoder().decode(GLib.file_get_contents('../extension/main_entry.js')[1]);
(0, eval)(extCore);
(0, eval)(mainEntry);

let checks = 0;
function ok(cond, msg) {
  assert(cond, msg);
  checks++;
}

// 1. Loaded core exposes __qlBmBoot without auto-running before bridge confirms enabled
ok(typeof window.__qlBmBoot === 'function', '__qlBmBoot is registered');
ok(window.__qlBmBundledVersion === 30, 'Bundled version is 30');
ok(window.__qlBmVersion === undefined, 'Does not boot before SET_ENABLED arrives');
ok(docListeners.length === 0, 'Zero document listeners before enable');
ok(postedMessages.some((m) => m.data && m.data.type === 'READY'), 'Posts READY handshake on load');

// 2. Enable while NOT on Compose modules step -> stays in standby, 0 bookmarklet listeners
sendBridgeMsg({ type: 'SET_ENABLED', enabled: true, reqId: 'r1' });
let st = lastStatus();
ok(st && st.reqId === 'r1' && st.enabled === true && st.active === false && st.onComposeStep === false, 'Standby when not on Compose modules');
ok(window.__qlBmVersion === undefined, 'Tools remain unbooted on non-Compose pages');
ok(docListeners.length === 0, 'Zero document listeners on non-Compose pages');

// 3. Navigate to Compose modules (#modules-list enters DOM) -> SPA observer auto-boots v30
onComposeStep = true;
observerCallbacks.forEach((obs) => obs.trigger());
flushTimers();
ok(window.__qlBmVersion === 30, 'Auto-boots v30 when #modules-list enters DOM');
ok(docListeners.length > 0, 'Bookmarklet document listeners attached after boot');

sendBridgeMsg({ type: 'GET_STATUS', reqId: 'r2' });
st = lastStatus();
ok(st && st.reqId === 'r2' && st.active === true && st.version === 30 && st.onComposeStep === true, 'GET_STATUS reports active v30');

// 4. Reload tools cleanly tears down and re-boots with identical listener count
const listenerCountBeforeReload = docListeners.length;
sendBridgeMsg({ type: 'RELOAD_TOOLS', reqId: 'r3' });
st = lastStatus();
ok(st && st.reqId === 'r3' && st.active === true && st.version === 30, 'RELOAD_TOOLS keeps v30 active');
ok(docListeners.length === listenerCountBeforeReload, 'RELOAD_TOOLS leaks zero listeners');

// 5. Disable via popup toggle -> tears down cleanly to 0 listeners
sendBridgeMsg({ type: 'SET_ENABLED', enabled: false, reqId: 'r4' });
st = lastStatus();
ok(st && st.reqId === 'r4' && st.enabled === false && st.active === false, 'SET_ENABLED(false) reports inactive');
ok(window.__qlBmVersion === undefined, 'Teardown clears __qlBmVersion');
ok(docListeners.length === 0, 'Teardown leaves 0 document listeners');

// 6. Re-enable while still on Compose modules -> boots cleanly again
sendBridgeMsg({ type: 'SET_ENABLED', enabled: true, reqId: 'r5' });
st = lastStatus();
ok(st && st.reqId === 'r5' && st.enabled === true && st.active === true, 'Re-enabling boots v30 again');
ok(window.__qlBmVersion === 30 && docListeners.length === listenerCountBeforeReload, 'Clean listener count on re-enable');

// 7. Navigate away from Compose modules (#modules-list leaves DOM) -> auto-teardown to 0 listeners
onComposeStep = false;
observerCallbacks.forEach((obs) => obs.trigger());
flushTimers();
ok(window.__qlBmVersion === undefined, 'Auto-teardown when leaving Compose modules');
ok(docListeners.length === 0, 'Zero document listeners after navigating away');

print('extension_bridge: ' + checks + '/' + checks + ' passed');
