/** 3-Lens Peer Review Studio (Writing, Graphics/UX, Technical Accuracy). */

import { api, esc, toast, openModal, priorityPillClass, statusPillClass } from '../api.js';
import { iconBtn, iconLink, svgIcon } from '../icons.js';

const STATUSES = ['Open', 'In progress', 'Resolved', 'Needs TA check', 'Not an issue'];

export async function renderPeerReview(container, ctx, courseCode) {
  const desk = ctx.getActiveDesk();
  const deskId = desk ? desk.id : '';
  const listData = await api(`/api/courses?desk_id=${encodeURIComponent(deskId)}`);
  const courses = listData.courses || [];

  if (!courseCode && courses.length > 0) {
    courseCode = courses[0].course_code;
    ctx.state.selectedCourseCode = courseCode;
    ctx.renderSidebar();
  }
  if (!courseCode) {
    container.innerHTML = '<div class="empty-state">No courses available in the active Desk for peer review.</div>';
    return;
  }

  const detail = await api(`/api/courses/${encodeURIComponent(courseCode)}/detail?desk_id=${encodeURIComponent(deskId)}`);
  let selectedPage = detail.pages[0]?.filename || '';
  let statusFilter = 'Open';
  let lensFilter = '';
  let activeFindingId = '';
  let previewNonce = Date.now();
  let prData = await api(`/api/peer-review/findings?course_code=${encodeURIComponent(courseCode)}`);

  async function reloadFindings() {
    prData = await api(`/api/peer-review/findings?course_code=${encodeURIComponent(courseCode)}`);
  }

  function highlightInPreview(finding) {
    const iframe = container.querySelector('#pr-preview-iframe');
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(
        {
          type: 'cls-studio-highlight-anchor',
          selector: finding.anchor_selector || '',
          text: finding.anchor_text || finding.location || '',
        },
        '*',
      );
    }
  }

  function openAddFindingModal() {
    openModal({
      title: `Add peer review finding (${courseCode})`,
      bodyHtml: `
        <div class="form-grid">
          <div class="form-field full">
            <label class="form-label" for="pf-page">Lesson page</label>
            <select id="pf-page" class="select-input">
              ${detail.pages.map((p) => `<option value="${esc(p.filename)}" ${p.filename === selectedPage ? 'selected' : ''}>${esc(p.title)} (${esc(p.filename)})</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-lens">Review lens</label>
            <select id="pf-lens" class="select-input">
              <option value="writing">Writing (CLS style & pedagogy)</option>
              <option value="graphics_ux">Graphics, visuals & interactive UX</option>
              <option value="technical">Technical accuracy</option>
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-prio">Priority</label>
            <select id="pf-prio" class="select-input">
              <option value="P0">P0 (High priority)</option>
              <option value="P1" selected>P1 (Medium priority)</option>
              <option value="P2">P2 (Low priority)</option>
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-loc">Location on page</label>
            <input id="pf-loc" class="input" placeholder="Section 2, FAQ 1, or Learning objectives" />
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-anchor">Exact text to highlight</label>
            <input id="pf-anchor" class="input" placeholder="Short quote for scroll-and-highlight" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="pf-issue">Issue (plain language, zero em dashes)</label>
            <textarea id="pf-issue" class="textarea" placeholder="Describe what could be clearer or needs correction."></textarea>
          </div>
          <div class="form-field full">
            <label class="form-label" for="pf-rec">Suggested solution</label>
            <textarea id="pf-rec" class="textarea" placeholder="Suggest a constructive, actionable fix."></textarea>
          </div>
          <div class="form-field full">
            <label class="form-label" for="pf-src">Official Google Cloud doc link (optional 1-to-1 source)</label>
            <input id="pf-src" class="input" placeholder="https://docs.cloud.google.com/..." />
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" data-modal-close="1">Cancel</button>
        <button type="button" class="btn btn-primary" id="pf-save-btn">Add finding</button>
      `,
      onMount: (root, close) => {
        root.querySelector('#pf-save-btn')?.addEventListener('click', async () => {
          const lens = root.querySelector('#pf-lens').value;
          const catMap = { writing: 'Writing', graphics_ux: 'Component', technical: 'Technical' };
          try {
            await api('/api/peer-review/findings', {
              method: 'POST',
              body: {
                course_code: courseCode,
                desk_id: deskId,
                page_filename: root.querySelector('#pf-page').value,
                lens,
                category: catMap[lens] || 'Writing',
                priority: root.querySelector('#pf-prio').value,
                location: root.querySelector('#pf-loc').value.trim(),
                anchor_text: root.querySelector('#pf-anchor').value.trim(),
                issue: root.querySelector('#pf-issue').value.trim(),
                recommendation: root.querySelector('#pf-rec').value.trim(),
                source_url: root.querySelector('#pf-src').value.trim(),
                status: 'Open',
              },
            });
            await reloadFindings();
            toast('Added finding to Peer Review Studio.', 'ok');
            close();
            paint();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function paint() {
    const summary = prData.summary || { total: 0, open_total: 0, open_by_priority: { P0: 0, P1: 0, P2: 0 }, by_status: {}, open_by_page: {} };
    const allFindings = prData.findings || [];
    const visible = allFindings.filter((f) => {
      if (selectedPage && f.page_filename !== selectedPage) return false;
      if (statusFilter && f.status !== statusFilter) return false;
      if (lensFilter && f.lens !== lensFilter) return false;
      return true;
    });

    const previewSrc = selectedPage
      ? `/preview/${encodeURIComponent(deskId)}/${encodeURIComponent(courseCode)}/${encodeURIComponent(selectedPage)}?v=${previewNonce}`
      : '';

    container.innerHTML = `
      <div class="rise-toolbar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <strong>Peer Review Studio</strong>
          <select id="pr-course-select" class="select-input" style="width:auto;min-width:170px;">
            ${courses.map((c) => `<option value="${esc(c.course_code)}" ${c.course_code === courseCode ? 'selected' : ''}>${esc(c.course_code)}</option>`).join('')}
          </select>
          <select id="pr-page-select" class="select-input" style="width:auto;min-width:260px;">
            ${detail.pages
              .map((p) => {
                const cnt = (summary.open_by_page && summary.open_by_page[p.filename]) || 0;
                return `<option value="${esc(p.filename)}" ${p.filename === selectedPage ? 'selected' : ''}>${esc(p.title)} (${cnt} open)</option>`;
              })
              .join('')}
          </select>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${iconBtn({ icon: 'shield', tip: 'Run CLS 3-lens auto-audit on this page', id: 'pr-auto-audit-btn', variant: 'tonal' })}
          ${prData.hub_import_available ? iconBtn({ icon: 'import_icon', tip: 'Import existing findings from CLS ID Hub', id: 'pr-import-hub-btn', variant: 'tonal' }) : ''}
          ${iconLink({ icon: 'download', tip: 'Export 4-table Markdown report', href: `/api/peer-review/export?course_code=${encodeURIComponent(courseCode)}&format=markdown` })}
          ${iconLink({ icon: 'diff', tip: 'Export findings CSV for Google Sheets', href: `/api/peer-review/export?course_code=${encodeURIComponent(courseCode)}&format=csv` })}
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button type="button" class="btn btn-sm btn-primary" id="pr-add-btn">${svgIcon('plus', 16)} Add finding</button>
        </div>
      </div>

      <div class="stats-strip" style="margin-bottom:14px;">
        <div class="stat-card"><div class="stat-value">${summary.open_total}</div><div class="stat-label">Open findings (course)</div></div>
        <div class="stat-card"><div class="stat-value">${summary.open_by_priority.P0}</div><div class="stat-label">Open P0 high priority</div></div>
        <div class="stat-card"><div class="stat-value">${summary.by_status['Resolved'] || 0}</div><div class="stat-label">Resolved</div></div>
        <div class="stat-card"><div class="stat-value">${summary.by_status['Needs TA check'] || 0}</div><div class="stat-label">Needs TA check</div></div>
      </div>

      <div class="pr-split">
        <div class="preview-dock" style="height:calc(100vh - 250px);">
          <div class="preview-dock-bar">
            <span class="mono" style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(selectedPage)}</span>
            <div class="icon-btn-group">
              ${iconBtn({ icon: 'wysiwyg', tip: 'Edit lesson in Rise WYSIWYG Editor', id: 'pr-open-editor-btn', variant: 'tonal' })}
              ${iconLink({ icon: 'external', tip: 'Open lesson in new browser tab', href: previewSrc })}
            </div>
          </div>
          <div class="preview-frame-stage">
            <iframe id="pr-preview-iframe" class="preview-iframe" src="${esc(previewSrc)}" title="Peer review lesson preview"></iframe>
          </div>
        </div>

        <div class="pr-findings-col" style="height:calc(100vh - 250px);">
          <div class="pr-filter-bar">
            <select id="pr-status-filter" class="select-input" style="width:auto;">
              <option value="" ${statusFilter === '' ? 'selected' : ''}>All statuses</option>
              ${STATUSES.map((s) => `<option value="${esc(s)}" ${statusFilter === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
            <select id="pr-lens-filter" class="select-input" style="width:auto;">
              <option value="" ${lensFilter === '' ? 'selected' : ''}>All 3 lenses</option>
              <option value="writing" ${lensFilter === 'writing' ? 'selected' : ''}>Writing</option>
              <option value="graphics_ux" ${lensFilter === 'graphics_ux' ? 'selected' : ''}>Graphics & UX</option>
              <option value="technical" ${lensFilter === 'technical' ? 'selected' : ''}>Technical accuracy</option>
            </select>
            <span class="field-hint">${visible.length} shown</span>
          </div>

          <div class="pr-list">
            ${
              visible.length === 0
                ? `<div class="empty-state">
                    <p>No findings match this filter on this page.</p>
                    <p class="field-hint">Click <strong>Run CLS 3-lens audit</strong> to scan automatically or <strong>Add finding</strong> to log a manual review item.</p>
                  </div>`
                : visible
                    .map((f) => {
                      const lensPill = f.lens === 'technical' ? 'pill-tech' : f.lens === 'graphics_ux' ? 'pill-comp' : 'pill-writing';
                      return `
                        <article class="finding-card ${activeFindingId === f.id ? 'is-active' : ''}" data-card-fid="${esc(f.id)}">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                            <div style="display:flex;gap:5px;flex-wrap:wrap;">
                              <span class="pill ${priorityPillClass(f.priority)}">${esc(f.priority)}</span>
                              <span class="pill ${lensPill}">${esc(f.category)}</span>
                              <span class="pill ${statusPillClass(f.status)}">${esc(f.status)}</span>
                            </div>
                            <span class="mono field-hint">${esc(f.id)}</span>
                          </div>
                          ${f.location ? `<div class="field-hint"><strong>Location:</strong> ${esc(f.location)}</div>` : ''}
                          <div>${esc(f.issue)}</div>
                          ${f.recommendation ? `<div class="field-hint"><strong>Suggested solution:</strong> ${esc(f.recommendation)}</div>` : ''}
                          ${f.source_url ? `<div><a href="${esc(f.source_url)}" target="_blank" rel="noopener">Official source doc</a></div>` : ''}
                          ${f.resolution_note ? `<div class="field-hint"><strong>Resolution:</strong> ${esc(f.resolution_note)}</div>` : ''}
                          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
                            ${iconBtn({ icon: 'locate', tip: 'Highlight anchor in lesson preview', size: 'xs', attrs: `data-locate-fid="${esc(f.id)}"` })}
                            ${
                              f.autofix_code && f.status === 'Open' && detail.desk.writable
                                ? iconBtn({ icon: 'wand', tip: 'Apply safe autofix with Undo snapshot', size: 'xs', variant: 'primary', attrs: `data-autofix-fid="${esc(f.id)}"` })
                                : ''
                            }
                            <select class="select-input" style="width:auto;padding:4px 8px;font-size:13px;" data-status-fid="${esc(f.id)}" aria-label="Finding status">
                              ${STATUSES.map((s) => `<option value="${esc(s)}" ${f.status === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
                            </select>
                            ${iconBtn({ icon: 'trash', tip: 'Delete finding', size: 'xs', variant: 'danger', attrs: `data-delete-fid="${esc(f.id)}"` })}
                          </div>
                        </article>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    container.querySelector('#pr-course-select')?.addEventListener('change', (ev) => {
      ctx.navigate('partner_enablement', 'peer_review', { courseCode: ev.target.value });
    });
    container.querySelector('#pr-page-select')?.addEventListener('change', (ev) => {
      selectedPage = ev.target.value;
      paint();
    });
    container.querySelector('#pr-status-filter')?.addEventListener('change', (ev) => {
      statusFilter = ev.target.value;
      paint();
    });
    container.querySelector('#pr-lens-filter')?.addEventListener('change', (ev) => {
      lensFilter = ev.target.value;
      paint();
    });
    container.querySelector('#pr-open-editor-btn')?.addEventListener('click', () => {
      ctx.navigate('partner_enablement', 'lesson_editor', { courseCode, filename: selectedPage });
    });
    container.querySelector('#pr-add-btn')?.addEventListener('click', openAddFindingModal);

    container.querySelector('#pr-auto-audit-btn')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const res = await api('/api/peer-review/audit', {
          method: 'POST',
          body: { desk_id: deskId, course_code: courseCode, page_filename: selectedPage },
        });
        await reloadFindings();
        toast(`Audit complete: added ${res.added_findings} new finding(s).`, 'ok');
        paint();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });

    container.querySelector('#pr-import-hub-btn')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const res = await api('/api/peer-review/import-hub', {
          method: 'POST',
          body: { desk_id: deskId, course_code: courseCode },
        });
        await reloadFindings();
        toast(`Imported ${res.imported} finding(s) from CLS ID Hub.`, 'ok');
        paint();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });

    container.querySelectorAll('[data-locate-fid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = allFindings.find((x) => x.id === btn.dataset.locateFid);
        if (!f) return;
        activeFindingId = f.id;
        highlightInPreview(f);
        container.querySelectorAll('.finding-card').forEach((c) => c.classList.toggle('is-active', c.dataset.cardFid === f.id));
      });
    });

    container.querySelectorAll('[data-autofix-fid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api('/api/peer-review/autofix', {
            method: 'POST',
            body: { desk_id: deskId, finding_id: btn.dataset.autofixFid },
          });
          await reloadFindings();
          previewNonce = Date.now();
          toast(res.note || 'Applied safe autofix with Undo snapshot.', 'ok');
          paint();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-status-fid]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const f = allFindings.find((x) => x.id === sel.dataset.statusFid);
        if (!f) return;
        try {
          await api('/api/peer-review/findings', {
            method: 'POST',
            body: {
              id: f.id,
              course_code: f.course_code,
              page_filename: f.page_filename,
              issue: f.issue,
              status: sel.value,
            },
          });
          await reloadFindings();
          toast(`Updated ${f.id} to ${sel.value}.`, 'ok');
          paint();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-delete-fid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/peer-review/findings/${encodeURIComponent(btn.dataset.deleteFid)}`, { method: 'DELETE' });
          await reloadFindings();
          toast('Deleted finding.', 'ok');
          paint();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  paint();
}
