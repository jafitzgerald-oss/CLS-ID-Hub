/** Clean modular mount points for future workflows (Google Skills Studio & General ID Work). */

import { esc } from '../api.js';

export async function renderFutureWorkflow(container, workflow, ctx) {
  if (!workflow) {
    container.innerHTML = '<div class="empty-state">Workflow not found.</div>';
    return;
  }

  const modules = workflow.planned_modules || [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(workflow.name)}</h1>
        <p class="page-subtitle">${esc(workflow.subtitle)}</p>
      </div>
      <div class="header-actions">
        <span class="pill pill-protected">Separate workflow slot (Phase 2)</span>
        <button type="button" class="btn btn-primary" id="fw-back-pe">Switch to Partner Enablement</button>
      </div>
    </div>

    <div class="notice notice-info">
      <div>This workflow is cleanly isolated in the CLS Studio shell and router (<span class="mono">core/workflows.py</span>) so it can be built independently without changing Partner Enablement code or data.</div>
    </div>

    <section class="section-block">
      <h2 style="margin-bottom:14px;">Planned workflow modules</h2>
      <div class="card-grid">
        ${modules
          .map(
            (m) => `
          <article class="card">
            <h3>${esc(m.title)}</h3>
            <p>${esc(m.detail)}</p>
          </article>
        `,
          )
          .join('')}
      </div>
    </section>
  `;

  container.querySelector('#fw-back-pe')?.addEventListener('click', () => {
    ctx.navigate('partner_enablement', 'dashboard');
  });
}
