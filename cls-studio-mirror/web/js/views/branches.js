/** Git Branches & Isolated Worktree Desks Manager (Desk 1 strictly protected). */

import { api, esc, toast } from '../api.js';
import { iconBtn } from '../icons.js';

export async function renderBranches(container, ctx, { fetchRemote = false } = {}) {
  const [desks, branchData] = await Promise.all([
    ctx.refreshDesks(),
    api(`/api/branches?fetch=${fetchRemote ? '1' : '0'}`),
  ]);

  let search = '';
  const remoteBranches = branchData.remote || [];

  function paint() {
    const q = search.trim().toLowerCase();
    const filteredRemote = q
      ? remoteBranches.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            b.author.toLowerCase().includes(q) ||
            b.subject.toLowerCase().includes(q),
        )
      : remoteBranches;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Branches & isolated Git Desks</h1>
          <p class="page-subtitle">Download any GitHub branch or create a new course branch in an isolated worktree under <span class="mono">~/worktrees/</span> without ever modifying Desk 1.</p>
        </div>
        <div class="header-actions">
          ${iconBtn({ icon: 'refresh', tip: 'Fetch latest remote branches from origin', id: 'br-fetch-btn', variant: 'tonal' })}
        </div>
      </div>

      ${
        branchData.fetch && branchData.fetch.attempted
          ? `<div class="notice ${branchData.fetch.ok ? 'notice-ok' : 'notice-warn'}">
              <div>${branchData.fetch.ok ? 'Fetched latest branches from origin.' : 'Fetch notice: ' + esc(branchData.fetch.message || 'Check network/SSH access.')}</div>
            </div>`
          : ''
      }

      <section class="section-block">
        <h2 style="margin-bottom:12px;">Active local Desks (${desks.length})</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Desk</th>
                <th>Branch</th>
                <th>Safety mode</th>
                <th>Changes</th>
                <th>Courses</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${desks
                .map((d) => {
                  const isActive = d.id === ctx.state.activeDeskId;
                  return `
                    <tr>
                      <td>
                        <div style="font-weight:600;">${esc(d.label)}</div>
                        <div class="mono field-hint">${esc(d.path)}</div>
                      </td>
                      <td class="mono">${esc(d.branch)} <span class="field-hint">(${esc(d.head)})</span></td>
                      <td>
                        ${
                          d.is_sandbox
                            ? '<span class="pill pill-comp">Sandbox (no remote)</span>'
                            : d.is_protected
                            ? '<span class="pill pill-protected">Read-only protected</span>'
                            : '<span class="pill pill-ok">Writable worktree</span>'
                        }
                      </td>
                      <td>${d.dirty.total_changed > 0 ? `<span class="pill pill-p1">${d.dirty.total_changed} files</span>` : 'Clean'}</td>
                      <td>${d.course_count}</td>
                      <td>
                        <div class="icon-btn-group">
                          ${
                            isActive
                              ? '<span class="pill pill-writing">Active</span>'
                              : iconBtn({ icon: 'check', tip: 'Switch to this Desk', variant: 'primary', attrs: `data-use-desk="${esc(d.id)}"` })
                          }
                          ${
                            d.is_sandbox
                              ? iconBtn({ icon: 'refresh', tip: 'Reset Sandbox Desk back to clean P-SANDBOX-A & P-DEMO-A baseline', variant: 'tonal', attrs: 'data-reset-sandbox="1"' })
                              : !d.is_protected
                              ? iconBtn({ icon: 'trash', tip: 'Remove isolated worktree Desk', variant: 'danger', attrs: `data-remove-desk="${esc(d.id)}"` })
                              : ''
                          }
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section-block card">
        <h2>Start a new course feature branch</h2>
        <p class="field-hint">Creates a fresh branch from a base ref (such as <span class="mono">origin/main</span>) in a new isolated Desk under <span class="mono">~/worktrees/</span>.</p>
        <div class="form-grid">
          <div class="form-field">
            <label class="form-label" for="new-br-base">Base branch</label>
            <input id="new-br-base" class="input mono" value="origin/main" />
          </div>
          <div class="form-field">
            <label class="form-label" for="new-br-name">New feature branch name</label>
            <input id="new-br-name" class="input mono" placeholder="feat/p-newcourse-a" />
          </div>
        </div>
        <div>
          <button type="button" class="btn btn-primary" id="create-branch-desk-btn">Create branch & open Desk</button>
        </div>
      </section>

      <section class="section-block">
        <div class="section-bar">
          <h2>Download remote branches (${filteredRemote.length})</h2>
          <input id="br-search" type="search" class="input" style="max-width:320px;" placeholder="Filter branch name, author, or commit" value="${esc(search)}" />
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Remote branch</th>
                <th>Author</th>
                <th>Latest commit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${filteredRemote
                .slice(0, 60)
                .map(
                  (b) => `
                <tr>
                  <td class="mono" style="font-weight:600;">${esc(b.name)}</td>
                  <td>${esc(b.author)}</td>
                  <td>
                    <div>${esc(b.subject)}</div>
                    <div class="mono field-hint">${esc(b.sha)} · ${esc(b.date.slice(0, 10))}</div>
                  </td>
                  <td>
                    ${
                      b.checked_out_desk
                        ? iconBtn({ icon: 'check', tip: 'Already downloaded: switch to Desk', variant: 'tonal', attrs: `data-use-desk="${esc(b.checked_out_desk)}"` })
                        : iconBtn({ icon: 'download', tip: `Download ${b.name} into isolated Desk`, variant: 'primary', attrs: `data-download-ref="${esc(b.ref)}"` })
                    }
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    container.querySelector('#br-fetch-btn')?.addEventListener('click', () => {
      toast('Fetching latest remote branches from origin...');
      renderBranches(container, ctx, { fetchRemote: true });
    });

    const searchInput = container.querySelector('#br-search');
    searchInput?.addEventListener('input', (ev) => {
      search = ev.target.value;
      paint();
      const ref = container.querySelector('#br-search');
      if (ref) {
        ref.focus();
        ref.setSelectionRange(search.length, search.length);
      }
    });

    container.querySelectorAll('[data-use-desk]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api('/api/desks/select', { method: 'POST', body: { desk_id: btn.dataset.useDesk } });
          ctx.state.activeDeskId = btn.dataset.useDesk;
          await ctx.refreshDesks();
          toast('Switched active Git Desk.', 'ok');
          ctx.navigate('partner_enablement', 'dashboard');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-download-ref]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await api('/api/desks/create', {
            method: 'POST',
            body: { branch_ref: btn.dataset.downloadRef },
          });
          ctx.state.activeDeskId = res.desk.id;
          await ctx.refreshDesks();
          toast(`Downloaded branch ${res.desk.branch} into an isolated Desk.`, 'ok');
          renderBranches(container, ctx);
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelector('#create-branch-desk-btn')?.addEventListener('click', async () => {
      const base = container.querySelector('#new-br-base').value.trim();
      const name = container.querySelector('#new-br-name').value.trim();
      if (!name) {
        toast('Enter a new feature branch name.', 'error');
        return;
      }
      try {
        const res = await api('/api/desks/create', {
          method: 'POST',
          body: { branch_ref: base, new_branch_name: name },
        });
        ctx.state.activeDeskId = res.desk.id;
        await ctx.refreshDesks();
        toast(`Created isolated Desk on branch ${res.desk.branch}.`, 'ok');
        renderBranches(container, ctx);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-reset-sandbox]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm('Reset Sandbox Desk back to a clean copy of P-SANDBOX-A and P-DEMO-A? Live courses on Desk 1 and Desk 2 are never affected.')) {
          return;
        }
        btn.disabled = true;
        try {
          await api('/api/sandbox/reset', { method: 'POST', body: { activate: true } });
          ctx.state.activeDeskId = 'desk-sandbox';
          await ctx.refreshDesks();
          toast('Sandbox Desk reset to a clean baseline.', 'ok');
          renderBranches(container, ctx);
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-remove-desk]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const did = btn.dataset.removeDesk;
        if (!window.confirm(`Remove isolated worktree Desk ${did}? Uncommitted changes in that worktree will prevent removal unless clean.`)) {
          return;
        }
        try {
          await api('/api/desks/remove', { method: 'POST', body: { desk_id: did } });
          await ctx.refreshDesks();
          toast(`Removed Desk ${did}.`, 'ok');
          renderBranches(container, ctx);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  paint();
}
