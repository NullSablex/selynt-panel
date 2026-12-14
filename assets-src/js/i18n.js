// Client-side translation.
//
// The dictionary arrives ready in `window.__SELYNT_I18N`, built by PHP: the
// page already knows the language when it renders, and fetching it again here
// would only give the two a chance to disagree.

export function t(key, vars) {
  const bundle = (typeof window !== 'undefined' && window.__SELYNT_I18N) || null;
  const dict = (bundle && bundle.dict) || {};
  let s = dict[key];
  if (s === undefined) s = key;
  if (vars) {
    for (const k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        s = s.split('{' + k + '}').join(String(vars[k]));
      }
    }
  }
  return s;
}

export function locale() {
  const bundle = (typeof window !== 'undefined' && window.__SELYNT_I18N) || null;
  return (bundle && bundle.locale) || 'en';
}
