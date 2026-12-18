/** Articulate Rise-Style Dual WYSIWYG & Visual Block Editor for Partner Enablement HTML5 Lessons. */

import { api, esc, toast, openModal, priorityPillClass, formatShortDate } from '../api.js';
import { iconBtn, iconLink, svgIcon } from '../icons.js';
import { renderRichEditorField, bindRichEditors, getRichEditorHtml } from '../rich_editor.js';

const BLOCK_TYPE_LABELS = {
  hero: 'Hero & overview',
  lesson_section: 'Section',
  learning_objectives: 'Learning objectives',
  before_you_begin: 'Before you begin',
  section_header: 'Section header',
  intro_split: 'Text + 220px illustration',
  prose_slide_group: 'Prose + 16:9 Stage slide',
  paragraph: 'Paragraph',
  subheading: 'Subsection heading',
  topic_breakdown: 'Topic breakdown',
  progressive_steps: 'Progressive steps',
  comparison_board: 'Comparison board',
  table: 'Reference table',
  tabs: 'Horizontal tabs',
  ref_cards: 'Reference cards',
  admonition: 'Callout',
  faq: 'FAQ card',
  checklist: 'Checklist',
  knowledge_check_mc: 'Knowledge check',
  code_block: 'Code snippet',
  code_walkthrough: 'Code walkthrough',
  code_references: 'SDK references',
  diagram: 'Interactive diagram',
  spot_illustration: 'Spot illustration',
  training_scenario: 'Without vs. With scenario',
  summary_takeaways: 'Summary takeaways',
  references: 'References',
  list: 'List',
  custom_html: 'Custom HTML block',
};

function labelForType(t) {
  return BLOCK_TYPE_LABELS[t] || t.replace(/_/g, ' ');
}

export async function renderLessonEditor(container, ctx, courseCode, filename) {
  const desk = ctx.getActiveDesk();
  const deskId = desk ? desk.id : '';
  if (!courseCode || !filename) {
    ctx.navigate('partner_enablement', 'course_outline', { courseCode });
    return;
  }

  let data = await api(
    `/api/courses/${encodeURIComponent(courseCode)}/page/blocks?desk_id=${encodeURIComponent(deskId)}&filename=${encodeURIComponent(filename)}`,
  );
  let sections = structuredClone(data.document.sections || []);
  let lint = data.lint;
  let snapshots = data.snapshots || [];
  const componentLibrary = data.document.component_library || [];
  const writable = Boolean(data.desk && data.desk.writable);

  let dirty = false;
  let inlineDirty = false;
  let wysiwygEnabled = writable;
  let layoutMode = 'split'; // split | build | preview
  let dockTab = 'preview'; // preview | lint | snapshots | diff
  let previewMode = 'reader'; // reader | stage
  let viewport = 'desktop'; // desktop | tablet | mobile
  let selectedBlockKey = '';
  let previewNonce = Date.now();
  let diffCache = null;

  const pendingMainHtmlResolvers = new Map();

  function onBridgeMessage(ev) {
    const msg = ev.data || {};
    if (msg.type === 'cls-studio-wysiwyg-dirty') {
      if (!inlineDirty) {
        inlineDirty = true;
        updateSaveStatusBadge();
      }
      return;
    }
    if (msg.type === 'cls-studio-main-html' && msg.requestId && pendingMainHtmlResolvers.has(msg.requestId)) {
      const resolve = pendingMainHtmlResolvers.get(msg.requestId);
      pendingMainHtmlResolvers.delete(msg.requestId);
      resolve(msg.html || '');
    }
  }

  // Replace any prior listener cleanly via window property
  if (window.__clsStudioEditorMsgHandler) {
    window.removeEventListener('message', window.__clsStudioEditorMsgHandler);
  }
  window.__clsStudioEditorMsgHandler = onBridgeMessage;
  window.addEventListener('message', onBridgeMessage);

  function updateSaveStatusBadge() {
    const pill = container.querySelector('#rise-save-pill');
    if (!pill) return;
    if (inlineDirty) {
      pill.className = 'pill pill-p1';
      pill.textContent = 'Unsaved text edits';
    } else if (dirty) {
      pill.className = 'pill pill-p1';
      pill.textContent = 'Unsaved block edits';
    } else {
      pill.className = 'pill pill-ok';
      pill.textContent = 'Saved';
    }
  }

  function previewUrl() {
    const base = `/preview/${encodeURIComponent(deskId)}/${encodeURIComponent(courseCode)}/${encodeURIComponent(filename)}`;
    return previewMode === 'stage' ? `${base}?stage=1&v=${previewNonce}` : `${base}?v=${previewNonce}`;
  }

  function postToPreview(payload) {
    const iframe = container.querySelector('#rise-preview-iframe');
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(payload, '*');
    }
  }

  function syncPreviewWysiwyg() {
    const active = wysiwygEnabled && writable && previewMode === 'reader';
    postToPreview({ type: 'cls-studio-set-wysiwyg', enabled: active });
  }

  function requestPreviewMainHtml() {
    return new Promise((resolve, reject) => {
      const reqId = `req-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const timer = window.setTimeout(() => {
        pendingMainHtmlResolvers.delete(reqId);
        reject(new Error('Preview iframe did not respond in time.'));
      }, 4000);
      pendingMainHtmlResolvers.set(reqId, (html) => {
        window.clearTimeout(timer);
        resolve(html);
      });
      postToPreview({ type: 'cls-studio-request-main-html', requestId: reqId });
    });
  }

  async function saveChanges(summary = '') {
    if (!writable) {
      toast('Desk 1 is read-only. Switch to a writable worktree Desk to save.', 'error');
      return;
    }
    try {
      let res;
      if (inlineDirty) {
        const cleanMainHtml = await requestPreviewMainHtml();
        res = await api(`/api/courses/${encodeURIComponent(courseCode)}/page/main-html`, {
          method: 'POST',
          body: {
            desk_id: deskId,
            filename,
            main_html: cleanMainHtml,
            summary: summary || `Saved inline WYSIWYG text edits on ${filename}`,
          },
        });
      } else {
        res = await api(`/api/courses/${encodeURIComponent(courseCode)}/page/blocks`, {
          method: 'POST',
          body: {
            desk_id: deskId,
            filename,
            sections,
            summary: summary || `Updated blocks in Rise editor on ${filename}`,
          },
        });
      }
      sections = structuredClone(res.parsed.sections || []);
      lint = res.lint;
      snapshots = res.snapshots || [];
      dirty = false;
      inlineDirty = false;
      diffCache = null;
      previewNonce = Date.now();
      toast('Saved HTML5 lesson (shell untouched, Undo snapshot recorded).', 'ok');
      paint();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openAddBlockDrawer(secIdx, insertPos) {
    const groups = {};
    componentLibrary.forEach((c) => {
      groups[c.group] = groups[c.group] || [];
      groups[c.group].push(c);
    });

    const bodyHtml = Object.entries(groups)
      .map(
        ([grp, items]) => `
        <h3 style="margin:6px 0 8px 0;">${esc(grp)}</h3>
        <div class="comp-lib-grid">
          ${items
            .map(
              (c) => `
            <button type="button" class="comp-lib-item" data-pick-block="${esc(c.type)}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong>${esc(c.name)}</strong>
                <span class="pill pill-comp">${esc(c.code)}</span>
              </div>
              <span class="field-hint">${esc(c.description)}</span>
            </button>
          `,
            )
            .join('')}
        </div>
      `,
      )
      .join('');

    openModal({
      title: 'Insert CLS component block',
      bodyHtml,
      onMount: (root, close) => {
        root.querySelectorAll('[data-pick-block]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const btype = btn.dataset.pickBlock;
            try {
              const res = await api('/api/blocks/render', { method: 'POST', body: { type: btype, fields: {} } });
              const sec = sections[secIdx];
              const newBlock = {
                block_id: `${sec.id}__new_${Date.now()}`,
                index: insertPos,
                type: btype,
                tag: 'div',
                id: '',
                classes: '',
                preview: `New ${labelForType(btype)} block`,
                fields: {},
                raw_html: res.raw_html,
                use_fields: false,
              };
              sec.blocks.splice(insertPos, 0, newBlock);
              dirty = true;
              close();
              paint();
              openBlockInspector(secIdx, insertPos);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      },
    });
  }

  function openAddSectionModal() {
    openModal({
      title: 'Add a new lesson section',
      bodyHtml: `
        <div class="form-grid">
          <div class="form-field full">
            <label class="form-label" for="ns-heading">Section heading (Sentence case)</label>
            <input id="ns-heading" class="input" placeholder="Configure authentication boundaries" />
          </div>
          ${renderRichEditorField('ns-body-rich', 'Opening paragraph', '<p>Explain the concept in clear, active second-person prose.</p>')}
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" data-modal-close="1">Cancel</button>
        <button type="button" class="btn btn-primary" id="ns-add-btn">Add section</button>
      `,
      onMount: (root, close) => {
        bindRichEditors(root);
        root.querySelector('#ns-add-btn')?.addEventListener('click', async () => {
          const heading = root.querySelector('#ns-heading').value.trim() || 'New section';
          const richHtml = getRichEditorHtml(root, 'ns-body-rich') || '<p>Add your lesson explanation here.</p>';
          const sid = heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `section-${sections.length + 1}`;
          try {
            const [hdr, prose] = await Promise.all([
              api('/api/blocks/render', { method: 'POST', body: { type: 'section_header', fields: { heading } } }),
              api('/api/blocks/render', { method: 'POST', body: { type: 'paragraph', fields: { rich_html: richHtml } } }),
            ]);
            const insertIdx = sections.findIndex((s) => s.type === 'summary_takeaways' || s.type === 'references');
            const targetIdx = insertIdx === -1 ? sections.length : insertIdx;
            sections.splice(targetIdx, 0, {
              section_index: targetIdx,
              id: sid,
              type: 'lesson_section',
              title: heading,
              tag: 'section',
              classes: 'lesson-section',
              raw_html: '',
              blocks: [
                { block_id: `${sid}__b0`, index: 0, type: 'section_header', tag: 'div', id: '', classes: 'stage-section-header', preview: heading, fields: { heading }, raw_html: hdr.raw_html },
                { block_id: `${sid}__b1`, index: 1, type: 'paragraph', tag: 'p', id: '', classes: '', preview: richHtml.replace(/<[^>]+>/g, ' ').trim(), fields: { rich_html: richHtml }, raw_html: prose.raw_html },
              ],
            });
            dirty = true;
            close();
            paint();
            toast(`Added section "${heading}". Click Save to persist changes.`, 'ok');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function buildStructuredFieldsHtml(blk) {
    const f = blk.fields || {};
    const t = blk.type;
    if (t === 'paragraph') {
      const initial = f.rich_html || `<p>${esc(f.text || '')}</p>`;
      return renderRichEditorField('bi-rich', 'Paragraph text (WYSIWYG)', initial);
    }
    if (t === 'subheading') {
      return `<div class="form-field full"><label class="form-label">Subsection heading (Sentence case, no a./b./c. prefix)</label><input id="bi-heading" class="input" value="${esc(f.heading || '')}" /></div>`;
    }
    if (t === 'section_header') {
      return `
        <div class="form-field full"><label class="form-label">Section heading (Sentence case)</label><input id="bi-heading" class="input" value="${esc(f.heading || '')}" /></div>
        <div class="form-field full"><label class="form-label">Stage header image path (optional)</label><input id="bi-stage-img" class="input mono" value="${esc(f.stage_image || '')}" placeholder="reference-assets/illustrations/..." /></div>
      `;
    }
    if (t === 'intro_split') {
      const initial = f.rich_html || `<p>${esc(f.text || '')}</p>`;
      return `
        ${renderRichEditorField('bi-rich', 'Body text beside illustration (WYSIWYG)', initial)}
        <div class="form-field"><label class="form-label">Illustration path</label><input id="bi-img-src" class="input mono" value="${esc(f.image_src || '')}" /></div>
        <div class="form-field"><label class="form-label">Alt text (125 chars max)</label><input id="bi-img-alt" class="input" maxlength="125" value="${esc(f.image_alt || '')}" /></div>
      `;
    }
    if (t === 'prose_slide_group') {
      const initial = f.rich_html || `<p>${esc(f.reader_text || '')}</p>`;
      return `
        ${renderRichEditorField('bi-rich', 'Reader Mode narrative (WYSIWYG)', initial)}
        <div class="form-field full"><label class="form-label">16:9 Stage slide title</label><input id="bi-stage-title" class="input" value="${esc(f.stage_title || '')}" /></div>
        <div class="form-field full"><label class="form-label">16:9 Stage slide bullets (1 per line, keep concise)</label><textarea id="bi-stage-bullets" class="textarea">${esc((f.stage_bullets || []).join('\n'))}</textarea></div>
      `;
    }
    if (t === 'admonition') {
      const initial = f.rich_html || `<p>${esc(f.body || '')}</p>`;
      return `
        <div class="form-field"><label class="form-label">Callout type</label>
          <select id="bi-variant" class="select-input">${['note', 'tip', 'warning', 'security'].map((v) => `<option value="${v}" ${f.variant === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
        </div>
        <div class="form-field"><label class="form-label">Title</label><input id="bi-title" class="input" value="${esc(f.title || '')}" /></div>
        ${renderRichEditorField('bi-rich', 'Callout body (WYSIWYG)', initial)}
      `;
    }
    if (t === 'faq') {
      const initial = f.rich_html || `<p>${esc(f.answer || '')}</p>`;
      return `
        <div class="form-field full"><label class="form-label">FAQ question (no Q: prefix)</label><input id="bi-q" class="input" value="${esc(f.question || '')}" /></div>
        ${renderRichEditorField('bi-rich', 'FAQ answer (WYSIWYG, no A: prefix)', initial)}
      `;
    }
    if (t === 'code_block') {
      return `
        <div class="form-field full"><label class="form-label">Language label</label><input id="bi-lang" class="input mono" value="${esc(f.language || 'python')}" /></div>
        <div class="form-field full"><label class="form-label">Code snippet (keep lines at 70 characters or fewer)</label><textarea id="bi-code" class="textarea textarea-mono" style="min-height:180px;">${esc(f.code || '')}</textarea></div>
      `;
    }
    if (t === 'learning_objectives') {
      return `
        <div class="form-field full"><label class="form-label">Card title</label><input id="bi-title" class="input" value="${esc(f.title || 'Learning objectives')}" /></div>
        <div class="form-field full"><label class="form-label">Objectives (1 per line, use classic CLS Bloom's verbs)</label><textarea id="bi-lines" class="textarea" style="min-height:140px;">${esc((f.items || []).join('\n'))}</textarea></div>
      `;
    }
    if (['before_you_begin', 'progressive_steps', 'checklist', 'ref_cards', 'tabs', 'topic_breakdown'].includes(t)) {
      const serialized = (f.items || [])
        .map((it) => `${it.title || ''} | ${it.detail || it.lead || ''}`)
        .join('\n');
      return `
        ${t === 'progressive_steps' || t === 'before_you_begin' ? `<div class="form-field full"><label class="form-label">Block title</label><input id="bi-title" class="input" value="${esc(f.title || '')}" /></div>` : ''}
        <div class="form-field full">
          <label class="form-label">Items (1 per line using format: <span class="mono">Title | Description</span>)</label>
          <textarea id="bi-pairs" class="textarea" style="min-height:160px;">${esc(serialized)}</textarea>
        </div>
      `;
    }
    if (t === 'table') {
      const lines = [
        (f.headers || ['Dimension', 'Option A', 'Option B']).join(' | '),
        ...(f.rows || []).map((r) => r.join(' | ')),
      ].join('\n');
      return `
        <div class="form-field full">
          <label class="form-label">Table rows (line 1 is headers; separate columns with <span class="mono">|</span>)</label>
          <textarea id="bi-table" class="textarea textarea-mono" style="min-height:180px;">${esc(lines)}</textarea>
        </div>
      `;
    }
    if (t === 'knowledge_check_mc') {
      const opts = (f.options || [])
        .map((o) => `${o.correct ? '*' : ''}${o.text} | ${o.feedback || ''}`)
        .join('\n');
      return `
        <div class="form-field full"><label class="form-label">Question</label><input id="bi-q" class="input" value="${esc(f.question || '')}" /></div>
        <div class="form-field full"><label class="form-label">Options (1 per line; prefix the correct answer with <span class="mono">*</span>, separate feedback with <span class="mono">|</span>)</label><textarea id="bi-kc-opts" class="textarea" style="min-height:150px;">${esc(opts)}</textarea></div>
      `;
    }
    return '';
  }

  function readStructuredFields(root, blk) {
    const t = blk.type;
    if (t === 'paragraph') {
      const rich = getRichEditorHtml(root, 'bi-rich');
      return { rich_html: rich, text: rich.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() };
    }
    if (t === 'subheading') return { heading: root.querySelector('#bi-heading').value };
    if (t === 'section_header') return { heading: root.querySelector('#bi-heading').value, stage_image: root.querySelector('#bi-stage-img').value };
    if (t === 'intro_split') {
      const rich = getRichEditorHtml(root, 'bi-rich');
      return { rich_html: rich, text: rich.replace(/<[^>]+>/g, ' ').trim(), image_src: root.querySelector('#bi-img-src').value, image_alt: root.querySelector('#bi-img-alt').value };
    }
    if (t === 'prose_slide_group') {
      const rich = getRichEditorHtml(root, 'bi-rich');
      return {
        rich_html: rich,
        reader_text: rich.replace(/<[^>]+>/g, ' ').trim(),
        stage_title: root.querySelector('#bi-stage-title').value,
        stage_bullets: root.querySelector('#bi-stage-bullets').value.split('\n').map((s) => s.trim()).filter(Boolean),
      };
    }
    if (t === 'admonition') {
      const rich = getRichEditorHtml(root, 'bi-rich');
      return { variant: root.querySelector('#bi-variant').value, title: root.querySelector('#bi-title').value, rich_html: rich, body: rich.replace(/<[^>]+>/g, ' ').trim() };
    }
    if (t === 'faq') {
      const rich = getRichEditorHtml(root, 'bi-rich');
      return { question: root.querySelector('#bi-q').value, rich_html: rich, answer: rich.replace(/<[^>]+>/g, ' ').trim() };
    }
    if (t === 'code_block') return { language: root.querySelector('#bi-lang').value, code: root.querySelector('#bi-code').value };
    if (t === 'learning_objectives') return { title: root.querySelector('#bi-title').value, items: root.querySelector('#bi-lines').value.split('\n').map((s) => s.trim()).filter(Boolean) };
    if (['before_you_begin', 'progressive_steps', 'checklist', 'ref_cards', 'tabs', 'topic_breakdown'].includes(t)) {
      const items = root.querySelector('#bi-pairs').value.split('\n').filter((l) => l.trim()).map((line) => {
        const parts = line.split('|');
        const title = (parts[0] || '').trim();
        const detail = (parts.slice(1).join('|') || '').trim();
        return { title, detail, lead: detail, bullets: [] };
      });
      const out = { items };
      const titleEl = root.querySelector('#bi-title');
      if (titleEl) out.title = titleEl.value.trim();
      return out;
    }
    if (t === 'table') {
      const rows = root.querySelector('#bi-table').value.split('\n').filter((l) => l.trim()).map((l) => l.split('|').map((c) => c.trim()));
      return { headers: rows[0] || ['Column 1'], rows: rows.slice(1) };
    }
    if (t === 'knowledge_check_mc') {
      const options = root.querySelector('#bi-kc-opts').value.split('\n').filter((l) => l.trim()).map((line) => {
        const isCorrect = line.trim().startsWith('*');
        const clean = isCorrect ? line.trim().slice(1).trim() : line.trim();
        const parts = clean.split('|');
        return { text: (parts[0] || '').trim(), correct: isCorrect, feedback: (parts.slice(1).join('|') || '').trim() };
      });
      return { question: root.querySelector('#bi-q').value, options };
    }
    return null;
  }

  function openBlockInspector(secIdx, blkIdx) {
    const sec = sections[secIdx];
    const blk = sec.blocks[blkIdx];
    const structuredHtml = buildStructuredFieldsHtml(blk);
    const compMeta = componentLibrary.find((c) => c.type === blk.type);
    const swapTargets = (compMeta && compMeta.swappable_to) || [];
    let editorMode = structuredHtml ? 'visual' : 'html';

    openModal({
      title: `Edit block: ${labelForType(blk.type)}`,
      bodyHtml: `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
          <div style="display:flex;gap:6px;">
            ${structuredHtml ? `<button type="button" class="btn btn-sm ${editorMode === 'visual' ? 'btn-primary' : ''}" id="bi-mode-visual">WYSIWYG editor</button>` : ''}
            <button type="button" class="btn btn-sm ${editorMode === 'html' ? 'btn-primary' : ''}" id="bi-mode-html">HTML source</button>
          </div>
          ${
            swapTargets.length > 0
              ? `<div style="display:flex;gap:6px;align-items:center;">
                  <label class="form-label" for="bi-swap-select">Swap:</label>
                  <select id="bi-swap-select" class="select-input" style="width:auto;">
                    <option value="">Keep ${esc(labelForType(blk.type))}</option>
                    ${swapTargets.map((st) => `<option value="${esc(st)}">${esc(labelForType(st))}</option>`).join('')}
                  </select>
                  ${iconBtn({ icon: 'swap', tip: 'Convert to selected component', id: 'bi-swap-btn', variant: 'tonal' })}
                </div>`
              : ''
          }
        </div>
        <div id="bi-visual-pane" class="form-grid ${editorMode === 'visual' ? '' : 'hidden'}">${structuredHtml}</div>
        <div id="bi-html-pane" class="${editorMode === 'html' ? '' : 'hidden'}">
          <div class="form-field">
            <label class="form-label">Block HTML (inside LESSON CONTENT only; shell CSS/JS untouched)</label>
            <textarea id="bi-raw-html" class="textarea textarea-mono" style="min-height:260px;">${esc(blk.raw_html)}</textarea>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" data-modal-close="1">Cancel</button>
        <button type="button" class="btn btn-primary" id="bi-apply-btn">Apply to canvas</button>
      `,
      onMount: (root, close) => {
        bindRichEditors(root);
        const vPane = root.querySelector('#bi-visual-pane');
        const hPane = root.querySelector('#bi-html-pane');
        const vBtn = root.querySelector('#bi-mode-visual');
        const hBtn = root.querySelector('#bi-mode-html');

        vBtn?.addEventListener('click', () => {
          editorMode = 'visual';
          vPane.classList.remove('hidden');
          hPane.classList.add('hidden');
          vBtn.classList.add('btn-primary');
          hBtn.classList.remove('btn-primary');
        });
        hBtn?.addEventListener('click', () => {
          editorMode = 'html';
          hPane.classList.remove('hidden');
          vPane.classList.add('hidden');
          hBtn.classList.add('btn-primary');
          vBtn?.classList.remove('btn-primary');
        });

        root.querySelector('#bi-swap-btn')?.addEventListener('click', async () => {
          const targetType = root.querySelector('#bi-swap-select').value;
          if (!targetType) return;
          const currentFields = structuredHtml ? (readStructuredFields(root, blk) || blk.fields) : blk.fields;
          try {
            const swapped = await api('/api/blocks/swap', {
              method: 'POST',
              body: { source_type: blk.type, target_type: targetType, fields: currentFields },
            });
            blk.type = swapped.type;
            blk.fields = swapped.fields;
            blk.raw_html = swapped.raw_html;
            blk.preview = `${labelForType(swapped.type)} (converted)`;
            dirty = true;
            toast(`Converted block to ${labelForType(targetType)}.`, 'ok');
            close();
            paint();
          } catch (err) {
            toast(err.message, 'error');
          }
        });

        root.querySelector('#bi-apply-btn')?.addEventListener('click', async () => {
          try {
            if (editorMode === 'visual' && structuredHtml) {
              const nextFields = readStructuredFields(root, blk);
              const rendered = await api('/api/blocks/render', {
                method: 'POST',
                body: { type: blk.type, fields: nextFields },
              });
              blk.fields = nextFields;
              blk.raw_html = rendered.raw_html;
              blk.preview = rendered.raw_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
              if (blk.type === 'section_header' && nextFields.heading) {
                sec.title = nextFields.heading;
              }
            } else {
              const raw = root.querySelector('#bi-raw-html').value;
              blk.raw_html = raw;
              blk.preview = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
            }
            dirty = true;
            close();
            paint();
            toast('Block updated on canvas. Click Save to write changes.', 'ok');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function loadDiffIfNeeded() {
    if (dockTab === 'diff' && !diffCache) {
      diffCache = await api(
        `/api/git/diff?desk_id=${encodeURIComponent(deskId)}&course_code=${encodeURIComponent(courseCode)}&filename=${encodeURIComponent(filename)}`,
      );
    }
  }

  async function paint() {
    await loadDiffIfNeeded();

    const canvasHtml = `
      <div class="rise-canvas">
        ${sections
          .map((sec, sIdx) => {
            const isTeaching = sec.type === 'lesson_section';
            return `
              <div class="rise-section-card" data-sec-idx="${sIdx}">
                <div class="rise-section-head">
                  <div class="rise-section-title-group">
                    <span class="pill pill-writing">${esc(labelForType(sec.type))}</span>
                    <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(sec.title)}</strong>
                  </div>
                  <div class="icon-btn-group">
                    ${iconBtn({ icon: 'locate', tip: 'Scroll preview to section', size: 'xs', attrs: `data-focus-sec="${esc(sec.id)}"` })}
                    ${iconBtn({ icon: 'up', tip: 'Move section up', size: 'xs', attrs: `data-sec-up="${sIdx}"`, disabled: sIdx === 0 })}
                    ${iconBtn({ icon: 'down', tip: 'Move section down', size: 'xs', attrs: `data-sec-down="${sIdx}"`, disabled: sIdx === sections.length - 1 })}
                    ${isTeaching ? iconBtn({ icon: 'trash', tip: 'Delete section', size: 'xs', variant: 'danger', attrs: `data-sec-del="${sIdx}"` }) : ''}
                  </div>
                </div>
                <div class="rise-section-blocks">
                  ${sec.blocks
                    .map((blk, bIdx) => {
                      const bKey = `${sIdx}:${bIdx}`;
                      return `
                        <div class="rise-block-row ${selectedBlockKey === bKey ? 'is-selected' : ''}" draggable="${isTeaching ? 'true' : 'false'}" data-drag-sec="${sIdx}" data-drag-blk="${bIdx}">
                          <div class="rise-block-head">
                            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
                              <span class="pill pill-comp">${esc(labelForType(blk.type))}</span>
                              ${blk.id ? `<span class="mono field-hint">#${esc(blk.id)}</span>` : ''}
                            </div>
                            <div class="icon-btn-group">
                              ${iconBtn({ icon: 'edit', tip: 'Edit block (WYSIWYG / HTML / Swap)', size: 'xs', variant: 'primary', attrs: `data-edit-blk="${sIdx}:${bIdx}"` })}
                              ${
                                isTeaching
                                  ? `
                                    ${iconBtn({ icon: 'up', tip: 'Move block up', size: 'xs', attrs: `data-blk-up="${sIdx}:${bIdx}"`, disabled: bIdx === 0 })}
                                    ${iconBtn({ icon: 'down', tip: 'Move block down', size: 'xs', attrs: `data-blk-down="${sIdx}:${bIdx}"`, disabled: bIdx === sec.blocks.length - 1 })}
                                    ${iconBtn({ icon: 'copy', tip: 'Duplicate block', size: 'xs', attrs: `data-blk-dup="${sIdx}:${bIdx}"` })}
                                    ${iconBtn({ icon: 'trash', tip: 'Delete block', size: 'xs', variant: 'danger', attrs: `data-blk-del="${sIdx}:${bIdx}"` })}
                                  `
                                  : ''
                              }
                            </div>
                          </div>
                          <div class="rise-block-preview">${esc(blk.preview || '(Visual or structured component block)')}</div>
                        </div>
                        ${
                          isTeaching
                            ? `<div class="insert-block-bar"><button type="button" class="insert-block-btn" data-insert-at="${sIdx}:${bIdx + 1}">+ Add block</button></div>`
                            : ''
                        }
                      `;
                    })
                    .join('')}
                  ${
                    isTeaching && sec.blocks.length === 0
                      ? `<div class="insert-block-bar"><button type="button" class="insert-block-btn" data-insert-at="${sIdx}:0">+ Add block</button></div>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('')}
        <div style="text-align:center;padding:8px 0;">
          <button type="button" class="btn btn-tonal" id="rise-add-section-btn">${svgIcon('plus', 16)} Add section</button>
        </div>
      </div>
    `;

    const showWysiwygBar = dockTab === 'preview' && previewMode === 'reader' && wysiwygEnabled && writable;

    let dockBodyHtml = '';
    if (dockTab === 'preview') {
      dockBodyHtml = `
        ${
          showWysiwygBar
            ? `<div class="wysiwyg-bar" id="wysiwyg-format-bar" role="toolbar" aria-label="Inline text formatting">
                <div class="wysiwyg-bar-left">
                  <span class="pill pill-writing">WYSIWYG text edit</span>
                  ${iconBtn({ icon: 'bold', tip: 'Bold selected text', size: 'xs', attrs: 'data-wy-cmd="bold"' })}
                  ${iconBtn({ icon: 'italic', tip: 'Italic selected text', size: 'xs', attrs: 'data-wy-cmd="italic"' })}
                  ${iconBtn({ icon: 'code', tip: 'Toggle inline code', size: 'xs', attrs: 'data-wy-cmd="code"' })}
                  ${iconBtn({ icon: 'link', tip: 'Insert hyperlink', size: 'xs', attrs: 'data-wy-cmd="link"' })}
                  <span class="toolbar-divider" aria-hidden="true"></span>
                  ${iconBtn({ icon: 'list_ul', tip: 'Bulleted list', size: 'xs', attrs: 'data-wy-cmd="insertUnorderedList"' })}
                  ${iconBtn({ icon: 'list_ol', tip: 'Numbered list', size: 'xs', attrs: 'data-wy-cmd="insertOrderedList"' })}
                  <span class="toolbar-divider" aria-hidden="true"></span>
                  ${iconBtn({ icon: 'clear_fmt', tip: 'Clear formatting', size: 'xs', attrs: 'data-wy-cmd="removeFormat"' })}
                  ${iconBtn({ icon: 'undo', tip: 'Undo text change', size: 'xs', attrs: 'data-wy-cmd="undo"' })}
                  ${iconBtn({ icon: 'redo', tip: 'Redo text change', size: 'xs', attrs: 'data-wy-cmd="redo"' })}
                </div>
                <div class="wysiwyg-bar-right">
                  <span class="field-hint">Click any heading, paragraph, list, or FAQ below to type directly</span>
                </div>
              </div>`
            : ''
        }
        <div class="preview-frame-stage">
          <iframe id="rise-preview-iframe" class="preview-iframe vp-${esc(viewport)}" src="${esc(previewUrl())}" title="Live HTML5 lesson preview"></iframe>
        </div>
      `;
    } else if (dockTab === 'lint') {
      dockBodyHtml = `
        <div class="dock-panel-scroll">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div>
              <h3>CLS Style & Authoring Gate score: ${lint.score}/100</h3>
              <div class="field-hint">${lint.counts.P0} P0 · ${lint.counts.P1} P1 · ${lint.counts.P2} P2</div>
            </div>
            <span class="pill ${lint.passed ? 'pill-ok' : 'pill-p0'}">${lint.passed ? 'Passing P0 gate' : 'P0 fixes needed'}</span>
          </div>
          ${
            lint.issues.length === 0
              ? '<div class="notice notice-ok">Zero CLS style, accessibility, or shell issues detected on this page.</div>'
              : lint.issues
                  .map(
                    (iss) => `
                <div class="finding-card" style="margin-bottom:10px;">
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <div><span class="pill ${priorityPillClass(iss.priority)}">${esc(iss.priority)}</span> <span class="pill pill-writing">${esc(iss.category)}</span></div>
                    <span class="field-hint">${esc(iss.location)}</span>
                  </div>
                  <div><strong>${esc(iss.issue)}</strong></div>
                  <div class="field-hint">${esc(iss.recommendation)}</div>
                </div>
              `,
                  )
                  .join('')
          }
        </div>
      `;
    } else if (dockTab === 'snapshots') {
      dockBodyHtml = `
        <div class="dock-panel-scroll">
          <h3 style="margin-bottom:10px;">Undo snapshots (${snapshots.length})</h3>
          ${
            snapshots.length === 0
              ? '<div class="empty-state">Every save records a full file snapshot here so you can roll back in 1 click.</div>'
              : snapshots
                  .map(
                    (s) => `
                <div class="finding-card" style="margin-bottom:10px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <span class="mono" style="font-size:13px;font-weight:600;">${esc(s.id)}</span>
                    <button type="button" class="btn btn-sm btn-tonal" data-restore-snap="${esc(s.id)}" ${writable ? '' : 'disabled'}>Restore</button>
                  </div>
                  <div>${esc(s.summary)}</div>
                  <div class="field-hint">${esc(formatShortDate(s.created_at))}</div>
                </div>
              `,
                  )
                  .join('')
          }
        </div>
      `;
    } else if (dockTab === 'diff') {
      dockBodyHtml = `
        <div class="dock-panel-scroll">
          <h3 style="margin-bottom:10px;">Git diff for <span class="mono">${esc(filename)}</span></h3>
          <pre class="diff-box">${esc((diffCache && diffCache.diff) || 'No uncommitted Git changes for this page yet.')}</pre>
        </div>
      `;
    }

    const saveStatusClass = (inlineDirty || dirty) ? 'pill-p1' : 'pill-ok';
    const saveStatusLabel = inlineDirty ? 'Unsaved text edits' : dirty ? 'Unsaved block edits' : 'Saved';

    container.innerHTML = `
      <div class="rise-toolbar">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
          ${iconBtn({ icon: 'back', tip: 'Back to course outline', id: 'rise-back-btn' })}
          <div style="min-width:0;overflow:hidden;">
            <strong style="font-size:15.5px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(data.document.page_title)}</strong>
          </div>
          <span id="rise-save-pill" class="pill ${saveStatusClass}">${esc(saveStatusLabel)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <div class="icon-btn-group">
            ${iconBtn({ icon: 'split', tip: 'Split view (blocks + WYSIWYG preview)', attrs: 'data-layout-mode="split"', active: layoutMode === 'split' })}
            ${iconBtn({ icon: 'blocks', tip: 'Blocks outline only', attrs: 'data-layout-mode="build"', active: layoutMode === 'build' })}
            ${iconBtn({ icon: 'eye', tip: 'Full-width WYSIWYG canvas', attrs: 'data-layout-mode="preview"', active: layoutMode === 'preview' })}
          </div>
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button type="button" class="btn btn-sm btn-primary" id="rise-save-btn" ${writable ? '' : 'disabled'}>${svgIcon('save', 16)} Save</button>
        </div>
      </div>

      <div class="rise-workspace mode-${esc(layoutMode)}">
        ${layoutMode !== 'preview' ? canvasHtml : ''}
        ${
          layoutMode !== 'build'
            ? `<div class="preview-dock">
                <div class="preview-dock-bar">
                  <div class="icon-btn-group">
                    ${iconBtn({ icon: 'eye', tip: 'Live lesson preview', attrs: 'data-dock-tab="preview"', active: dockTab === 'preview' })}
                    ${iconBtn({ icon: 'wysiwyg', tip: wysiwygEnabled ? 'Turn off inline WYSIWYG editing' : 'Turn on inline WYSIWYG editing', id: 'rise-toggle-wysiwyg', active: wysiwygEnabled && previewMode === 'reader', disabled: !writable || previewMode !== 'reader' })}
                    ${iconBtn({ icon: 'shield', tip: `CLS Style Gate (${lint.counts.total} issues)`, attrs: 'data-dock-tab="lint"', active: dockTab === 'lint', badge: lint.counts.total })}
                    ${iconBtn({ icon: 'history', tip: `Undo snapshots (${snapshots.length})`, attrs: 'data-dock-tab="snapshots"', active: dockTab === 'snapshots', badge: snapshots.length })}
                    ${iconBtn({ icon: 'diff', tip: 'View Git diff', attrs: 'data-dock-tab="diff"', active: dockTab === 'diff' })}
                  </div>
                  ${
                    dockTab === 'preview'
                      ? `<div class="icon-btn-group">
                          ${iconBtn({ icon: 'reader', tip: 'Reader Mode (on-demand)', attrs: 'data-pmode="reader"', active: previewMode === 'reader' })}
                          ${iconBtn({ icon: 'stage', tip: '16:9 Stage Mode (instructor)', attrs: 'data-pmode="stage"', active: previewMode === 'stage' })}
                          <span class="toolbar-divider" aria-hidden="true"></span>
                          ${iconBtn({ icon: 'desktop', tip: 'Desktop width', attrs: 'data-vp="desktop"', active: viewport === 'desktop' })}
                          ${iconBtn({ icon: 'tablet', tip: 'Tablet width (900px)', attrs: 'data-vp="tablet"', active: viewport === 'tablet' })}
                          ${iconBtn({ icon: 'mobile', tip: 'Mobile width (390px)', attrs: 'data-vp="mobile"', active: viewport === 'mobile' })}
                          ${iconLink({ icon: 'external', tip: 'Open lesson in new browser tab', href: previewUrl() })}
                        </div>`
                      : ''
                  }
                </div>
                ${dockBodyHtml}
              </div>`
            : ''
        }
      </div>
    `;

    // Sync inline WYSIWYG mode as soon as the iframe loads
    const iframe = container.querySelector('#rise-preview-iframe');
    iframe?.addEventListener('load', () => {
      syncPreviewWysiwyg();
    });

    container.querySelector('#rise-back-btn')?.addEventListener('click', () => {
      ctx.navigate('partner_enablement', 'course_outline', { courseCode });
    });
    container.querySelector('#rise-save-btn')?.addEventListener('click', () => saveChanges());
    container.querySelector('#rise-add-section-btn')?.addEventListener('click', openAddSectionModal);

    container.querySelector('#rise-toggle-wysiwyg')?.addEventListener('click', () => {
      wysiwygEnabled = !wysiwygEnabled;
      syncPreviewWysiwyg();
      paint();
      toast(wysiwygEnabled ? 'Inline WYSIWYG editing enabled. Click text in the preview to type.' : 'Inline WYSIWYG editing paused (read-only preview).');
    });

    container.querySelectorAll('[data-wy-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.wyCmd;
        if (cmd === 'link') {
          const url = window.prompt('Enter destination URL (https://...):', 'https://docs.cloud.google.com/');
          if (url && url.trim()) {
            postToPreview({ type: 'cls-studio-exec-cmd', cmd: 'link', value: url.trim() });
          }
        } else {
          postToPreview({ type: 'cls-studio-exec-cmd', cmd });
        }
      });
    });

    container.querySelectorAll('[data-layout-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        layoutMode = b.dataset.layoutMode;
        paint();
      });
    });
    container.querySelectorAll('[data-dock-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        dockTab = b.dataset.dockTab;
        paint();
      });
    });
    container.querySelectorAll('[data-pmode]').forEach((b) => {
      b.addEventListener('click', () => {
        previewMode = b.dataset.pmode;
        paint();
      });
    });
    container.querySelectorAll('[data-vp]').forEach((b) => {
      b.addEventListener('click', () => {
        viewport = b.dataset.vp;
        paint();
      });
    });

    container.querySelectorAll('[data-focus-sec]').forEach((b) => {
      b.addEventListener('click', () => postToPreview({ type: 'cls-studio-focus-section', sectionId: b.dataset.focusSec }));
    });

    container.querySelectorAll('[data-sec-up]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.secUp);
        if (i > 0) {
          [sections[i - 1], sections[i]] = [sections[i], sections[i - 1]];
          dirty = true;
          paint();
        }
      });
    });
    container.querySelectorAll('[data-sec-down]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.secDown);
        if (i < sections.length - 1) {
          [sections[i], sections[i + 1]] = [sections[i + 1], sections[i]];
          dirty = true;
          paint();
        }
      });
    });
    container.querySelectorAll('[data-sec-del]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.secDel);
        if (window.confirm(`Delete section "${sections[i].title}"?`)) {
          sections.splice(i, 1);
          dirty = true;
          paint();
        }
      });
    });

    container.querySelectorAll('[data-edit-blk]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, bi] = b.dataset.editBlk.split(':').map(Number);
        selectedBlockKey = b.dataset.editBlk;
        openBlockInspector(si, bi);
      });
    });
    container.querySelectorAll('[data-blk-up]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, bi] = b.dataset.blkUp.split(':').map(Number);
        const arr = sections[si].blocks;
        if (bi > 0) {
          [arr[bi - 1], arr[bi]] = [arr[bi], arr[bi - 1]];
          dirty = true;
          paint();
        }
      });
    });
    container.querySelectorAll('[data-blk-down]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, bi] = b.dataset.blkDown.split(':').map(Number);
        const arr = sections[si].blocks;
        if (bi < arr.length - 1) {
          [arr[bi], arr[bi + 1]] = [arr[bi + 1], arr[bi]];
          dirty = true;
          paint();
        }
      });
    });
    container.querySelectorAll('[data-blk-dup]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, bi] = b.dataset.blkDup.split(':').map(Number);
        const copy = structuredClone(sections[si].blocks[bi]);
        copy.block_id = `${copy.block_id}_copy_${Date.now()}`;
        sections[si].blocks.splice(bi + 1, 0, copy);
        dirty = true;
        paint();
      });
    });
    container.querySelectorAll('[data-blk-del]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, bi] = b.dataset.blkDel.split(':').map(Number);
        sections[si].blocks.splice(bi, 1);
        dirty = true;
        paint();
      });
    });
    container.querySelectorAll('[data-insert-at]').forEach((b) => {
      b.addEventListener('click', () => {
        const [si, pos] = b.dataset.insertAt.split(':').map(Number);
        openAddBlockDrawer(si, pos);
      });
    });

    let dragSource = null;
    container.querySelectorAll('.rise-block-row[draggable="true"]').forEach((row) => {
      row.addEventListener('dragstart', () => {
        dragSource = { si: Number(row.dataset.dragSec), bi: Number(row.dataset.dragBlk) };
      });
      row.addEventListener('dragover', (ev) => ev.preventDefault());
      row.addEventListener('drop', (ev) => {
        ev.preventDefault();
        if (!dragSource) return;
        const targetSi = Number(row.dataset.dragSec);
        const targetBi = Number(row.dataset.dragBlk);
        if (dragSource.si === targetSi && dragSource.bi !== targetBi) {
          const arr = sections[targetSi].blocks;
          const [moved] = arr.splice(dragSource.bi, 1);
          arr.splice(targetBi, 0, moved);
          dirty = true;
          paint();
        }
        dragSource = null;
      });
    });

    container.querySelectorAll('[data-restore-snap]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/snapshots/${encodeURIComponent(b.dataset.restoreSnap)}/restore`, { method: 'POST' });
          toast('Snapshot restored cleanly.', 'ok');
          renderLessonEditor(container, ctx, courseCode, filename);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  await paint();
}
