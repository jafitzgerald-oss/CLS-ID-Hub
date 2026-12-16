(() => {
  'use strict';

  if (window.__qlExtMainInstalled) {
    return;
  }
  window.__qlExtMainInstalled = true;

  const BRIDGE_SOURCE = 'gss-tools-bridge';
  const MAIN_SOURCE = 'gss-tools-main';

  let enabled = false;
  let initialized = false;
  let spaObserver = null;
  let spaTimer = null;

  function isOnComposeStep() {
    try {
      return Boolean(document.querySelector('#modules-list'));
    } catch (_) {
      return false;
    }
  }

  function getStatus(reqId) {
    return {
      source: MAIN_SOURCE,
      type: 'STATUS',
      reqId: reqId || '',
      enabled: enabled,
      active: Boolean(window.__qlBmVersion),
      version: window.__qlBmVersion || window.__qlBmBundledVersion || 30,
      onComposeStep: isOnComposeStep(),
    };
  }

  function postStatus(reqId) {
    try {
      window.postMessage(getStatus(reqId), window.location.origin || '*');
    } catch (_) {
      // Ignore postMessage failures on restricted origins
    }
  }

  function teardownTools() {
    if (typeof window.__qlBmTeardown === 'function') {
      try {
        window.__qlBmTeardown();
      } catch (err) {
        try {
          console.error('Course editor tools teardown failed:', err);
        } catch (_) {}
      }
    }
  }

  function bootTools(forceReload) {
    if (forceReload) {
      teardownTools();
    }
    if (typeof window.__qlBmBoot === 'function') {
      try {
        window.__qlBmBoot();
      } catch (err) {
        try {
          console.error('Course editor tools boot failed:', err);
        } catch (_) {}
      }
    }
  }

  function stopSpaObserver() {
    if (spaTimer) {
      clearTimeout(spaTimer);
      spaTimer = null;
    }
    if (spaObserver) {
      try {
        spaObserver.disconnect();
      } catch (_) {}
      spaObserver = null;
    }
  }

  function startSpaObserver() {
    if (spaObserver || typeof MutationObserver !== 'function') {
      return;
    }
    const target = document.body || document.documentElement;
    if (!target) {
      return;
    }
    spaObserver = new MutationObserver(() => {
      if (!enabled) {
        return;
      }
      clearTimeout(spaTimer);
      spaTimer = setTimeout(() => {
        syncTools(false);
      }, 250);
    });
    try {
      spaObserver.observe(target, { childList: true, subtree: true });
    } catch (_) {
      spaObserver = null;
    }
  }

  function syncTools(forceReload) {
    if (!enabled) {
      stopSpaObserver();
      teardownTools();
      return;
    }
    startSpaObserver();
    if (isOnComposeStep()) {
      bootTools(Boolean(forceReload));
    } else if (window.__qlBmVersion) {
      teardownTools();
    }
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window) {
      return;
    }
    if (window.location.origin && ev.origin && ev.origin !== window.location.origin) {
      return;
    }
    const msg = ev.data;
    if (!msg || typeof msg !== 'object' || msg.source !== BRIDGE_SOURCE) {
      return;
    }

    if (msg.type === 'SET_ENABLED') {
      initialized = true;
      enabled = Boolean(msg.enabled);
      syncTools(false);
      postStatus(msg.reqId);
      return;
    }

    if (msg.type === 'RELOAD_TOOLS') {
      initialized = true;
      if (enabled && isOnComposeStep()) {
        syncTools(true);
      } else {
        syncTools(false);
      }
      postStatus(msg.reqId);
      return;
    }

    if (msg.type === 'GET_STATUS') {
      postStatus(msg.reqId);
    }
  });

  // Notify the isolated bridge that the MAIN-world controller is listening.
  try {
    window.postMessage(
      { source: MAIN_SOURCE, type: 'READY' },
      window.location.origin || '*'
    );
  } catch (_) {}

  // Safety fallback if the isolated bridge takes longer than expected on slow loads.
  setTimeout(() => {
    if (!initialized) {
      try {
        window.postMessage(
          { source: MAIN_SOURCE, type: 'READY' },
          window.location.origin || '*'
        );
      } catch (_) {}
    }
  }, 400);
})();
