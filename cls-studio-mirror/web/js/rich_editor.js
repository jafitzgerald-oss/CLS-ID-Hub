/** Reusable rich-text WYSIWYG editor component for CLS Studio Block Inspector. */

import { esc } from './api.js';
import { iconBtn } from './icons.js';

export function renderRichEditorField(id, label, initialHtml) {
  return `
    <div class="form-field full">
      <label class="form-label" for="${esc(id)}">${esc(label)}</label>
      <div class="rich-editor-wrap" data-rich-wrap="${esc(id)}">
        <div class="rich-editor-toolbar" role="toolbar" aria-label="Text formatting">
          ${iconBtn({ icon: 'bold', tip: 'Bold (Ctrl+B)', size: 'xs', attrs: `data-re-cmd="bold" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'italic', tip: 'Italic (Ctrl+I)', size: 'xs', attrs: `data-re-cmd="italic" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'code', tip: 'Toggle inline code', size: 'xs', attrs: `data-re-cmd="code" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'link', tip: 'Insert link', size: 'xs', attrs: `data-re-cmd="link" data-re-target="${esc(id)}"` })}
          <span class="toolbar-divider" aria-hidden="true"></span>
          ${iconBtn({ icon: 'list_ul', tip: 'Bulleted list', size: 'xs', attrs: `data-re-cmd="insertUnorderedList" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'list_ol', tip: 'Numbered list', size: 'xs', attrs: `data-re-cmd="insertOrderedList" data-re-target="${esc(id)}"` })}
          <span class="toolbar-divider" aria-hidden="true"></span>
          ${iconBtn({ icon: 'clear_fmt', tip: 'Clear formatting', size: 'xs', attrs: `data-re-cmd="removeFormat" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'undo', tip: 'Undo', size: 'xs', attrs: `data-re-cmd="undo" data-re-target="${esc(id)}"` })}
          ${iconBtn({ icon: 'redo', tip: 'Redo', size: 'xs', attrs: `data-re-cmd="redo" data-re-target="${esc(id)}"` })}
        </div>
        <div id="${esc(id)}" class="rich-editor-surface" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true">${initialHtml || ''}</div>
      </div>
    </div>
  `;
}

function toggleCodeSelection(surface) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!surface.contains(range.commonAncestorContainer)) return;

  const ancestor = range.commonAncestorContainer.nodeType === 1
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement;
  const existingCode = ancestor ? ancestor.closest('code') : null;
  if (existingCode && surface.contains(existingCode)) {
    const txt = document.createTextNode(existingCode.textContent || '');
    existingCode.parentNode.replaceChild(txt, existingCode);
    return;
  }

  const text = sel.toString();
  if (!text) return;
  const codeEl = document.createElement('code');
  codeEl.textContent = text;
  range.deleteContents();
  range.insertNode(codeEl);
}

export function bindRichEditors(root) {
  root.querySelectorAll('.rich-editor-surface').forEach((surface) => {
    surface.addEventListener('paste', (ev) => {
      ev.preventDefault();
      const text = (ev.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, text);
    });
  });

  root.querySelectorAll('[data-re-cmd]').forEach((btn) => {
    // Keep text selection alive when clicking toolbar buttons
    btn.addEventListener('mousedown', (ev) => ev.preventDefault());
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.reTarget;
      const surface = root.querySelector(`#${CSS.escape(targetId)}`);
      if (!surface) return;
      surface.focus();
      const cmd = btn.dataset.reCmd;
      if (cmd === 'code') {
        toggleCodeSelection(surface);
      } else if (cmd === 'link') {
        const url = window.prompt('Enter destination URL (https://...):', 'https://docs.cloud.google.com/');
        if (url && url.trim()) {
          document.execCommand('createLink', false, url.trim());
        }
      } else {
        document.execCommand(cmd, false, null);
      }
    });
  });
}

export function getRichEditorHtml(root, id) {
  const el = root.querySelector(`#${CSS.escape(id)}`);
  if (!el) return '';
  return el.innerHTML
    .replace(/<(\/?)b\b([^>]*)>/gi, '<$1strong$2>')
    .replace(/<(\/?)i\b([^>]*)>/gi, '<$1em$2>')
    .trim();
}
