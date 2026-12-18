/** Shared REST API client, HTML escaping, modal, and toast utilities for CLS Studio. */

export async function api(path, options = {}) {
  const opts = {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
  }
  const resp = await fetch(path, opts);
  const contentType = resp.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await resp.json() : await resp.text();
  if (!resp.ok) {
    const msg = (data && data.error) ? data.error : `Request failed (${resp.status})`;
    throw new Error(msg);
  }
  return data;
}

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toast(message, kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${kind === 'error' ? 'is-error' : kind === 'ok' ? 'is-ok' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 4200);
}

export function openModal({ title, bodyHtml, footerHtml = '', onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${esc(title)}</h2>
        <button type="button" class="btn btn-sm" data-modal-close="1" aria-label="Close dialog">Close</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;
  root.classList.remove('hidden');

  const close = () => closeModal();
  root.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', close));
  root.onclick = (ev) => {
    if (ev.target === root) close();
  };
  if (onMount) onMount(root, close);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.classList.add('hidden');
  root.innerHTML = '';
}

export function priorityPillClass(prio) {
  const p = String(prio || 'P1').toUpperCase();
  if (p === 'P0') return 'pill-p0';
  if (p === 'P2') return 'pill-p2';
  return 'pill-p1';
}

export function statusPillClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'resolved' || s === 'fixed' || s === 'published' || s === 'done') return 'pill-ok';
  if (s === 'needs ta check' || s === 'peer_review' || s === 'ready_to_bundle') return 'pill-p1';
  if (s === 'in_progress' || s === 'in progress') return 'pill-info';
  if (s === 'not an issue') return 'pill-protected';
  return 'pill-open';
}

export function formatShortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  } catch {
    return iso;
  }
}
