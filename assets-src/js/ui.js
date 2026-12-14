// Utilities every page uses.
//
// They used to be copied into each one — `esc` in seven, `fmtBytes` and
// `uptime` in three. Copies like that drift apart with nothing pointing at
// them: it takes someone fixing one and not the others.

import { t } from './i18n.min.js';
import { toast, confirm as slyConfirm } from './notify.min.js';

/** Escapes text for interpolation into HTML. */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

/** An application name as a CSS id: only what a selector accepts. */
export function cssId(n) {
  return String(n).replace(/[^A-Za-z0-9_-]/g, '_');
}

/** Bytes as MB or GB. `null` becomes a dash. */
export function fmtBytes(b, dash = '—') {
  if (b == null) return dash;
  const mb = b / 1048576;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

/** Like `fmtBytes`, but without a decimal place when the value is round. */
export function fmtMB(b, dash = '—') {
  if (b == null) return dash;
  const mb = Math.round(b / 1048576);
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB` : `${mb} MB`;
}

/** Time elapsed since `ts` (epoch seconds).
 *
 * There is one calculation; what changes is the presentation. `'short'` fits
 * a table column ("2d 3h"); `'long'` speaks to the user and is translated
 * ("2 days and 3 hours"). There used to be two functions, and two functions
 * for one sum is one of them waiting to fall behind.
 */
export function uptime(ts, format = 'short') {
  let s = Math.max(0, Math.floor(Date.now() / 1000 - ts));

  if (format === 'long') {
    if (s < 60) return t('time.now');
    const unidades = [
      [31536000, 'time.year', 'time.years'],
      [2592000, 'time.month', 'time.months'],
      [86400, 'time.day', 'time.days'],
      [3600, 'time.hour', 'time.hours'],
      [60, 'time.minute', 'time.minutes'],
    ];
    const partes = [];
    for (const [seg, sing, plur] of unidades) {
      const v = Math.floor(s / seg);
      if (v > 0) {
        partes.push(`${v} ${t(v === 1 ? sing : plur)}`);
        s %= seg;
      }
      if (partes.length === 2) break;
    }
    return partes.join(t('time.connector'));
  }

  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Translated label of the application type. */
export function typeLabel(ty) {
  if (ty === 'node') return t('type.node');
  if (ty === 'binary') return t('type.binary');
  return ty || '—';
}

/** Whether this Node version cannot run this TypeScript entry.
 *
 * Mirrors the core's `runtime::node::typescript_refusal`, which is what
 * actually refuses at start; this only brings the warning forward. Type
 * stripping became on by default in 22.18.0 and 23.6.0. An unreadable version
 * raises no warning: without knowing, there is nothing to assert.
 */
export function tsUnsupported(entry, version) {
  if (!/\.(ts|mts|cts)$/.test(String(entry || '').trim())) return false;
  const m = /^v?(\d+)\.(\d+)/.exec(String(version || ''));
  if (!m) return false;
  const major = Number(m[1]), minor = Number(m[2]);
  if (major <= 21) return true;
  if (major === 22) return minor < 18;
  if (major === 23) return minor < 6;
  return false;
}

/** Why the app is not up, when it went down or did not come up unasked.
 *
 * Comes from the core: `last_error` is the last recorded failure (start from
 * the page, boot or port sweep); `unexpected_stop` is an app marked to run and
 * stopped — it also covers the app crashing on its own. `null` when there is
 * nothing to warn about.
 */
export function failureOf(a) {
  if (!a || a.status === 'RUNNING') return null;
  const e = a.last_error;
  if (!e && !a.unexpected_stop) return null;
  let text;
  if (e) {
    const key = 'app.fail.' + e.code;
    const traduzido = t(key);
    text = traduzido !== key ? traduzido : (e.message || t('app.fail.generic'));
  } else {
    text = t('app.fail.unexpected');
  }
  let quando = '';
  if (e && e.at) {
    const origem = t('app.fail.origin.' + (e.origin || 'panel'));
    quando = t('app.fail.when', { origin: origem, time: new Date(e.at * 1000).toLocaleString() });
  }
  return { text, quando };
}

/** An app's status badge: online, offline or failed. */
export function statusBadge(a) {
  if (a.status === 'RUNNING') return { cls: 'online', label: t('apps.online'), icon: 'fa-circle', title: '' };
  const f = failureOf(a);
  if (f) return { cls: 'offline', label: t('apps.failed'), icon: 'fa-triangle-exclamation', title: f.text };
  return { cls: 'offline', label: t('apps.offline'), icon: 'fa-circle-xmark', title: '' };
}

// Removes an app after the user confirms, shared by the list and the app page.
// Deleting the directory of an app that shares it with others deletes those
// too: the core refuses with `cwd_shared` and names them, and only a second,
// explicit confirmation goes on. Resolves to whether the app was removed.
export async function removeApp(api, name) {
  const label = t('apps.action.remove');
  const ok = await slyConfirm({
    title: t('apps.confirm.title', { action: label }),
    text: t('apps.confirm.text', { action_lower: label.toLowerCase(), name }),
    okText: label,
    cancelText: t('common.cancel'),
  });
  if (!ok) return false;
  const del = await slyConfirm({
    title: t('apps.confirm.delete_title'),
    text: t('apps.confirm.delete_text'),
    okText: t('apps.confirm.delete_yes'),
    cancelText: t('apps.confirm.delete_no'),
  });
  const p = new URLSearchParams({ name, action: 'remove' });
  if (del) p.set('delete_dir', '1');
  const send = () => fetch(`${api}/action.raw?${p}`, { method: 'POST' })
    .then((r) => r.json()).catch(() => ({ ok: false }));

  let r = await send();
  if (!r.ok && r.error === 'cwd_shared') {
    const sure = await slyConfirm({
      title: t('apps.confirm.shared_title'),
      text: t('apps.confirm.shared_text', { detail: r.message || '' }),
      okText: t('apps.confirm.shared_yes'),
      cancelText: t('common.cancel'),
    });
    if (!sure) return false;
    p.set('confirm_shared', '1');
    r = await send();
  }
  if (r.ok) {
    toast('success', t('apps.confirm.success', { action_done: t('apps.action.remove_done') }));
    return true;
  }
  toast('error', r.message || r.error || t('errors.action_failed'));
  return false;
}
