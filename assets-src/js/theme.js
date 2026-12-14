import { getRoot } from './dom.min.js';

const ROOT = getRoot();

// The theme the user chose, if any. The panel mirrors DirectAdmin's theme by
// default, but outside the skin there is no DA on the page to watch — so the
// explicit choice is stored here and takes priority.
const THEME_KEY = 'selynt.theme';

function storedTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch (e) {
    return null;   // localStorage blocked (private mode, cookies disabled)
  }
}

function storeTheme(theme) {
  try {
    if (theme) localStorage.setItem(THEME_KEY, theme);
    else localStorage.removeItem(THEME_KEY);
  } catch (e) {}
}

function applyTheme(theme) {
  if (!ROOT) return;
  // The boot mark sits on <html> and only applies up to here: keeping it would
  // mean two sources deciding the same colour, and the boot one does not
  // change when toggling.
  //
  // Only removes it if it is there. `classList.remove` rewrites the attribute
  // even without the class, and <html> is observed just below: each removal
  // became a new mutation, which reapplied the theme, which removed it again —
  // the page froze on "Loading…" and nothing answered clicks.
  const html = document.documentElement;
  if (html.classList.contains('selynt-boot-light')) html.classList.remove('selynt-boot-light');
  ROOT.classList.toggle('theme-light', theme === 'light');
  // The modal backdrop lives outside .selynt-panel; keep it in sync.
  const backdrop = document.getElementById('selynt-modal-backdrop');
  if (backdrop) backdrop.classList.toggle('theme-light', theme === 'light');
}

function currentTheme() {
  return ROOT && ROOT.classList.contains('theme-light') ? 'light' : 'dark';
}

function toggleTheme() {
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  storeTheme(next);
  applyTheme(next);
  return next;
}

function applyDirectAdminTheme() {
  if (!ROOT) return;

  function isProbablyLight() {
    const el = document.documentElement;
    const body = document.body;

    function normalizeThemeValue(v) {
      v = (v || '').toLowerCase().trim();
      if (!v) return null;
      if (v === 'dark' || v === 'night') return 'dark';
      if (v === 'light' || v === 'day') return 'light';
      if (v === 'auto' || v === 'system' || v === 'os' || v === 'default') return 'auto';
      return null;
    }

    function themeFromAttr() {
      const targets = [el, body].filter(Boolean);
      const attrNames = ['data-theme', 'data-color-scheme', 'data-color-mode', 'data-bs-theme'];
      for (const target of targets) {
        for (const attr of attrNames) {
          const t = normalizeThemeValue(target.getAttribute(attr));
          if (t) return t;
        }
      }
      return null;
    }

    function themeFromClasses() {
      const classes = [];
      if (el && el.classList) classes.push(...el.classList);
      if (body && body.classList) classes.push(...body.classList);
      const joined = classes.join(' ').toLowerCase();
      if (/theme-dark|dark-mode|mode-dark|is-dark|\bdark\b/.test(joined)) return 'dark';
      if (/theme-light|light-mode|mode-light|is-light|\blight\b/.test(joined)) return 'light';
      return null;
    }

    const t = themeFromAttr() || themeFromClasses();
    if (t === 'light') return true;
    if (t === 'dark') return false;

    try {
      if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return false;
    } catch (e) {}
    return true;
  }

  const chosen = storedTheme();
  const want = chosen ?? (isProbablyLight() ? 'light' : 'dark');
  // Reapplying the same theme changes nothing on screen and only produces
  // mutations for the observer; apply when it changes, or while the boot mark
  // is still there.
  const bootMark = document.documentElement.classList.contains('selynt-boot-light');
  if (want !== currentTheme() || bootMark) applyTheme(want);
}

if (ROOT) {
  applyDirectAdminTheme();
  try {
    // Mirroring DirectAdmin only makes sense while the user has not chosen:
    // an explicit choice must not be undone by a change in the skin.
    const obs = new MutationObserver(() => {
      if (!storedTheme()) applyDirectAdminTheme();
    });
    if (document.documentElement) obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    if (document.body) obs.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  } catch (e) {}

  const themeBtn = document.getElementById('sly-theme-btn');
  if (themeBtn) themeBtn.addEventListener('click', () => toggleTheme());
}

