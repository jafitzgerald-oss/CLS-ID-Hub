// Minimal DOM stub so the bookmarklet's init path can run under gjs.
const noop = () => {};
const mkEl = () => ({
  style: { setProperty: noop, removeProperty: noop }, dataset: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  append: noop, appendChild: noop, insertBefore: noop, remove: noop, setAttribute: noop, addEventListener: noop,
  querySelector: () => null, querySelectorAll: () => [], closest: () => null, children: [], textContent: '',
});
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.requestAnimationFrame = (f) => 0;
globalThis.setTimeout = globalThis.setTimeout || ((f) => 0);
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.getComputedStyle = () => ({ overflowY: 'visible' });
const listeners = {};
globalThis.document = Object.assign(mkEl(), {
  head: mkEl(), body: mkEl(), documentElement: mkEl(), scrollingElement: mkEl(),
  createElement: mkEl, createDocumentFragment: mkEl,
  addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
});
window.addEventListener = noop;
window.innerWidth = 1600; window.innerHeight = 900;
