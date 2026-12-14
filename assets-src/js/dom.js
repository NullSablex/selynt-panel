// Access to the panel's root element.
//
// Everything of the panel lives inside `.selynt-panel`; the rest of the page
// is DirectAdmin's skin, which is not ours to touch.

function getRoot() {
  return document.querySelector('.selynt-panel') || document.body;
}
export { getRoot };
