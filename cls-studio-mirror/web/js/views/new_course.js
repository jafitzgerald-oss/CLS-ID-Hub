/** Guided Rise-style New Course Wizard (Stage 0 Outline -> Stage 2 Canonical HTML5). */

import { api, esc, toast } from '../api.js';

const SCENARIO_PRESETS = [
  { company: 'Cymbal Direct', grounding: 'Brittle Prompt to Engineered Agent', domain: 'Retail & omnichannel agents' },
  { company: 'Cymbal Jetskis', grounding: 'Foiled Again!', domain: 'Security, identity & governance' },
  { company: 'Cymbal Bank', grounding: 'Hallucinated to Grounded', domain: 'Financial services, data & RAG' },
  { company: 'Cymbal Health', grounding: 'Blindspot to Breakthrough', domain: 'Healthcare, SRE & observability' },
];

export async function renderNewCourse(container, ctx) {
  const writableDesks = ctx.state.desks.filter((d) => d.writable);
  const activeDesk = ctx.getActiveDesk();
  let selectedDeskId = (activeDesk && activeDesk.writable) ? activeDesk.id : (writableDesks[0]?.id || '');

  const draft = {
    course_code: '',
    title: '',
    level: 'Intermediate',
    duration_minutes: 60,
    audience: 'Partner Architects, Cloud Engineers, and GenAI Developers',
    prerequisites: 'Baseline familiarity with Google Cloud IAM, Cloud Run, and REST APIs.',
    scenario_company: 'Cymbal Direct',
    grounding_enabled: true,
    grounding_title: 'Brittle Prompt to Engineered Agent',
    objectives: [
      'Design a deterministic architecture for production workloads on Google Cloud.',
      'Apply least-privilege IAM and validation guardrails across service boundaries.',
    ],
    lessons: [
      { title: 'Explore the production scenario architecture', overview: 'Map the baseline components and identify why naive prototypes fail.' },
      { title: 'Implement core production patterns', overview: 'Build typed interfaces, bounded retries, and automated checks.' },
    ],
  };

  function paint() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Create a new Partner Enablement course</h1>
          <p class="page-subtitle">Generate <span class="mono">course_manifest.yaml</span>, research notes, and canonical <span class="mono">lesson-shell</span> HTML5 pages ready for the Rise Block Editor.</p>
        </div>
      </div>

      ${
        writableDesks.length === 0
          ? `<div class="notice notice-warn">
              <div><strong>No writable Desk available:</strong> Desk 1 is locked read-only. Create a new feature branch Desk first so your new course lives on an isolated branch.</div>
              <button type="button" class="btn btn-primary" id="nc-go-branches">Create feature branch Desk</button>
            </div>`
          : ''
      }

      <div class="card" style="margin-bottom:18px;">
        <h2>1. Target Desk & course identity</h2>
        <div class="form-grid" style="margin-top:6px;">
          <div class="form-field">
            <label class="form-label" for="nc-desk">Writable Git Desk</label>
            <select id="nc-desk" class="select-input">
              ${writableDesks.map((d) => `<option value="${esc(d.id)}" ${d.id === selectedDeskId ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="nc-code">Course code (format: P-CCCCCC-A)</label>
            <input id="nc-code" class="input mono" placeholder="P-AGENT-A" value="${esc(draft.course_code)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="nc-title">Course title (Title Case)</label>
            <input id="nc-title" class="input" placeholder="Build Resilient Agents on Google Cloud" value="${esc(draft.title)}" />
          </div>
          <div class="form-field">
            <label class="form-label" for="nc-level">Course level</label>
            <select id="nc-level" class="select-input">
              ${['Introductory', 'Intermediate', 'Advanced'].map((l) => `<option value="${l}" ${draft.level === l ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="nc-duration">Estimated duration (minutes)</label>
            <input id="nc-duration" type="number" min="15" max="480" class="input" value="${esc(draft.duration_minutes)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="nc-audience">Target audience</label>
            <input id="nc-audience" class="input" value="${esc(draft.audience)}" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="nc-prereq">Prerequisites</label>
            <input id="nc-prereq" class="input" value="${esc(draft.prerequisites)}" />
          </div>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h2>2. Cymbal scenario & Without vs. With module</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
          ${SCENARIO_PRESETS.map(
            (p, idx) => `<button type="button" class="btn btn-sm ${draft.scenario_company === p.company ? 'btn-primary' : 'btn-tonal'}" data-preset-idx="${idx}">${esc(p.company)} (${esc(p.domain)})</button>`,
          ).join('')}
        </div>
        <div class="form-grid" style="margin-top:10px;">
          <div class="form-field">
            <label class="form-label" for="nc-company">Scenario company</label>
            <input id="nc-company" class="input" value="${esc(draft.scenario_company)}" />
          </div>
          <div class="form-field">
            <label class="form-label" for="nc-grounding">Grounding module title</label>
            <input id="nc-grounding" class="input" value="${esc(draft.grounding_title)}" />
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin-top:6px;">
          <input type="checkbox" id="nc-grounding-enabled" ${draft.grounding_enabled ? 'checked' : ''} />
          <span>Include recurring Without vs. With grounding scenario in each lesson</span>
        </label>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <div class="section-bar" style="margin-bottom:4px;">
          <h2>3. Course objectives & lesson outline</h2>
          <button type="button" class="btn btn-sm btn-tonal" id="nc-add-lesson-btn">Add lesson</button>
        </div>

        <div class="form-field" style="margin-bottom:14px;">
          <label class="form-label" for="nc-objectives">Course-level learning objectives (1 per line, start with approved Bloom's verbs)</label>
          <textarea id="nc-objectives" class="textarea">${esc(draft.objectives.join('\n'))}</textarea>
        </div>

        <div id="nc-lessons-list" style="display:flex;flex-direction:column;gap:10px;">
          ${draft.lessons
            .map(
              (l, idx) => `
            <div style="border:1px solid var(--border);border-radius:6px;padding:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong>Lesson ${idx + 1} (Sentence case title)</strong>
                ${draft.lessons.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-del-lesson="${idx}">Remove</button>` : ''}
              </div>
              <div class="form-grid">
                <div class="form-field">
                  <label class="form-label">Lesson title</label>
                  <input class="input" data-l-title="${idx}" value="${esc(l.title)}" />
                </div>
                <div class="form-field">
                  <label class="form-label">Short overview</label>
                  <input class="input" data-l-overview="${idx}" value="${esc(l.overview)}" />
                </div>
              </div>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>

      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" class="btn" id="nc-cancel-btn">Cancel</button>
        <button type="button" class="btn btn-primary" id="nc-submit-btn" ${writableDesks.length === 0 ? 'disabled' : ''}>Generate course & open Rise Builder</button>
      </div>
    `;

    function syncDraftFromDom() {
      const deskSel = container.querySelector('#nc-desk');
      if (deskSel) selectedDeskId = deskSel.value;
      draft.course_code = container.querySelector('#nc-code')?.value || '';
      draft.title = container.querySelector('#nc-title')?.value || '';
      draft.level = container.querySelector('#nc-level')?.value || 'Intermediate';
      draft.duration_minutes = Number(container.querySelector('#nc-duration')?.value || 60);
      draft.audience = container.querySelector('#nc-audience')?.value || '';
      draft.prerequisites = container.querySelector('#nc-prereq')?.value || '';
      draft.scenario_company = container.querySelector('#nc-company')?.value || '';
      draft.grounding_title = container.querySelector('#nc-grounding')?.value || '';
      draft.grounding_enabled = Boolean(container.querySelector('#nc-grounding-enabled')?.checked);
      draft.objectives = (container.querySelector('#nc-objectives')?.value || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      container.querySelectorAll('[data-l-title]').forEach((inp) => {
        const i = Number(inp.dataset.lTitle);
        if (draft.lessons[i]) draft.lessons[i].title = inp.value;
      });
      container.querySelectorAll('[data-l-overview]').forEach((inp) => {
        const i = Number(inp.dataset.lOverview);
        if (draft.lessons[i]) draft.lessons[i].overview = inp.value;
      });
    }

    container.querySelector('#nc-go-branches')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'branches'));
    container.querySelector('#nc-cancel-btn')?.addEventListener('click', () => ctx.navigate('partner_enablement', 'dashboard'));

    container.querySelectorAll('[data-preset-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        const preset = SCENARIO_PRESETS[Number(btn.dataset.presetIdx)];
        if (preset) {
          draft.scenario_company = preset.company;
          draft.grounding_title = preset.grounding;
          paint();
        }
      });
    });

    container.querySelector('#nc-add-lesson-btn')?.addEventListener('click', () => {
      syncDraftFromDom();
      draft.lessons.push({
        title: `Lesson ${draft.lessons.length + 1} topic`,
        overview: 'Explain and practice the next engineering pattern.',
      });
      paint();
    });

    container.querySelectorAll('[data-del-lesson]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftFromDom();
        draft.lessons.splice(Number(btn.dataset.delLesson), 1);
        paint();
      });
    });

    container.querySelector('#nc-submit-btn')?.addEventListener('click', async (ev) => {
      syncDraftFromDom();
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Generating canonical HTML5 course...';
      try {
        const res = await api('/api/courses/create', {
          method: 'POST',
          body: {
            desk_id: selectedDeskId,
            ...draft,
          },
        });
        ctx.state.activeDeskId = res.desk_id;
        await ctx.refreshDesks();
        toast(`Created ${res.course_code} with ${res.files.length} files.`, 'ok');
        ctx.navigate('partner_enablement', 'course_outline', { courseCode: res.course_code });
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Generate course & open Rise Builder';
      }
    });
  }

  paint();
}
