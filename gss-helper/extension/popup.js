(() => {
  'use strict';

  const STORAGE_KEY = 'gssToolsEnabled';
  const GSS_PREFIX = 'https://skills-studio.corp.google.com/';

  const versionBadge = document.getElementById('version-badge');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const enabledToggle = document.getElementById('enabled-toggle');
  const reloadBtn = document.getElementById('reload-btn');
  const feedback = document.getElementById('feedback');

  let activeTab = null;
  let onGssTab = false;

  function setStatus(kind, text) {
    statusDot.className = 'dot ' + (
      kind === 'active'
        ? 'dot-active'
        : (kind === 'standby' ? 'dot-standby' : 'dot-muted')
    );
    statusText.textContent = text;
  }

  function renderFromTabStatus(status) {
    if (status && status.version) {
      versionBadge.textContent = 'v' + String(status.version);
    }
    if (!onGssTab) {
      setStatus('muted', 'Open Google Skills Studio to use tools.');
      reloadBtn.disabled = true;
      return;
    }
    if (!status) {
      setStatus('standby', 'Refresh this GSS tab once to connect tools.');
      reloadBtn.disabled = true;
      return;
    }
    if (!status.enabled) {
      setStatus('muted', 'Disabled on Google Skills Studio.');
      reloadBtn.disabled = true;
      return;
    }
    if (status.active && status.onComposeStep) {
      setStatus('active', 'Active on Compose modules (Step 3).');
      reloadBtn.disabled = false;
      return;
    }
    if (status.onComposeStep) {
      setStatus('standby', 'Ready on Compose modules. Click Reload tools.');
      reloadBtn.disabled = false;
      return;
    }
    setStatus('standby', 'Standby: open Compose modules (Step 3).');
    reloadBtn.disabled = true;
  }

  function queryActiveTab() {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        resolve((tabs && tabs[0]) || null);
      });
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    });
  }

  async function init() {
    const manifest = chrome.runtime.getManifest();
    if (manifest && manifest.version) {
      const major = String(manifest.version).split('.')[0];
      versionBadge.textContent = 'v' + major;
    }

    const stored = await new Promise((resolve) => {
      chrome.storage.local.get({ [STORAGE_KEY]: true }, resolve);
    });
    enabledToggle.checked = Boolean(stored[STORAGE_KEY]);

    activeTab = await queryActiveTab();
    const url = (activeTab && activeTab.url) || '';
    onGssTab = url.startsWith(GSS_PREFIX);

    if (!onGssTab || !activeTab || typeof activeTab.id !== 'number') {
      renderFromTabStatus(null);
      return;
    }

    const status = await sendTabMessage(activeTab.id, { type: 'GET_STATUS' });
    renderFromTabStatus(status);
  }

  enabledToggle.addEventListener('change', async () => {
    const nextEnabled = Boolean(enabledToggle.checked);
    feedback.textContent = '';

    await new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: nextEnabled }, resolve);
    });

    if (onGssTab && activeTab && typeof activeTab.id === 'number') {
      const status = await sendTabMessage(activeTab.id, {
        type: 'SET_ENABLED',
        enabled: nextEnabled,
      });
      renderFromTabStatus(status);
      feedback.textContent = nextEnabled
        ? 'Tools enabled on GSS.'
        : 'Tools turned off (standard GSS restored).';
    } else {
      feedback.textContent = nextEnabled
        ? 'Will auto-enable when you open GSS.'
        : 'Auto-enable turned off.';
    }
  });

  reloadBtn.addEventListener('click', async () => {
    if (!onGssTab || !activeTab || typeof activeTab.id !== 'number') {
      return;
    }
    reloadBtn.disabled = true;
    feedback.textContent = 'Reloading tools...';
    const status = await sendTabMessage(activeTab.id, { type: 'RELOAD_TOOLS' });
    renderFromTabStatus(status);
    feedback.textContent = status && status.active
      ? 'Reloaded Course Editor Tools v' + String(status.version) + '.'
      : 'Could not reload on this tab. Try refreshing the page.';
  });

  init();
})();
