/** Stage 4 Publication View: Readiness Gate, Base64 GCS Bundler, Course Map, and Git Commit. */

import { api, esc, toast } from '../api.js';

export async function renderPublish(container, ctx, courseCode) {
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
    container.innerHTML = '<div class="empty-state">Select a course from Assignments & courses first.</div>';
    return;
  }

  let [readiness, courseMap, gitDiff] = await Promise.all([
    api(`/api/publish/readiness?desk_id=${encodeURIComponent(deskId)}&course_code=${encodeURIComponent(courseCode)}`),
    api(`/api/publish/course-map?desk_id=${encodeURIComponent(deskId)}&course_code=${encodeURIComponent(courseCode)}`),
    api(`/api/git/diff?desk_id=${encodeURIComponent(deskId)}&course_code=${encodeURIComponent(courseCode)}`),
  ]);

  let lastBundleResult = null;

  function paint() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h1>Bundle & publish</h1>
            <span class="pill pill-info mono">${esc(courseCode)}</span>
          </div>
          <p class="page-subtitle">Run pre-publish readiness checks, stage base64-inlined HTML5 bundles for GCS, copy the single-module Course Map, and commit to your feature branch.</p>
        </div>
        <div class="header-actions">
          <select id="pub-course-select" class="select-input" style="width:auto;min-width:190px;">
            ${courses.map((c) => `<option value="${esc(c.course_code)}" ${c.course_code === courseCode ? 'selected' : ''}>${esc(c.course_code)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-tonal" id="pub-refresh-btn">Re-check gate</button>
        </div>
      </div>

      <section class="section-block card">
        <div class="section-bar" style="margin-bottom:6px;">
          <h2>1. Pre-publish readiness gate</h2>
          <span class="pill ${readiness.ready ? 'pill-ok' : 'pill-p0'}">${readiness.ready ? 'Ready to bundle & publish' : `${readiness.blocking_failed} blocking check(s) failed`}</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Check</th><th>Severity</th><th>Status</th><th>Details</th></tr></thead>
            <tbody>
              ${readiness.checks
                .map(
                  (chk) => `
                <tr>
                  <td style="font-weight:600;">${esc(chk.label)}</td>
                  <td><span class="pill ${chk.severity === 'blocking' ? 'pill-info' : 'pill-protected'}">${esc(chk.severity)}</span></td>
                  <td><span class="pill ${chk.passed ? 'pill-ok' : 'pill-p0'}">${chk.passed ? 'Pass' : 'Action needed'}</span></td>
                  <td>${esc(chk.detail)}</td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section-block card">
        <div class="section-bar" style="margin-bottom:6px;">
          <h2>2. Standalone base64 GCS bundle (<span class="mono">for_upload_to_storage/${esc(courseCode)}/</span>)</h2>
          <button type="button" class="btn btn-primary" id="pub-bundle-btn" ${desk && desk.writable ? '' : 'disabled'}>Stage GCS upload bundle</button>
        </div>
        <p class="field-hint">Embeds every local image as a <span class="mono">data:image/...;base64</span> URI so each HTML page runs standalone in <span class="mono">cloud-training/cls-html5-courses/${esc(courseCode)}/</span>.</p>
        ${
          lastBundleResult
            ? `
              <div class="notice notice-ok" style="margin-top:10px;">
                <div>Staged <strong>${lastBundleResult.staged_count}</strong> standalone HTML files in <span class="mono">${esc(lastBundleResult.output_dir)}</span>.</div>
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>File</th><th>Inlined assets</th><th>Size</th><th>Target GCS URL</th></tr></thead>
                  <tbody>
                    ${lastBundleResult.files
                      .map(
                        (f) => `
                      <tr>
                        <td class="mono">${esc(f.filename)}</td>
                        <td>${f.inlined_assets}</td>
                        <td class="mono">${f.size_kb} KB</td>
                        <td class="mono" style="font-size:12.5px;word-break:break-all;">${esc(f.gcs_url)}</td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            : readiness.bundled_files.length > 0
            ? `<p class="field-hint" style="margin-top:6px;">Currently staged on disk: <strong>${readiness.bundled_files.length}</strong> file(s).</p>`
            : ''
        }
      </section>

      <section class="section-block card">
        <div class="section-bar" style="margin-bottom:6px;">
          <h2>3. Course Map (<span class="mono">OnDemand_v1.0</span> single Module 1)</h2>
          <button type="button" class="btn btn-tonal" id="pub-copy-tsv-btn">Copy TSV for Google Sheets</button>
        </div>
        <div class="field-hint" style="margin-bottom:10px;"><strong>Spreadsheet title:</strong> ${esc(courseMap.spreadsheet_title)} · <strong>Module:</strong> ${esc(courseMap.module_name)}</div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>#</th><th>Item title</th><th>Asset type</th><th>Column J Resource Link (GCS)</th></tr></thead>
            <tbody>
              ${courseMap.ondemand_items
                .map(
                  (it) => `
                <tr>
                  <td class="mono">${it.order}</td>
                  <td>${esc(it.title)}</td>
                  <td>${esc(it.asset_type)}</td>
                  <td class="mono" style="font-size:12.5px;word-break:break-all;">${esc(it.gcs_url)}</td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section-block card">
        <h2>4. Scoped Git commit on feature branch (<span class="mono">${esc(gitDiff.branch)}</span>)</h2>
        <p class="field-hint">Only commits files under <span class="mono">course_content/${esc(courseCode)}/</span> (never <span class="mono">for_upload_to_storage/</span>, never Desk 1, and never <span class="mono">main</span>).</p>
        <div class="field-hint" style="margin:6px 0;"><strong>Changed files (${gitDiff.files.length}):</strong> ${gitDiff.files.length ? gitDiff.files.map((f) => `<span class="mono">${esc(f.status)} ${esc(f.path)}</span>`).join(', ') : 'Working tree clean for this course.'}</div>
        ${gitDiff.diff ? `<pre class="diff-box" style="margin-top:8px;">${esc(gitDiff.diff)}</pre>` : ''}
        <div style="display:flex;gap:10px;margin-top:12px;align-items:center;flex-wrap:wrap;">
          <input id="pub-commit-msg" class="input" style="max-width:480px;" placeholder="Update ${esc(courseCode)} lessons after peer review" />
          <button type="button" class="btn btn-primary" id="pub-commit-btn" ${gitDiff.writable && gitDiff.files.length > 0 ? '' : 'disabled'}>Commit scoped course files</button>
        </div>
      </section>
    `;

    container.querySelector('#pub-course-select')?.addEventListener('change', (ev) => {
      ctx.navigate('partner_enablement', 'publish', { courseCode: ev.target.value });
    });
    container.querySelector('#pub-refresh-btn')?.addEventListener('click', () => {
      renderPublish(container, ctx, courseCode);
    });
    container.querySelector('#pub-bundle-btn')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Bundling standalone HTML5...';
      try {
        lastBundleResult = await api('/api/publish/bundle', {
          method: 'POST',
          body: { desk_id: deskId, course_code: courseCode },
        });
        toast(`Staged ${lastBundleResult.staged_count} standalone HTML5 files.`, 'ok');
        readiness = await api(`/api/publish/readiness?desk_id=${encodeURIComponent(deskId)}&course_code=${encodeURIComponent(courseCode)}`);
        paint();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Stage GCS upload bundle';
      }
    });
    container.querySelector('#pub-copy-tsv-btn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(courseMap.tsv);
        toast('Copied Course Map TSV to clipboard.', 'ok');
      } catch {
        toast('Could not copy automatically. Use Ctrl+C on the table.', 'error');
      }
    });
    container.querySelector('#pub-commit-btn')?.addEventListener('click', async () => {
      const msg = container.querySelector('#pub-commit-msg').value.trim();
      if (!msg) {
        toast('Enter a commit message first.', 'error');
        return;
      }
      try {
        const res = await api('/api/git/commit', {
          method: 'POST',
          body: { desk_id: deskId, course_code: courseCode, message: msg },
        });
        toast(`Committed ${courseCode} (${res.sha}) on ${res.branch}.`, 'ok');
        await ctx.refreshDesks();
        renderPublish(container, ctx, courseCode);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  paint();
}
