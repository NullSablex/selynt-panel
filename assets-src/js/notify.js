// Notices and dialogs: toast, confirm and alert.
//
// They replace the browser's own, which follow neither the panel's theme nor
// its language and lock the page while open.

import { t } from './i18n.min.js';
import { getRoot } from './dom.min.js';

function ensureToastContainer() {
  const root = getRoot();
  if (!root) return null;
  let el = document.getElementById('selynt-toast-container');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'selynt-toast-container';
  el.className = 'selynt-toast-container';
  root.appendChild(el);
  return el;
}

export function toast(type, message, opts) {
  message = (message === undefined || message === null) ? '' : String(message);
  if (!message.trim()) return Promise.resolve();
  opts = opts || {};

  const container = ensureToastContainer();
  if (!container) return Promise.resolve();

  const el = document.createElement('div');
  el.className = 'selynt-toast selynt-toast-' + (type || 'info');
  el.setAttribute('role', 'status');
  el.innerHTML =
    '<div class="selynt-toast-body"></div>' +
    '<button type="button" class="selynt-toast-close" aria-label="' + t('common.close').replace(/"/g, '&quot;') + '">×</button>';

  el.querySelector('.selynt-toast-body').textContent = message;
  const closeBtn = el.querySelector('.selynt-toast-close');

  function close() {
    if (!el.parentNode) return;
    el.classList.add('is-hiding');
    setTimeout(() => { try { el.remove(); } catch (e) {} }, 180);
  }

  closeBtn.addEventListener('click', close);
  container.appendChild(el);

  const ttl = typeof opts.ttlMs === 'number' ? opts.ttlMs : 4200;
  if (ttl > 0) setTimeout(close, ttl);
  return Promise.resolve();
}

function ensureModal() {
  let wrap = document.getElementById('selynt-modal-backdrop');
  if (wrap) return wrap;
  wrap = document.createElement('div');
  wrap.id = 'selynt-modal-backdrop';
  wrap.className = 'selynt-modal-backdrop';
  // Copy the panel's theme class
  const panel = document.querySelector('.selynt-panel');
  if (panel && panel.classList.contains('theme-light')) wrap.classList.add('theme-light');
  wrap.style.display = 'none';
  wrap.innerHTML =
    '<div class="selynt-modal" role="dialog" aria-modal="true">' +
      '<div class="selynt-modal-title" id="selyntModalTitle"></div>' +
      '<div class="selynt-modal-text" id="selyntModalText"></div>' +
      '<div class="selynt-modal-actions">' +
        '<button type="button" class="btn-outline" id="selyntModalCancel"></button>' +
        '<button type="button" class="btn-outline" id="selyntModalOk"></button>' +
      '</div>' +
    '</div>';
  // Appended to body to avoid clipping by overflow:hidden in parent containers
  document.body.appendChild(wrap);
  return wrap;
}

export function confirm(opts) {
  opts = opts || {};
  const title = String(opts.title || t('common.confirm'));
  const text = String(opts.text || '');
  const okText = String(opts.okText || t('common.yes'));
  const cancelText = String(opts.cancelText || t('common.cancel'));

  const backdrop = ensureModal();
  const titleEl = backdrop.querySelector('#selyntModalTitle');
  const textEl = backdrop.querySelector('#selyntModalText');
  const okBtn = backdrop.querySelector('#selyntModalOk');
  const cancelBtn = backdrop.querySelector('#selyntModalCancel');

  titleEl.textContent = title;
  textEl.textContent = text;
  okBtn.textContent = okText;
  cancelBtn.textContent = cancelText;
  cancelBtn.style.display = '';

  backdrop.style.display = 'flex';
  try { document.body.classList.add('selynt-modal-open'); } catch (e) {}

  return new Promise((resolve) => {
    function cleanup(result) {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      backdrop.style.display = 'none';
      try { document.body.classList.remove('selynt-modal-open'); } catch (e) {}
      resolve(result);
    }
    function onOk() { cleanup(true); }
    function onCancel() { cleanup(false); }
    function onBackdrop(e) { if (e.target === backdrop) cleanup(false); }
    function onKey(e) {
      if (e.key === 'Escape') cleanup(false);
      if (e.key === 'Enter') cleanup(true);
    }

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
    try { okBtn.focus(); } catch (e) {}
  });
}

// `text` is the normal path and escapes on its own. `html` exists for the
// handful of dialogs that need structure (a list with buttons, for example)
// and must only get markup built here in the panel, never a string from the
// user or the server that did not go through `esc`.
export function alert(opts) {
  opts = opts || {};
  const title = String(opts.title || t('common.warn'));
  const text = String(opts.text || '');
  const html = opts.html == null ? null : String(opts.html);
  const okText = String(opts.okText || t('common.ok'));
  // Optional secondary action, in the footer left of the main button: where
  // users already look for the dialog's buttons.
  //
  //   { text, className, onClick, closes }
  //
  // `closes: false` keeps the dialog open — for an action that changes the
  // content instead of ending it, like stopping a job and reading on in the
  // log. The default is to close, which is what a footer button is expected
  // to do.
  let extra = opts.extra || null;

  const backdrop = ensureModal();
  const titleEl = backdrop.querySelector('#selyntModalTitle');
  const textEl = backdrop.querySelector('#selyntModalText');
  const okBtn = backdrop.querySelector('#selyntModalOk');
  const cancelBtn = backdrop.querySelector('#selyntModalCancel');

  titleEl.textContent = title;
  if (html === null) textEl.textContent = text;
  else textEl.innerHTML = html;
  okBtn.textContent = okText;

  function paintExtra() {
    if (!extra) {
      cancelBtn.style.display = 'none';
      return;
    }
    cancelBtn.style.display = '';
    cancelBtn.textContent = String(extra.text || '');
    cancelBtn.className = String(extra.className || 'btn-outline') + ' selynt-modal-extra';
  }
  paintExtra();

  backdrop.style.display = 'flex';
  try { document.body.classList.add('selynt-modal-open'); } catch (e) {}

  const p = new Promise((resolve) => {
    function onExtra() {
      const act = extra;
      if (!act) return;
      if (act.closes !== false) cleanup();
      try { act.onClick(); } catch (e) {}
    }
    function cleanup() {
      cancelBtn.removeEventListener('click', onExtra);
      cancelBtn.className = 'btn-outline';
      okBtn.removeEventListener('click', onOk);
      backdrop.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      backdrop.style.display = 'none';
      try { document.body.classList.remove('selynt-modal-open'); } catch (e) {}
      resolve();
    }
    function onOk() { cleanup(); }
    function onBackdrop(e) { if (e.target === backdrop) cleanup(); }
    function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter') cleanup(); }

    cancelBtn.addEventListener('click', onExtra);
    okBtn.addEventListener('click', onOk);
    backdrop.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
    try { okBtn.focus(); } catch (e) {}
  });

  // Lets the dialog be updated while open, without the caller having to look
  // up the modal's elements by id.
  p.setExtra = (nova) => { extra = nova || null; paintExtra(); };
  p.setHtml = (markup) => { textEl.innerHTML = String(markup); };
  return p;
}
