/** Assignments & My Courses Dashboard (Partner Enablement workflow). */

import { api, esc, toast, openModal, statusPillClass, priorityPillClass, formatShortDate } from '../api.js';
import { iconBtn, svgIcon } from '../icons.js';

const STAGES = [
  { id: 'outline', label: '0. Outline' },
  { id: 'research', label: '1. Research notes' },
  { id: 'authoring', label: '2. Build HTML5' },
  { id: 'peer_review', label: '3. Peer review' },
  { id: 'ready_to_bundle', label: '4. Bundle & publish' },
  { id: 'published', label: 'Published' },
];

export async function renderDashboard(container, ctx) {
  const desk = ctx.getActiveDesk();
  const deskId = desk ? desk.id : '';

  const [asgnData, coursesData] = await Promise.all([
    api('/api/assignments?workflow_id=partner_enablement'),
    api(`/api/courses?desk_id=${encodeURIComponent(deskId)}`),
  ]);

  const assignments = asgnData.assignments || [];
  const members = asgnData.members || [];
  const memberById = Object.fromEntries(members.map((m) => [m.id, m]));
  const courses = coursesData.courses || [];
  ctx.state.coursesCache = courses;

  const activeCount = assignments.filter((a) => a.status !== 'published').length;
  const dirtyCourses = courses.filter((c) => c.changed_files_count > 0).length;

  let courseFilter = '';
  let assigneeFilter = '';

  function openAssignmentModal(existing = null, prefillCourse = null) {
    const a = existing || {
      course_code: prefillCourse ? prefillCourse.course_code : '',
      course_title: prefillCourse ? prefillCourse.title : '',
      desk_id: deskId,
      branch_name: desk ? desk.branch : '',
      assignee_id: members[0]?.id || 'tm-jafitzgerald',
      reviewer_id: '',
      stage: 'authoring',
      status: 'in_progress',
      priority: 'P1',
      due_date: '',
      drive_folder_url: '',
      course_map_url: '',
      planning_doc_url: '',
      notes: '',
    };

    const memberOpts = members
      .map((m) => `<option value="${esc(m.id)}" ${m.id === a.assignee_id ? 'selected' : ''}>${esc(m.name)} (${esc(m.ldap)})</option>`)
      .join('');
    const reviewerOpts = ['<option value="">None assigned</option>']
      .concat(members.map((m) => `<option value="${esc(m.id)}" ${m.id === a.reviewer_id ? 'selected' : ''}>${esc(m.name)} (${esc(m.ldap)})</option>`))
      .join('');
    const stageOpts = STAGES
      .map((s) => `<option value="${esc(s.id)}" ${s.id === a.stage ? 'selected' : ''}>${esc(s.label)}</option>`)
      .join('');
    const deskOpts = ctx.state.desks
      .map((d) => `<option value="${esc(d.id)}" ${d.id === a.desk_id ? 'selected' : ''}>${esc(d.label)}</option>`)
      .join('');

    openModal({
      title: existing ? `Edit assignment: ${existing.course_code}` : 'Assign a Partner Enablement course',
      bodyHtml: `
        <form id="asgn-form" class="form-grid">
          <div class="form-field">
            <label class="form-label" for="af-code">Course code</label>
            <input id="af-code" class="input mono" required placeholder="P-ECXAT-A" value="${esc(a.course_code)}" />
          </div>
          <div class="form-field">
            <label class="form-label" for="af-priority">Priority</label>
            <select id="af-priority" class="select-input">
              ${['P0', 'P1', 'P2'].map((p) => `<option value="${p}" ${a.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select>
          </div>
          <div class="form-field full">
            <label class="form-label" for="af-title">Course title (Title Case)</label>
            <input id="af-title" class="input" required placeholder="Extend CX Agents with Tools, Agents, and MCPs" value="${esc(a.course_title)}" />
          </div>
          <div class="form-field">
            <label class="form-label" for="af-assignee">Assigned ID</label>
            <select id="af-assignee" class="select-input">${memberOpts}</select>
          </div>
          <div class="form-field">
            <label class="form-label" for="af-reviewer">Peer reviewer</label>
            <select id="af-reviewer" class="select-input">${reviewerOpts}</select>
          </div>
          <div class="form-field">
            <label class="form-label" for="af-stage">Pipeline stage</label>
            <select id="af-stage" class="select-input">${stageOpts}</select>
          </div>
          <div class="form-field">
            <label class="form-label" for="af-status">Status</label>
            <select id="af-status" class="select-input">
              ${['assigned', 'in_progress', 'peer_review', 'ready_to_bundle', 'published']
                .map((st) => `<option value="${st}" ${a.status === st ? 'selected' : ''}>${st.replace(/_/g, ' ')}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="af-desk">Linked Git Desk</label>
            <select id="af-desk" class="select-input">${deskOpts}</select>
          </div>
          <div class="form-field">
            <label class="form-label" for="af-due">Target due date</label>
            <input id="af-due" type="date" class="input" value="${esc(a.due_date)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="af-drive">Google Drive folder URL</label>
            <input id="af-drive" class="input" placeholder="https://drive.google.com/drive/folders/..." value="${esc(a.drive_folder_url)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="af-map">Course Map Sheet URL</label>
            <input id="af-map" class="input" placeholder="https://docs.google.com/spreadsheets/d/..." value="${esc(a.course_map_url)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="af-notes">Handoff notes</label>
            <textarea id="af-notes" class="textarea" placeholder="Scope notes, SME contacts, or branch details">${esc(a.notes)}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        ${existing ? '<button type="button" class="btn btn-danger" id="af-delete-btn">Delete assignment</button>' : ''}
        <button type="button" class="btn" data-modal-close="1">Cancel</button>
        <button type="button" class="btn btn-primary" id="af-save-btn">Save assignment</button>
      `,
      onMount: (root, close) => {
        root.querySelector('#af-save-btn')?.addEventListener('click', async () => {
          const chosenDeskId = root.querySelector('#af-desk').value;
          const chosenDesk = ctx.state.desks.find((d) => d.id === chosenDeskId);
          try {
            await api('/api/assignments', {
              method: 'POST',
              body: {
                id: existing ? existing.id : '',
                workflow_id: 'partner_enablement',
                course_code: root.querySelector('#af-code').value.trim().toUpperCase(),
                course_title: root.querySelector('#af-title').value.trim(),
                desk_id: chosenDeskId,
                branch_name: chosenDesk ? chosenDesk.branch : '',
                assignee_id: root.querySelector('#af-assignee').value,
                reviewer_id: root.querySelector('#af-reviewer').value,
                stage: root.querySelector('#af-stage').value,
                status: root.querySelector('#af-status').value,
                priority: root.querySelector('#af-priority').value,
                due_date: root.querySelector('#af-due').value,
                drive_folder_url: root.querySelector('#af-drive').value.trim(),
                course_map_url: root.querySelector('#af-map').value.trim(),
                notes: root.querySelector('#af-notes').value.trim(),
              },
            });
            toast('Course assignment saved.', 'ok');
            close();
            renderDashboard(container, ctx);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        root.querySelector('#af-delete-btn')?.addEventListener('click', async () => {
          try {
            await api(`/api/assignments/${encodeURIComponent(existing.id)}`, { method: 'DELETE' });
            toast('Assignment removed.', 'ok');
            close();
            renderDashboard(container, ctx);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openTeamModal() {
    openModal({
      title: 'Manage ID team roster',
      bodyHtml: `
        <div class="table-wrap" style="margin-bottom:16px;">
          <table class="data-table">
            <thead><tr><th>Name</th><th>LDAP</th><th>Role</th></tr></thead>
            <tbody>
              ${members.map((m) => `<tr><td>${esc(m.name)}</td><td class="mono">${esc(m.ldap)}</td><td>${esc(m.role)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <h3>Add instructional designer or reviewer</h3>
        <div class="form-grid" style="margin-top:10px;">
          <div class="form-field">
            <label class="form-label" for="tm-name">Full name</label>
            <input id="tm-name" class="input" placeholder="Alex Rivera" />
          </div>
          <div class="form-field">
            <label class="form-label" for="tm-ldap">LDAP</label>
            <input id="tm-ldap" class="input mono" placeholder="arivera" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="tm-role">Role</label>
            <input id="tm-role" class="input" value="Instructional Designer" />
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" data-modal-close="1">Close</button>
        <button type="button" class="btn btn-primary" id="tm-add-btn">Add team member</button>
      `,
      onMount: (root, close) => {
        root.querySelector('#tm-add-btn')?.addEventListener('click', async () => {
          try {
            await api('/api/team', {
              method: 'POST',
              body: {
                name: root.querySelector('#tm-name').value.trim(),
                ldap: root.querySelector('#tm-ldap').value.trim(),
                role: root.querySelector('#tm-role').value.trim(),
              },
            });
            toast('Team member added to roster.', 'ok');
            close();
            renderDashboard(container, ctx);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function paint() {
    const filteredAssignments = assigneeFilter
      ? assignments.filter((a) => a.assignee_id === assigneeFilter || a.reviewer_id === assigneeFilter)
      : assignments;

    const q = courseFilter.trim().toLowerCase();
    const filteredCourses = q
      ? courses.filter(
          (c) =>
            c.course_code.toLowerCase().includes(q) ||
            c.title.toLowerCase().includes(q) ||
            (c.scenario_company || '').toLowerCase().includes(q),
        )
      : courses;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Partner Enablement assignments & courses</h1>
          <p class="page-subtitle">Assign courses to IDs, open any branch in the Rise-style Course Builder, or launch 3-lens Peer Review.</p>
        </div>
        <div class="header-actions">
          ${iconBtn({ icon: 'users', tip: `Manage ID team roster (${members.length})`, id: 'dash-team-btn', badge: members.length })}
          ${iconBtn({ icon: 'branch', tip: 'Download branch or manage Git Desks', id: 'dash-branches-btn', variant: 'tonal' })}
          ${iconBtn({ icon: 'plus', tip: 'Assign an existing course to an ID', id: 'dash-assign-btn', variant: 'tonal' })}
          <button type="button" class="btn btn-primary" id="dash-new-course-btn">${svgIcon('plus', 16)} Create course</button>
        </div>
      </div>

      ${
        desk && desk.is_sandbox
          ? `<div class="notice notice-ok">
              <div><strong>Sandbox Desk active (local only, no GitHub remote):</strong> Experiment freely with <span class="mono">P-SANDBOX-A</span> or <span class="mono">P-DEMO-A</span>. Your live courses on Desk 1 and Desk 2 cannot be affected.</div>
              ${iconBtn({ icon: 'refresh', tip: 'Reset Sandbox Desk to clean baseline', id: 'dash-reset-sandbox-btn', variant: 'tonal' })}
            </div>`
          : desk && desk.is_protected
          ? `<div class="notice notice-info">
              <div><strong>Read-only Desk 1 active (${esc(desk.branch)}):</strong> You can browse and preview courses safely. Switch to the Sandbox Desk or a writable worktree Desk to edit or create courses.</div>
              <button type="button" class="btn btn-sm btn-primary" id="notice-branches-btn">Open Branches & desks</button>
            </div>`
          : ''
      }

      <div class="stats-strip">
        <div class="stat-card">
          <div class="stat-value">${activeCount}</div>
          <div class="stat-label">Active course assignments</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${courses.length}</div>
          <div class="stat-label">Courses in active Desk</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${dirtyCourses}</div>
          <div class="stat-label">Courses with local edits</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${ctx.state.desks.length}</div>
          <div class="stat-label">Git worktree Desks</div>
        </div>
      </div>

      <section class="section-block">
        <div class="section-bar">
          <h2>Assigned courses queue (${filteredAssignments.length})</h2>
          <div style="display:flex;gap:8px;align-items:center;">
            <label for="dash-assignee-filter" class="sr-only">Filter by team member</label>
            <select id="dash-assignee-filter" class="select-input" style="width:auto;min-width:190px;">
              <option value="">All team members</option>
              ${members.map((m) => `<option value="${esc(m.id)}" ${assigneeFilter === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${
          filteredAssignments.length === 0
            ? `<div class="empty-state">
                <p>No course assignments tracked yet.</p>
                <button type="button" class="btn btn-primary" id="empty-assign-btn">Assign a course from this Desk</button>
              </div>`
            : `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Assigned ID</th>
                      <th>Reviewer</th>
                      <th>Stage & status</th>
                      <th>Branch</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredAssignments
                      .map((a) => {
                        const asgn = memberById[a.assignee_id];
                        const rev = memberById[a.reviewer_id];
                        const stg = STAGES.find((s) => s.id === a.stage)?.label || a.stage;
                        return `
                          <tr>
                            <td>
                              <div><span class="mono" style="font-weight:600;">${esc(a.course_code)}</span> <span class="pill ${priorityPillClass(a.priority)}">${esc(a.priority)}</span></div>
                              <div style="margin-top:2px;font-weight:500;">${esc(a.course_title)}</div>
                              ${a.due_date ? `<div class="field-hint">Due: ${esc(a.due_date)}</div>` : ''}
                            </td>
                            <td>${esc(asgn ? asgn.name : a.assignee_id || 'Unassigned')}</td>
                            <td>${esc(rev ? rev.name : 'None')}</td>
                            <td>
                              <div>${esc(stg)}</div>
                              <span class="pill ${statusPillClass(a.status)}" style="margin-top:4px;">${esc(a.status.replace(/_/g, ' '))}</span>
                            </td>
                            <td class="mono">${esc(a.branch_name || 'current')}</td>
                            <td>
                              <div class="icon-btn-group">
                                ${iconBtn({ icon: 'wysiwyg', tip: 'Open in Course Builder', variant: 'primary', attrs: `data-open-course="${esc(a.course_code)}" data-open-desk="${esc(a.desk_id)}"` })}
                                ${iconBtn({ icon: 'shield', tip: 'Open Peer Review Studio', variant: 'tonal', attrs: `data-review-course="${esc(a.course_code)}" data-open-desk="${esc(a.desk_id)}"` })}
                                ${iconBtn({ icon: 'edit', tip: 'Edit assignment details', attrs: `data-edit-asgn="${esc(a.id)}"` })}
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </section>

      <section class="section-block">
        <div class="section-bar">
          <h2>Repository courses in ${esc(desk ? desk.label : 'active Desk')} (${filteredCourses.length})</h2>
          <input id="dash-course-search" type="search" class="input" style="max-width:300px;" placeholder="Filter by code, title, or Cymbal brand" value="${esc(courseFilter)}" />
        </div>

        ${
          filteredCourses.length === 0
            ? '<div class="empty-state">No courses matched your filter in this Desk.</div>'
            : `<div class="card-grid">
                ${filteredCourses
                  .map(
                    (c) => `
                  <article class="card">
                    <div class="card-title-row">
                      <div>
                        <div class="mono" style="font-size:13.5px;color:var(--primary);font-weight:600;">${esc(c.course_code)}</div>
                        <h3 style="margin-top:2px;">${esc(c.title)}</h3>
                      </div>
                      ${c.changed_files_count > 0 ? `<span class="pill pill-p1">${c.changed_files_count} edited</span>` : ''}
                    </div>
                    <div class="card-meta">
                      <span>${c.html_count} HTML pages</span>
                      <span>${c.notes_count} notes</span>
                      ${c.level ? `<span class="pill pill-writing">${esc(c.level)}</span>` : ''}
                      ${c.has_bundle ? '<span class="pill pill-ok">Bundled</span>' : ''}
                    </div>
                    <div class="card-actions" style="justify-content:space-between;align-items:center;">
                      <button type="button" class="btn btn-sm btn-primary" data-open-course="${esc(c.course_code)}">Open builder</button>
                      <div class="icon-btn-group">
                        ${iconBtn({ icon: 'shield', tip: 'Open 3-lens Peer Review Studio', variant: 'tonal', attrs: `data-review-course="${esc(c.course_code)}"` })}
                        ${iconBtn({ icon: 'upload', tip: 'Bundle & publish (Stage 4)', attrs: `data-publish-course="${esc(c.course_code)}"` })}
                        ${iconBtn({ icon: 'users', tip: 'Assign course to an ID', attrs: `data-assign-course="${esc(c.course_code)}"` })}
                      </div>
                    </div>
                  </article>
                `,
                  )
                  .join('')}
              </div>`
        }
      </section>

      ${
        (asgnData.activity || []).length > 0
          ? `<section class="section-block">
              <h2 style="margin-bottom:10px;">Recent studio activity</h2>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Time</th><th>Course</th><th>Action</th><th>Details</th></tr></thead>
                  <tbody>
                    ${asgnData.activity
                      .slice(0, 8)
                      .map(
                        (act) => `
                      <tr>
                        <td class="mono" style="white-space:nowrap;">${esc(formatShortDate(act.created_at))}</td>
                        <td class="mono">${esc(act.course_code || 'workspace')}</td>
                        <td>${esc(act.action.replace(/_/g, ' '))}</td>
                        <td>${esc(act.detail)}</td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </section>`
          : ''
      }
    `;

    container.querySelector('#dash-team-btn')?.addEventListener('click', openTeamModal);
    container.querySelector('#dash-reset-sandbox-btn')?.addEventListener('click', async (ev) => {
      if (!window.confirm('Reset Sandbox Desk back to a clean baseline? Live courses on Desk 1 and Desk 2 are never affected.')) return;
      ev.currentTarget.disabled = true;
      try {
        await api('/api/sandbox/reset', { method: 'POST', body: { activate: true } });
        ctx.state.activeDeskId = 'desk-sandbox';
        await ctx.refreshDesks();
        toast('Sandbox Desk reset to a clean baseline.', 'ok');
        renderDashboard(container, ctx);
      } catch (err) {
        toast(err.message, 'error');
        ev.currentTarget.disabled = false;
      }
    });
    container.querySelector('#dash-branches-btn')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'branches'));
    container.querySelector('#notice-branches-btn')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'branches'));
    container.querySelector('#dash-assign-btn')?.addEventListener('click', () => openAssignmentModal(null, null));
    container.querySelector('#empty-assign-btn')?.addEventListener('click', () => openAssignmentModal(null, courses[0] || null));
    container.querySelector('#dash-new-course-btn')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'new_course'));

    container.querySelector('#dash-assignee-filter')?.addEventListener('change', (ev) => {
      assigneeFilter = ev.target.value;
      paint();
    });
    const searchEl = container.querySelector('#dash-course-search');
    searchEl?.addEventListener('input', (ev) => {
      courseFilter = ev.target.value;
      paint();
      const refreshed = container.querySelector('#dash-course-search');
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(courseFilter.length, courseFilter.length);
      }
    });

    async function maybeSwitchDesk(targetDeskId) {
      if (targetDeskId && targetDeskId !== ctx.state.activeDeskId && ctx.state.desks.some((d) => d.id === targetDeskId)) {
        await api('/api/desks/select', { method: 'POST', body: { desk_id: targetDeskId } });
        ctx.state.activeDeskId = targetDeskId;
        await ctx.refreshDesks();
      }
    }

    container.querySelectorAll('[data-open-course]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await maybeSwitchDesk(btn.dataset.openDesk);
        ctx.navigate('partner_enablement', 'course_outline', { courseCode: btn.dataset.openCourse });
      });
    });
    container.querySelectorAll('[data-review-course]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await maybeSwitchDesk(btn.dataset.openDesk);
        ctx.navigate('partner_enablement', 'peer_review', { courseCode: btn.dataset.reviewCourse });
      });
    });
    container.querySelectorAll('[data-publish-course]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.navigate('partner_enablement', 'publish', { courseCode: btn.dataset.publishCourse });
      });
    });
    container.querySelectorAll('[data-assign-course]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = courses.find((x) => x.course_code === btn.dataset.assignCourse);
        openAssignmentModal(null, c || null);
      });
    });
    container.querySelectorAll('[data-edit-asgn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const existing = assignments.find((x) => x.id === btn.dataset.editAsgn);
        if (existing) openAssignmentModal(existing);
      });
    });
  }

  paint();
}
