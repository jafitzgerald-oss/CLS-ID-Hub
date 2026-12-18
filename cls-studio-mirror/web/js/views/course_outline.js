/** Articulate Rise-style Course Builder Home (Outline, Manifest, Research Notes, Assets). */

import { api, esc, toast, openModal } from '../api.js';
import { iconBtn, iconLink, svgIcon } from '../icons.js';

export async function renderCourseOutline(container, ctx, courseCode) {
  const desk = ctx.getActiveDesk();
  const deskId = desk ? desk.id : '';

  if (!courseCode) {
    const listData = await api(`/api/courses?desk_id=${encodeURIComponent(deskId)}`);
    const courses = listData.courses || [];
    if (courses.length > 0) {
      courseCode = courses[0].course_code;
      ctx.state.selectedCourseCode = courseCode;
      ctx.renderSidebar();
    } else {
      container.innerHTML = `
        <div class="empty-state">
          <h2>No course selected</h2>
          <p>Select a course from Assignments & courses or create a new course first.</p>
          <button type="button" class="btn btn-primary" id="co-go-new">Create new course</button>
        </div>
      `;
      container.querySelector('#co-go-new')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'new_course'));
      return;
    }
  }

  const detail = await api(`/api/courses/${encodeURIComponent(courseCode)}/detail?desk_id=${encodeURIComponent(deskId)}`);
  const cinfo = (detail.manifest && detail.manifest.course) || {};
  const courseTitle = cinfo.title || courseCode;

  let activeTab = 'lessons';
  let activeNoteFile = detail.notes[0]?.filename || '';
  let activeNoteContent = '';
  let noteLoadedFor = '';

  async function loadSelectedNote() {
    if (!activeNoteFile) return;
    if (noteLoadedFor === activeNoteFile) return;
    const data = await api(
      `/api/courses/${encodeURIComponent(courseCode)}/notes/${encodeURIComponent(activeNoteFile)}?desk_id=${encodeURIComponent(deskId)}`,
    );
    activeNoteContent = data.content || '';
    noteLoadedFor = activeNoteFile;
  }

  function openAddLessonModal() {
    openModal({
      title: `Add new lesson to ${courseCode}`,
      bodyHtml: `
        <div class="form-grid">
          <div class="form-field full">
            <label class="form-label" for="al-title">Lesson title (Sentence case)</label>
            <input id="al-title" class="input" placeholder="Secure remote tool integrations" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="al-overview">Short overview</label>
            <textarea id="al-overview" class="textarea" placeholder="Explain what learners build and verify in this lesson."></textarea>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" data-modal-close="1">Cancel</button>
        <button type="button" class="btn btn-primary" id="al-create-btn">Create canonical HTML5 lesson</button>
      `,
      onMount: (root, close) => {
        root.querySelector('#al-create-btn')?.addEventListener('click', async () => {
          const title = root.querySelector('#al-title').value.trim();
          const overview = root.querySelector('#al-overview').value.trim();
          try {
            const res = await api(`/api/courses/${encodeURIComponent(courseCode)}/lessons/add`, {
              method: 'POST',
              body: { desk_id: deskId, title, overview },
            });
            toast(`Created ${res.filename}.`, 'ok');
            close();
            ctx.navigate('partner_enablement', 'lesson_editor', { courseCode, filename: res.filename });
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function paint() {
    if (activeTab === 'notes' && activeNoteFile) {
      await loadSelectedNote();
    }

    const stages = [
      { label: '0. Outline & manifest', done: Boolean(detail.manifest && Object.keys(detail.manifest).length) },
      { label: '1. Research notes', done: detail.notes.length > 0 },
      { label: '2. Build HTML5 lessons', done: detail.pages.length > 0 },
      { label: '3. Peer review', done: false },
      { label: '4. GCS bundle & publish', done: detail.bundled_files.length > 0 },
    ];

    let tabBody = '';
    if (activeTab === 'lessons') {
      tabBody = `
        <div class="section-bar">
          <h2>Course pages & lessons (${detail.pages.length})</h2>
          <button type="button" class="btn btn-primary btn-sm" id="co-add-lesson-btn" ${detail.desk.writable ? '' : 'disabled'}>Add new lesson</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Page title & filename</th>
                <th>Type</th>
                <th>Size</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${detail.pages
                .map(
                  (p, i) => `
                <tr>
                  <td class="mono">${i + 1}</td>
                  <td>
                    <div style="font-weight:600;">${esc(p.title)}</div>
                    <div class="mono field-hint">${esc(p.filename)}</div>
                  </td>
                  <td><span class="pill pill-writing">${esc(p.kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))}</span></td>
                  <td class="mono">${esc(p.size_kb)} KB</td>
                  <td>
                    <div class="icon-btn-group">
                      ${iconBtn({ icon: 'wysiwyg', tip: 'Edit in Rise WYSIWYG & Block Editor', variant: 'primary', attrs: `data-edit-page="${esc(p.filename)}"` })}
                      ${iconLink({ icon: 'eye', tip: 'Open Reader Mode preview in new tab', href: `/preview/${encodeURIComponent(deskId)}/${encodeURIComponent(courseCode)}/${encodeURIComponent(p.filename)}` })}
                      ${iconLink({ icon: 'stage', tip: 'Open 16:9 Stage Mode in new tab', variant: 'tonal', href: `/preview/${encodeURIComponent(deskId)}/${encodeURIComponent(courseCode)}/${encodeURIComponent(p.filename)}?stage=1` })}
                    </div>
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeTab === 'manifest') {
      tabBody = `
        <div class="section-bar">
          <h2>Course continuity manifest (<span class="mono">course_manifest.yaml</span>)</h2>
          <button type="button" class="btn btn-primary btn-sm" id="co-save-manifest-btn" ${detail.desk.writable ? '' : 'disabled'}>Save manifest</button>
        </div>
        <p class="field-hint" style="margin-bottom:10px;">Tracks course objectives, scenario company, grounding module, introduced topics, and acronym rules across all lessons.</p>
        <textarea id="co-manifest-yaml" class="textarea textarea-mono" style="min-height:460px;" ${detail.desk.writable ? '' : 'readonly'}>${esc(detail.manifest_raw)}</textarea>
      `;
    } else if (activeTab === 'notes') {
      tabBody = `
        <div class="section-bar">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <h2>Research notes & outline</h2>
            <select id="co-note-select" class="select-input" style="width:auto;min-width:260px;">
              ${detail.notes.map((n) => `<option value="${esc(n.filename)}" ${n.filename === activeNoteFile ? 'selected' : ''}>${esc(n.filename)} (${n.size_kb} KB)</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="co-save-note-btn" ${detail.desk.writable && activeNoteFile ? '' : 'disabled'}>Save Markdown</button>
        </div>
        ${
          detail.notes.length === 0
            ? '<div class="empty-state">No Markdown research notes found in this course folder.</div>'
            : `<textarea id="co-note-editor" class="textarea textarea-mono" style="min-height:460px;" ${detail.desk.writable ? '' : 'readonly'}>${esc(activeNoteContent)}</textarea>`
        }
      `;
    } else if (activeTab === 'assets') {
      tabBody = `
        <div class="section-bar">
          <h2>Course visual assets (${detail.assets.length})</h2>
        </div>
        ${
          detail.assets.length === 0
            ? '<div class="empty-state">No images found under <span class="mono">reference-assets/</span>.</div>'
            : `<div class="asset-grid">
                ${detail.assets
                  .map(
                    (a) => `
                  <div class="asset-card">
                    <img class="asset-thumb" src="/preview/${encodeURIComponent(deskId)}/${encodeURIComponent(courseCode)}/${encodeURIComponent(a.rel_path)}" alt="${esc(a.name)}" loading="lazy" />
                    <div class="mono" style="font-size:12.5px;word-break:break-all;font-weight:600;">${esc(a.name)}</div>
                    <div class="field-hint">${esc(a.rel_path)} (${a.size_kb} KB)</div>
                  </div>
                `,
                  )
                  .join('')}
              </div>`
        }
      `;
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h1>${esc(courseTitle)}</h1>
            <span class="pill pill-info mono">${esc(courseCode)}</span>
          </div>
          <p class="page-subtitle">
            ${esc(detail.desk.label)}${cinfo.level ? ` · ${esc(cinfo.level)}` : ''}${cinfo.estimated_duration_minutes ? ` · ${esc(cinfo.estimated_duration_minutes)} min` : ''}${cinfo.scenario_company ? ` · Scenario: ${esc(cinfo.scenario_company)}` : ''}
          </p>
        </div>
        <div class="header-actions">
          ${iconBtn({ icon: 'shield', tip: 'Open 3-lens Peer Review Studio', id: 'co-go-review', variant: 'tonal' })}
          ${iconBtn({ icon: 'upload', tip: 'Open Stage 4 Bundle & Publish', id: 'co-go-publish', variant: 'tonal' })}
        </div>
      </div>

      ${
        !detail.desk.writable
          ? `<div class="notice notice-warn">
              <div><strong>Read-only mode:</strong> Desk 1 cannot be edited. Switch to a writable worktree Desk to save changes.</div>
              <button type="button" class="btn btn-sm btn-primary" id="co-switch-desk">Open Branches & desks</button>
            </div>`
          : ''
      }

      <div class="stage-bar">
        ${stages.map((s) => `<span class="stage-step ${s.done ? 'is-done' : ''}">${esc(s.label)}</span>`).join('')}
      </div>

      <div class="subtabs">
        ${[
          ['lessons', `Lessons & pages (${detail.pages.length})`],
          ['manifest', 'Course manifest'],
          ['notes', `Research notes (${detail.notes.length})`],
          ['assets', `Visual assets (${detail.assets.length})`],
        ]
          .map(([id, label]) => `<button type="button" class="subtab-btn ${activeTab === id ? 'is-active' : ''}" data-co-tab="${id}">${esc(label)}</button>`)
          .join('')}
      </div>

      <div id="co-tab-panel">${tabBody}</div>
    `;

    container.querySelector('#co-go-review')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'peer_review', { courseCode }));
    container.querySelector('#co-go-publish')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'publish', { courseCode }));
    container.querySelector('#co-switch-desk')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'branches'));

    container.querySelectorAll('[data-co-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.coTab;
        paint();
      });
    });

    container.querySelector('#co-add-lesson-btn')?.addEventListener('click', openAddLessonModal);

    container.querySelectorAll('[data-edit-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.navigate('partner_enablement', 'lesson_editor', { courseCode, filename: btn.dataset.editPage });
      });
    });

    container.querySelector('#co-save-manifest-btn')?.addEventListener('click', async () => {
      const raw = container.querySelector('#co-manifest-yaml')?.value || '';
      try {
        await api(`/api/courses/${encodeURIComponent(courseCode)}/manifest`, {
          method: 'POST',
          body: { desk_id: deskId, raw_yaml: raw },
        });
        detail.manifest_raw = raw;
        toast('Saved course_manifest.yaml with Undo snapshot.', 'ok');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    container.querySelector('#co-note-select')?.addEventListener('change', (ev) => {
      activeNoteFile = ev.target.value;
      paint();
    });

    container.querySelector('#co-save-note-btn')?.addEventListener('click', async () => {
      const content = container.querySelector('#co-note-editor')?.value || '';
      try {
        await api(`/api/courses/${encodeURIComponent(courseCode)}/notes/${encodeURIComponent(activeNoteFile)}`, {
          method: 'POST',
          body: { desk_id: deskId, content },
        });
        activeNoteContent = content;
        toast(`Saved ${activeNoteFile} with Undo snapshot.`, 'ok');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  await paint();
}
