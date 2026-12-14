// Utilitários que todas as páginas usam.
//
// Estavam copiados em cada uma — `esc` em sete, `fmtBytes` e `uptime` em três.
// Cópias assim divergem sem que nada aponte para elas: basta alguém corrigir
// uma e não as outras.

import { t } from './i18n.min.js';
import { toast, confirm as slyConfirm } from './notify.min.js';

/** Escapa texto para interpolar em HTML. */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

/** Nome de aplicação como id de CSS: só o que um seletor aceita. */
export function cssId(n) {
  return String(n).replace(/[^A-Za-z0-9_-]/g, '_');
}

/** Bytes em MB ou GB. `null` vira travessão. */
export function fmtBytes(b, dash = '—') {
  if (b == null) return dash;
  const mb = b / 1048576;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

/** Como `fmtBytes`, mas sem casa decimal quando o valor é redondo. */
export function fmtMB(b, dash = '—') {
  if (b == null) return dash;
  const mb = Math.round(b / 1048576);
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB` : `${mb} MB`;
}

/** Tempo decorrido desde `ts` (epoch em segundos).
 *
 * O cálculo é um só; o que muda é a apresentação. `'short'` cabe numa coluna
 * de tabela ("2d 3h"); `'long'` fala com o usuário e é traduzido
 * ("2 dias e 3 horas"). Eram duas funções, e duas funções para uma conta é
 * uma delas esperando ficar para trás.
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

/** Rótulo traduzido do tipo de aplicação. */
export function typeLabel(ty) {
  if (ty === 'node') return t('type.node');
  if (ty === 'binary') return t('type.binary');
  return ty || '—';
}

/** Se esta versão do Node deixa de executar esta entrada TypeScript.
 *
 * Espelha `runtime::node::typescript_refusal` do core, que é quem recusa de
 * fato no start; aqui só se antecipa o aviso. A remoção de tipos ficou ligada
 * por padrão no 22.18.0 e no 23.6.0. Versão ilegível não gera aviso: sem
 * saber, não há o que afirmar.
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

/** Por que o app não está no ar, quando caiu ou não subiu sem ninguém pedir.
 *
 * Vem do core: `last_error` é a última falha registrada (start pela tela, boot
 * ou varredura de portas); `unexpected_stop` é o app marcado para rodar e
 * parado — cobre também a queda do próprio app. `null` quando não há o que
 * alertar.
 */
export function failureOf(a) {
  if (!a || a.status === 'RUNNING') return null;
  const e = a.last_error;
  if (!e && !a.unexpected_stop) return null;
  let texto;
  if (e) {
    const chave = 'app.fail.' + e.code;
    const traduzido = t(chave);
    texto = traduzido !== chave ? traduzido : (e.message || t('app.fail.generic'));
  } else {
    texto = t('app.fail.unexpected');
  }
  let quando = '';
  if (e && e.at) {
    const origem = t('app.fail.origin.' + (e.origin || 'panel'));
    quando = t('app.fail.when', { origin: origem, time: new Date(e.at * 1000).toLocaleString() });
  }
  return { texto, quando };
}

/** Selo de status de um app: online, offline ou com falha. */
export function statusBadge(a) {
  if (a.status === 'RUNNING') return { cls: 'online', label: t('apps.online'), icon: 'fa-circle', title: '' };
  const f = failureOf(a);
  if (f) return { cls: 'offline', label: t('apps.failed'), icon: 'fa-triangle-exclamation', title: f.texto };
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
