(() => {
  'use strict';

  const STORAGE_KEY = 'gssToolsEnabled';
  const BRIDGE_SOURCE = 'gss-tools-bridge';
  const MAIN_SOURCE = 'gss-tools-main';

  let currentEnabled = true;
  let reqCounter = 0;
  const pendingRequests = new Map();

  function postToMain(payload) {
    try {
      window.postMessage(
        Object.assign({ source: BRIDGE_SOURCE }, payload),
        window.location.origin
      );
    } catch (_) {
      // Ignore cross-origin errors
    }
  }

  function requestMain(type, extra) {
    return new Promise((resolve) => {
      const reqId = 'req-' + String(++reqCounter) + '-' + String(Date.now());
      const timer = setTimeout(() => {
        pendingRequests.delete(reqId);
        resolve({
          enabled: currentEnabled,
          active: false,
          version: 30,
          onComposeStep: false,
          timedOut: true,
        });
      }, 700);

      pendingRequests.set(reqId, (data) => {
        clearTimeout(timer);
        pendingRequests.delete(reqId);
        resolve(data);
      });

      postToMain(Object.assign({ type: type, reqId: reqId }, extra || {}));
    });
  }

  function applyStoredSetting() {
    chrome.storage.local.get({ [STORAGE_KEY]: true }, (items) => {
      currentEnabled = Boolean(items[STORAGE_KEY]);
      postToMain({ type: 'SET_ENABLED', enabled: currentEnabled });
    });
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== window.location.origin) {
      return;
    }
    const msg = ev.data;
    if (!msg || typeof msg !== 'object' || msg.source !== MAIN_SOURCE) {
      return;
    }

    if (msg.type === 'READY') {
      applyStoredSetting();
      return;
    }

    if (msg.type === 'STATUS' && msg.reqId && pendingRequests.has(msg.reqId)) {
      const done = pendingRequests.get(msg.reqId);
      done({
        enabled: Boolean(msg.enabled),
        active: Boolean(msg.active),
        version: msg.version || 30,
        onComposeStep: Boolean(msg.onComposeStep),
      });
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) {
      return;
    }
    currentEnabled = Boolean(changes[STORAGE_KEY].newValue);
    postToMain({ type: 'SET_ENABLED', enabled: currentEnabled });
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') {
      return false;
    }

    if (message.type === 'GET_STATUS') {
      requestMain('GET_STATUS').then((status) => sendResponse(status));
      return true;
    }

    if (message.type === 'SET_ENABLED') {
      currentEnabled = Boolean(message.enabled);
      chrome.storage.local.set({ [STORAGE_KEY]: currentEnabled }, () => {
        requestMain('SET_ENABLED', { enabled: currentEnabled }).then((status) =>
          sendResponse(status)
        );
      });
      return true;
    }

    if (message.type === 'RELOAD_TOOLS') {
      requestMain('RELOAD_TOOLS').then((status) => sendResponse(status));
      return true;
    }

    return false;
  });

  applyStoredSetting();
})();
