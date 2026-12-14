// Height available to the panel.
//
// The panel is served inside a DirectAdmin iframe, so `100vh` measures the
// whole window and not the space left over. This measure becomes the CSS
// variable the layout uses.

import { getRoot } from './dom.min.js';

export function setAvailableHeight() {
  try {
    const root = getRoot();
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const available = Math.max(320, (window.innerHeight || 0) - (rect.top || 0));
    root.style.setProperty('--selynt-available-height', available + 'px');
  } catch (e) {}
}

// The measure applies on first paint and on every window change; without the
// listener the panel shrinks or overflows when the user resizes.
function init() {
  setAvailableHeight();
  window.addEventListener('resize', setAvailableHeight);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
