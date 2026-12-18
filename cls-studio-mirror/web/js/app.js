/** Top-level multi-workflow router and shell controller for CLS Studio. */

import { api, esc, toast, closeModal } from './api.js';
import { renderDashboard } from './views/dashboard.js';
import { renderBranches } from './views/branches.js';
import { renderNewCourse } from './views/new_course.js';
import { renderCourseOutline } from './views/course_outline.js';
import { renderLessonEditor } from './views/lesson_editor.js';
import { renderPeerReview } from './views/peer_review.js';
import { renderPublish } from './views/publish.js';
import { renderFutureWorkflow } from './views/future_workflows.js';

const ICONS = {
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z"/></svg>',
  branch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 3a3 3 0 0 1 1 5.83v6.34a3 3 0 1 1-2 0V8.83A3 3 0 0 1 6 3Zm12 2a3 3 0 0 1 1 5.83V12a4 4 0 0 1-4 4H9v-2h6a2 2 0 0 0 2-2v-1.17A3 3 0 0 1 18 5Z"/></svg>',
  plus_square: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-2 10h-4v4h-2v-4H7v-2h4V7h2v4h4v2Z"/></svg>',
  layers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 2 9 5-9 5-9-5 9-5Zm0 12.27 7.36-4.09L21 11.1l-9 5-9-5 1.64-.92L12 14.27Zm0 4.46 7.36-4.09L21 15.56l-9 5-9-5 1.64-.92L12 18.73Z"/></svg>',
  check_circle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z"/></svg>',
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 20h14v-2H5v2Zm0-10h4v6h6v-6h4l-7-7-7 7Z"/></svg>',
  file_text: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm1 14H9v-2h6v2Zm0-4H9v-2h6v2Zm-2-5V3.5L18.5 9H13Z"/></svg>',
};

export const appState = {
  workflows: [],
  desks: [],
  activeDeskId: '',
  activeWorkflowId: 'partner_enablement',
  activeView: 'dashboard',
  selectedCourseCode: '',
  selectedPageFilename: '',
  coursesCache: [],
  sidebarHidden: false,
  sidebarUserPrefHidden: window.localStorage.getItem('cls-studio-sidebar-hidden') === '1',
};

function applySidebarVisibility(hidden) {
  appState.sidebarHidden = Boolean(hidden);
  const body = document.querySelector('.studio-body');
  const btn = document.getElementById('sidebar-toggle-btn');
  if (body) body.classList.toggle('is-sidebar-hidden', appState.sidebarHidden);
  if (btn) {
    const tip = appState.sidebarHidden ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)';
    btn.setAttribute('data-tip', tip);
    btn.setAttribute('aria-label', tip);
    btn.setAttribute('title', tip);
    btn.setAttribute('aria-expanded', appState.sidebarHidden ? 'false' : 'true');
    btn.classList.toggle('is-active', !appState.sidebarHidden);
  }
}

export function toggleSidebar() {
  const next = !appState.sidebarHidden;
  const isFocusView = appState.activeView === 'lesson_editor' || appState.activeView === 'peer_review';
  if (!isFocusView) {
    appState.sidebarUserPrefHidden = next;
    window.localStorage.setItem('cls-studio-sidebar-hidden', next ? '1' : '0');
  }
  applySidebarVisibility(next);
}

export function getActiveDesk() {
  return appState.desks.find((d) => d.id === appState.activeDeskId) || appState.desks[0] || null;
}

export function navigate(workflowId, view, params = {}) {
  const wf = workflowId || appState.activeWorkflowId || 'partner_enablement';
  const v = view || 'dashboard';
  const parts = [encodeURIComponent(wf), encodeURIComponent(v)];
  if (params.courseCode) parts.push(encodeURIComponent(params.courseCode));
  if (params.filename) parts.push(encodeURIComponent(params.filename));
  const nextHash = '#/' + parts.join('/');
  if (window.location.hash === nextHash) {
    renderRoute();
  } else {
    window.location.hash = nextHash;
  }
}

function parseHash() {
  const raw = (window.location.hash || '#/partner_enablement/dashboard').replace(/^#\/?/, '');
  const segs = raw.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  return {
    workflowId: segs[0] || 'partner_enablement',
    view: segs[1] || 'dashboard',
    courseCode: segs[2] || '',
    filename: segs[3] || '',
  };
}

export async function refreshDesks() {
  const data = await api('/api/desks');
  appState.desks = data.desks || [];
  if (!appState.activeDeskId || !appState.desks.some((d) => d.id === appState.activeDeskId)) {
    appState.activeDeskId = data.active_desk_id || (appState.desks[0] ? appState.desks[0].id : '');
  }
  renderTopbarDesks();
  return appState.desks;
}

function renderTopbarWorkflows() {
  const nav = document.getElementById('workflow-tabs');
  if (!nav) return;
  nav.innerHTML = appState.workflows
    .map((wf) => {
      const active = wf.id === appState.activeWorkflowId ? 'is-active' : '';
      const tag = wf.status === 'planned' ? ' <span class="pill pill-protected">Planned</span>' : '';
      return `<button type="button" class="wf-tab-btn ${active}" data-wf-id="${esc(wf.id)}">${esc(wf.short_name)}${tag}</button>`;
    })
    .join('');
  nav.querySelectorAll('.wf-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.wfId;
      const wf = appState.workflows.find((w) => w.id === id);
      navigate(id, wf ? wf.default_view : 'overview');
    });
  });
}

function renderTopbarDesks() {
  const sel = document.getElementById('global-desk-select');
  const pill = document.getElementById('desk-safety-pill');
  const box = document.getElementById('desk-switcher-box');
  const createBtn = document.getElementById('topbar-new-course-btn');
  const isPE = appState.activeWorkflowId === 'partner_enablement';

  if (box) box.classList.toggle('hidden', !isPE);
  if (createBtn) createBtn.classList.toggle('hidden', !isPE);

  if (!sel || !pill) return;
  sel.innerHTML = appState.desks
    .map((d) => `<option value="${esc(d.id)}" ${d.id === appState.activeDeskId ? 'selected' : ''}>${esc(d.label)}</option>`)
    .join('');

  const active = getActiveDesk();
  if (!active) {
    pill.className = 'pill pill-p1';
    pill.textContent = 'No desk found';
  } else if (active.is_sandbox) {
    pill.className = 'pill pill-comp';
    pill.textContent = 'Sandbox (local only)';
  } else if (active.is_protected) {
    pill.className = 'pill pill-protected';
    pill.textContent = 'Read-only Desk 1';
  } else {
    pill.className = 'pill pill-ok';
    pill.textContent = 'Writable Desk';
  }
}

function renderSidebar() {
  const wf = appState.workflows.find((w) => w.id === appState.activeWorkflowId) || appState.workflows[0];
  const headEl = document.getElementById('sidebar-wf-header');
  const navEl = document.getElementById('sidebar-nav');
  const ctxEl = document.getElementById('sidebar-context-box');
  if (!wf || !headEl || !navEl || !ctxEl) return;

  headEl.innerHTML = `
    <div class="sidebar-wf-title">${esc(wf.name)}</div>
    <div class="sidebar-wf-sub">${esc(wf.subtitle)}</div>
  `;

  navEl.innerHTML = (wf.nav_items || [])
    .map((item) => {
      const active =
        item.id === appState.activeView ||
        (item.id === 'course_outline' && appState.activeView === 'lesson_editor');
      return `
        <button type="button" class="nav-item-btn ${active ? 'is-active' : ''}" data-nav-view="${esc(item.id)}">
          ${ICONS[item.icon] || ICONS.layers}
          <span>${esc(item.label)}</span>
        </button>
      `;
    })
    .join('');

  navEl.querySelectorAll('.nav-item-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetView = btn.dataset.navView;
      const params = {};
      if (['course_outline', 'peer_review', 'publish'].includes(targetView) && appState.selectedCourseCode) {
        params.courseCode = appState.selectedCourseCode;
      }
      navigate(wf.id, targetView, params);
    });
  });

  const activeDesk = getActiveDesk();
  if (wf.id === 'partner_enablement') {
    ctxEl.innerHTML = `
      <div><strong>Active course:</strong> ${appState.selectedCourseCode ? `<span class="mono">${esc(appState.selectedCourseCode)}</span>` : 'None selected'}</div>
      <div style="margin-top:6px;"><strong>Branch:</strong> <span class="mono">${esc(activeDesk ? activeDesk.branch : 'none')}</span></div>
      <div style="margin-top:6px;">Desk 1 is locked read-only to protect your primary repo checkout.</div>
    `;
  } else {
    ctxEl.innerHTML = `<div>Modular workflow slot. Partner Enablement remains available in the top workflow switcher.</div>`;
  }
}

async function renderRoute() {
  closeModal();
  const parsed = parseHash();
  appState.activeWorkflowId = parsed.workflowId;
  appState.activeView = parsed.view;
  if (parsed.courseCode) appState.selectedCourseCode = parsed.courseCode;
  if (parsed.filename) appState.selectedPageFilename = parsed.filename;

  renderTopbarWorkflows();
  renderTopbarDesks();
  renderSidebar();

  const main = document.getElementById('main-workspace');
  if (!main) return;
  const isFocusView = parsed.view === 'lesson_editor' || parsed.view === 'peer_review';
  main.classList.toggle('is-fullbleed', isFocusView);
  // Auto-hide left sidebar on focused editing/review views; restore user preference elsewhere.
  applySidebarVisibility(isFocusView ? true : appState.sidebarUserPrefHidden);
  main.innerHTML = '<div class="loading-state">Loading workspace view...</div>';

  const ctx = {
    state: appState,
    getActiveDesk,
    navigate,
    refreshDesks,
    renderSidebar,
  };

  try {
    if (parsed.workflowId !== 'partner_enablement') {
      const wf = appState.workflows.find((w) => w.id === parsed.workflowId);
      await renderFutureWorkflow(main, wf, ctx);
      return;
    }

    switch (parsed.view) {
      case 'dashboard':
        await renderDashboard(main, ctx);
        break;
      case 'branches':
        await renderBranches(main, ctx);
        break;
      case 'new_course':
        await renderNewCourse(main, ctx);
        break;
      case 'course_outline':
        await renderCourseOutline(main, ctx, parsed.courseCode || appState.selectedCourseCode);
        break;
      case 'lesson_editor':
        await renderLessonEditor(
          main,
          ctx,
          parsed.courseCode || appState.selectedCourseCode,
          parsed.filename || appState.selectedPageFilename,
        );
        break;
      case 'peer_review':
        await renderPeerReview(main, ctx, parsed.courseCode || appState.selectedCourseCode);
        break;
      case 'publish':
        await renderPublish(main, ctx, parsed.courseCode || appState.selectedCourseCode);
        break;
      default:
        await renderDashboard(main, ctx);
    }
  } catch (err) {
    main.innerHTML = `
      <div class="notice notice-warn">
        <div><strong>Could not load view:</strong> ${esc(err.message)}</div>
        <button type="button" class="btn btn-sm" id="retry-route-btn">Retry</button>
      </div>
    `;
    document.getElementById('retry-route-btn')?.addEventListener('click', () => renderRoute());
  }
}

async function boot() {
  try {
    const [wfData] = await Promise.all([api('/api/workflows'), refreshDesks()]);
    appState.workflows = wfData.workflows || [];

    document.getElementById('global-desk-select')?.addEventListener('change', async (ev) => {
      const nextId = ev.target.value;
      try {
        await api('/api/desks/select', { method: 'POST', body: { desk_id: nextId } });
        appState.activeDeskId = nextId;
        renderTopbarDesks();
        toast('Switched active Git Desk.', 'ok');
        renderRoute();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.getElementById('topbar-new-course-btn')?.addEventListener('click', () => {
      navigate('partner_enablement', 'new_course');
    });

    document.getElementById('sidebar-toggle-btn')?.addEventListener('click', toggleSidebar);
    window.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'b') {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        const isEditable = tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable;
        if (!isEditable) {
          ev.preventDefault();
          toggleSidebar();
        }
      }
    });

    window.addEventListener('hashchange', renderRoute);
    await renderRoute();
  } catch (err) {
    const main = document.getElementById('main-workspace');
    if (main) {
      main.innerHTML = `<div class="notice notice-warn">Failed to connect to CLS Studio API: ${esc(err.message)}</div>`;
    }
  }
}

boot();
