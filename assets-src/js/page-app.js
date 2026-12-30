// An application's page: state, stats, logs and the user's actions.
//
// The page hands over the application name and the API path in
// `window.__SELYNT_APP`; everything else lives here.

import { t } from './i18n.min.js';
import { toast, confirm as slyConfirm, alert as slyAlert } from './notify.min.js';
import { esc, failureOf, fmtMB, removeApp, statusBadge, typeLabel, tsUnsupported, uptime } from './ui.min.js';

const { name: NAME, apiBase: API } = window.__SELYNT_APP ?? {};

let activeTab='out',nodeVersions=[],appRunning=false;
let currentApp=null;   // last app record from apps.raw, read by the run dialog
// Dependency state, native modules and npm preset, from `scripts`. They feed
// the "Dependencies" row and the rebuild warning on a version switch.
let infoDeps=null;
async function loadDeps(){
  const r=await fetch(`${API}/scripts.raw?name=${encodeURIComponent(NAME)}`).then(x=>x.json()).catch(()=>null);
  infoDeps=r&&r.ok?{deps:r.deps||'unknown',natives:r.native_packages||[],policy:r.policy||{}}:null;
}

await fetch(`${API}/nodes.raw`).then(r=>r.json()).then(r=>{if(r&&r.ok)nodeVersions=r.versions||[];}).catch(()=>{});

function iconFor(type){
  if(type==='node') return {icon:'fa-brands fa-node-js',cls:'icon-node'};
  if(type==='binary') return {icon:'fa-solid fa-gears',cls:''};
  return {icon:'fa-solid fa-cube',cls:''};
}

function tab(tg){
  activeTab=tg;
  document.querySelectorAll('.log-tab-btn').forEach((b,i)=>b.classList.toggle('active',['out','err'][i]===tg));
  document.querySelectorAll('.log-pane').forEach(p=>p.classList.remove('active'));
  document.getElementById('pane-'+tg).classList.add('active');
  loadLog(tg);
}
window.tab=tab;

// Fetches the limits in force. Runs before loadStatus, which draws the row
// using `memPinned`/`memMax`.
async function loadStats(){
  const r=await fetch(`${API}/stats.raw?name=${encodeURIComponent(NAME)}`)
    .then(r=>r.json()).catch(()=>null);
  if(!r||!r.ok)return;
  memPinned=r.memory.pinned??null;
  memMax=r.memory.max??r.memory.limit??null;
  memUsed=r.running?(r.memory.used??null):null;
}

async function loadStatus(){
  const r=await fetch(`${API}/apps.raw`).then(r=>r.json()).catch(()=>null);
  if(!r||!r.ok)return;
  const a=(r.apps||[]).find(a=>a.name===NAME);if(!a)return;
  const run=a.status==='RUNNING';
  appRunning=run;
  currentApp=a;

  const ic=iconFor(a.type);
  document.getElementById('app-icon').innerHTML=`<i class="${ic.icon}${ic.cls?' '+ic.cls:''}"></i>`;

  const bdg=document.getElementById('app-badge');
  const sb=statusBadge(a);
  bdg.textContent=sb.label;
  bdg.className='badge '+(run?'badge-online':'badge-offline');
  bdg.title=sb.title;

  // Went down or did not come up without anyone asking: say why and what to
  // do, instead of showing just "stopped".
  const f=failureOf(a);
  document.getElementById('app-alert').innerHTML=f
    ?'<div class="nv-warn"><i class="fa-solid fa-triangle-exclamation"></i><span>'+
      esc(f.text)+(f.quando?' '+esc(f.quando):'')+' '+esc(t('app.fail.hint'))+'</span></div>'
    :'';

  const rows=[
    ['fa-solid fa-server',t('app.field.type'),typeLabel(a.type)],
    ['fa-solid fa-globe',t('app.field.host'),esc(a.host)],
    ['fa-solid fa-folder',t('app.field.cwd'),esc(a.cwd)],
    ['fa-solid fa-file-code',t('app.field.entry'),entryControl(a.entry||'')],
  ];
  if(a.type==='node'){
    const nv=nodeVersions.find(v=>v.path===a.node_version);
    const configured=!!a.node_version;
    const missing=configured&&!nv;
    // With no runtime configured, prefer the fallback entry's label — it carries
    // the actual system version ("25.9.0 (default)") instead of a bare "default".
    const sysDefault=nodeVersions.find(v=>!v.path);
    // With no version configured, the app runs on the system's default Node.
    const verEmUso=nv?nv.version:(!configured&&sysDefault?sysDefault.version:'');
    const label=nv?nv.label
      :(configured?t('app.nv.configured_missing'):(sysDefault?sysDefault.label:t('app.nv.default')));
    // nodes.raw falls back to a single entry with an empty `path` when the admin
    // configured no runtimes — that is the system default, not something you can
    // pick. Offering it produced a one-option selector whose confirm failed with
    // "node_version is required", so only count entries with a real path.
    const selectable=nodeVersions.filter(v=>v.path);
    const canSelect=selectable.length>0&&(selectable.length>1||missing||!configured);
    if(canSelect){
      const opts=selectable.map(v=>`<option value="${esc(v.path)}"${v.path===a.node_version?' selected':''}>${esc(v.label)}</option>`).join('');
      const warn=(missing?`<div class="nv-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(t('app.nv.warn_missing'))}</div>`:'')+
        `<div class="nv-warn" id="rb-warn" style="display:none"><i class="fa-solid fa-triangle-exclamation"></i> <span id="rb-warn-text"></span></div>`+
        `<div class="nv-warn" id="ts-warn" style="display:${tsUnsupported(a.entry,verEmUso)?'':'none'}"><i class="fa-solid fa-triangle-exclamation"></i> <span id="ts-warn-text">${esc(tsText(a.entry,verEmUso))}</span></div>`;
      const tip=run?t('app.nv.tooltip_running'):t('app.nv.tooltip_stopped');
      // `is-dirty` up front when nothing is configured yet: picking any version
      // is a real change, so the confirm button must be usable right away.
      const dirty=configured&&nv?'':' is-dirty';
      rows.push(['fa-brands fa-node-js',t('app.field.node'),`${warn}<span class="nv-control${dirty}" id="nv-control" data-current="${esc(configured?a.node_version:'')}"><select id="nv-select" class="inline-select" onchange="markNvDirty()">${opts}</select><button class="btn-xs btn-soft" onclick="changeNodeVersion()" title="${esc(tip)}"><i class="fa-solid fa-check"></i></button></span>`]);
    } else {
      rows.push(['fa-brands fa-node-js',t('app.field.node'),esc(label)]);
    }
  }
  // The node_modules folder sits inside the application, visible to the
  // customer over FTP. The row says its state and that the panel generates it
  // — deleting it by mistake leaves the application unable to start.
  if(a.type==='node'&&infoDeps&&infoDeps.deps!=='unknown'){
    rows.push(['fa-solid fa-cubes',t('app.field.deps'),
      `${esc(t('app.deps.'+infoDeps.deps))}<div class="text-muted">${esc(t('app.deps.folder_hint'))}</div>`]);
  }
  rows.push(['fa-solid fa-memory',t('app.field.memlimit'),memLimitControl()]);
  if(run&&a.started_at) rows.push(['fa-solid fa-clock',t('app.field.uptime'),uptime(a.started_at, 'long')]);
  rows.push(['fa-solid fa-calendar',t('app.field.created'),a.created_at?new Date(a.created_at*1000).toLocaleString():t('app.log.dash')]);
  // The periodic refresh must not wipe an edit in progress: if the limit
  // control is dirty or focused, we keep the *node* and put it back afterwards.
  // Keeping `outerHTML` would not do: the value chosen in a <select> and the
  // text typed in an <input> live in the DOM, not in the attributes, so the
  // serialized markup would bring back the old state.
  const memBox=document.getElementById('mem-control');
  const editing=memBox&&(memBox.classList.contains('is-dirty')||memBox.contains(document.activeElement));
  const keep=editing?memBox:null;
  const hadFocus=editing&&memBox.contains(document.activeElement)
    ?document.activeElement.id:null;

  document.getElementById('app-info').innerHTML=rows.map(([ic,lbl,val])=>
    `<div class="stat-row"><span class="stat-label"><i class="${ic}"></i> ${lbl}</span><span class="stat-value">${val}</span></div>`
  ).join('');

  // Puts back the preserved node, with the user's choice and text.
  if(keep){
    const fresh=document.getElementById('mem-control');
    if(fresh){
      fresh.replaceWith(keep);
      if(hadFocus){
        const el=document.getElementById(hadFocus);
        if(el)el.focus();
      }
    }
  }

  let btns='';
  if(run){
    btns+=`<button class="btn-xs btn-soft" onclick="act('restart')"><i class="fa-solid fa-arrows-rotate"></i> ${esc(t('apps.action.restart'))}</button>`;
    btns+=`<button class="btn-xs btn-danger" onclick="act('stop')"><i class="fa-solid fa-stop"></i> ${esc(t('apps.action.stop'))}</button>`;
  } else {
    btns+=`<button class="btn-xs btn-soft" onclick="act('start')"><i class="fa-solid fa-play"></i> ${esc(t('apps.action.start'))}</button>`;
  }
  btns+=`<button class="btn-xs btn-soft" onclick="openScripts()"><i class="fa-solid fa-terminal"></i> ${esc(t('app.run.action'))}</button>`;
  btns+=`<button class="btn-xs btn-danger" onclick="doRemove()"><i class="fa-solid fa-trash"></i> ${esc(t('apps.action.remove'))}</button>`;
  document.getElementById('app-actions').innerHTML=btns;
}

async function act(a){
  const actionLabel=t('apps.action.'+a);
  const actionDone=t('apps.action.'+a+'_done');
  const ok=await slyConfirm({
    title:t('apps.confirm.title',{action:actionLabel}),
    text:t('apps.confirm.text',{action_lower:actionLabel.toLowerCase(),name:NAME}),
    okText:actionLabel,
    cancelText:t('common.cancel')
  });
  if(!ok)return;
  const p=new URLSearchParams({name:NAME,action:a});
  const r=await fetch(`${API}/action.raw?${p}`,{method:'POST'}).then(r=>r.json()).catch(()=>({ok:false}));
  if(r.ok){
    toast('success',t('apps.confirm.success',{action_done:actionDone}));
  } else {
    const known={typescript_unsupported:'app.ts.start_refused'}[r.error];
    toast('error',known?t(known):(r.message||r.error||t('errors.action_failed')));
  }
  loadStatus();
}
window.act=act;

async function callAction(action,extra){
  const p=new URLSearchParams({name:NAME,action,...(extra||{})});
  return fetch(`${API}/action.raw?${p}`,{method:'POST'}).then(r=>r.json()).catch(()=>({ok:false}));
}

// ─── Memory limit ────────────────────────────────────────────────────────
// "Auto" lets the app grow with the account's headroom; a fixed value is a
// hard ceiling — the user can only lower it, never ask for more than the
// account allows.
const MEM_PRESETS=[0,128,256,512,1024,2048];
let memPinned=null;      // bytes set by the user, or null
let memMax=null;         // teto efetivo em vigor
let memUsed=null;        // current usage

function memLimitControl(){
  const cur=memPinned?Math.round(memPinned/1048576):0;
  // A value outside the shortcuts (set by hand) shows as "Custom".
  const isCustom=cur>0&&!MEM_PRESETS.includes(cur);
  const opts=MEM_PRESETS.map(mb=>{
    const label=mb===0?t('app.mem.auto'):fmtMB(mb*1048576);
    return`<option value="${mb}"${!isCustom&&mb===cur?' selected':''}>${esc(label)}</option>`;
  }).join('')+`<option value="custom"${isCustom?' selected':''}>${esc(t('app.mem.custom'))}</option>`;

  // Manual field: only shown when "Custom" is selected.
  const box=`<input type="number" id="mem-input" class="inline-input" min="16" step="16"`+
    ` value="${isCustom?cur:''}" placeholder="MB" oninput="markMemDirty()"`+
    `${isCustom?'':' hidden'}>`;
  // Current usage over the ceiling — the same indicator as the list cards.
  const pct=(memUsed!=null&&memMax)?Math.min(100,memUsed/memMax*100):null;
  const usage=pct===null?'':
    `<div class="mem-usage">`+
      `<span class="mem-hint">${esc(t('app.mem.usage',{used:fmtMB(memUsed),total:fmtMB(memMax)}))}</span>`+
      `<div class="metric-bar${pct>=90?' is-crit':pct>=70?' is-warn':''}">`+
      `<span style="width:${pct}%"></span></div>`+
    `</div>`;

  // Usage and bar above the select: they show consumption and ceiling at once,
  // and stay clear of the dropdown, which when open would cover what is below.
  return`<span class="mem-field" id="mem-control" data-current="${cur}">`+
    usage+
    `<span class="mem-row">`+
      `<select id="mem-select" class="inline-select" onchange="onMemSelect()">${opts}</select>`+
      box+
      `<button class="btn-xs btn-soft" onclick="changeMemLimit()" title="${esc(t('app.mem.apply'))}">`+
      `<i class="fa-solid fa-check"></i></button>`+
    `</span>`;
}

// Chosen value, in MB. `null` when "Custom" is empty or invalid.
function memChosenMb(){
  const sel=document.getElementById('mem-select');
  if(!sel)return null;
  if(sel.value!=='custom')return parseInt(sel.value,10)||0;
  const inp=document.getElementById('mem-input');
  const v=parseInt(inp&&inp.value,10);
  return Number.isFinite(v)&&v>0?v:null;
}

function onMemSelect(){
  const sel=document.getElementById('mem-select'),inp=document.getElementById('mem-input');
  if(inp){
    inp.hidden=sel.value!=='custom';
    if(!inp.hidden)inp.focus();
  }
  markMemDirty();
}
window.onMemSelect=onMemSelect;

function markMemDirty(){
  const box=document.getElementById('mem-control'),sel=document.getElementById('mem-select');
  if(!box||!sel)return;
  const cur=parseInt(box.getAttribute('data-current'),10)||0;
  const chosen=memChosenMb();
  // "Custom" with the field still empty counts as an edit in progress:
  // without this the refresh would redraw the row and discard the choice
  // before the user finished typing.
  const dirty=sel.value==='custom'
    ? (chosen===null||chosen!==cur)
    : (chosen!==null&&chosen!==cur);
  box.classList.toggle('is-dirty',dirty);
}
window.markMemDirty=markMemDirty;

async function changeMemLimit(){
  const mb=memChosenMb();
  if(mb===null){
    toast('error',t('errors.invalid_memory_max'));
    return;
  }
  // The binary refuses below 16 MB; warning here saves a trip to the server.
  if(mb!==0&&mb<16){
    toast('error',t('app.mem.too_small'));
    return;
  }
  const p=new URLSearchParams({name:NAME,action:'set-memory-max',megabytes:String(mb)});
  const r=await fetch(`${API}/action.raw?${p}`,{method:'POST'}).then(r=>r.json()).catch(()=>({ok:false}));
  if(!r.ok){
    toast('error',r.message||r.error||t('errors.generic'));
    return;
  }
  // The limit applies at once — there is no restart to ask for.
  toast('success',t('app.mem.applied'));

  // The edit is over: clearing the dirty state lets the redraw happen, which
  // would otherwise keep the old control and hide the value just saved.
  const box=document.getElementById('mem-control');
  if(box)box.classList.remove('is-dirty');
  if(document.activeElement&&box&&box.contains(document.activeElement)){
    document.activeElement.blur();
  }

  // `await` here is what makes the row show the new limit: without it the
  // redraw would happen before `memPinned`/`memMax` arrive.
  await loadStats();
  await loadStatus();
}
window.changeMemLimit=changeMemLimit;

// Entry file field, with the same design as the version picker: the confirm
// button only lights up when there is something to apply.
function entryControl(cur){
  return `<span class="nv-control" id="entry-control" data-current="${esc(cur)}">`+
    `<input type="text" id="entry-input" class="inline-input" value="${esc(cur)}" `+
    `spellcheck="false" autocapitalize="off" oninput="markEntryDirty()">`+
    `<button class="btn-xs btn-soft" onclick="changeEntry()" title="${esc(t('app.entry.apply'))}">`+
    `<i class="fa-solid fa-check"></i></button></span>`;
}

function markEntryDirty(){
  const el=document.getElementById('entry-input'),box=document.getElementById('entry-control');
  if(!el||!box)return;
  const current=box.getAttribute('data-current')||'';
  box.classList.toggle('is-dirty',el.value.trim()!==current);
}
window.markEntryDirty=markEntryDirty;

// The change applies from the next start: the running process keeps the old
// file, and saying so keeps the user from thinking it did not work.
async function changeEntry(){
  const el=document.getElementById('entry-input');
  if(!el)return;
  const entry=el.value.trim();
  const box=document.getElementById('entry-control');
  if(!entry||entry===(box&&box.getAttribute('data-current'))){return;}

  const p=new URLSearchParams({name:NAME,action:'set-entry',entry});
  const r=await fetch(`${API}/action.raw?${p}`,{method:'POST'})
    .then(x=>x.json()).catch(()=>null);

  if(!r||!r.ok){
    const known={entry_not_found:'app.entry.err_missing',
                     invalid_entry:'app.entry.err_invalid'}[r&&r.error];
    toast('error',known?t(known):((r&&r.message)||t('errors.network')));
    return;
  }
  toast('success',r.restart_required?t('app.entry.saved_restart'):t('app.entry.saved'));
  loadStatus();
}
window.changeEntry=changeEntry;

// Arguments after the entry file, one per line. Each line is one argument
// as-is (spaces included): the core runs it without a shell, so there is
// nothing to quote. Line breaks cannot be part of an argument, which is why
// one-per-line is lossless here. Shown in the run dialog, for every app type.
function argsSection(list){
  const cur=JSON.stringify(list);
  const rows=Math.min(Math.max(list.length,1)+1,8);
  return `<div class="form-field args-field" id="args-control" data-current="${esc(cur)}">`+
    `<label class="form-label" for="args-input">${esc(t('app.field.args'))}</label>`+
    `<textarea id="args-input" class="inline-input" rows="${rows}" spellcheck="false" `+
    `autocapitalize="off" placeholder="${esc(t('app.args.placeholder'))}" `+
    `oninput="markArgsDirty()">${esc(list.join('\n'))}</textarea>`+
    `<div class="args-foot"><span class="args-hint">${esc(t('app.args.hint'))}</span>`+
    `<button type="button" class="btn-xs btn-primary" onclick="changeArgs()" disabled>`+
    `<i class="fa-solid fa-check"></i> ${esc(t('common.save'))}</button></div></div>`;
}

// Blank lines are dropped; everything else is kept byte for byte, so a
// trailing space the user typed is still part of the argument.
function argsFromInput(){
  const el=document.getElementById('args-input');
  if(!el)return null;
  return el.value.split('\n').map(l=>l.replace(/\r$/,'')).filter(l=>l.trim()!=='');
}

function markArgsDirty(){
  const box=document.getElementById('args-control'),list=argsFromInput();
  if(!box||!list)return;
  const dirty=JSON.stringify(list)!==box.getAttribute('data-current');
  box.classList.toggle('is-dirty',dirty);
  const btn=box.querySelector('button');
  if(btn)btn.disabled=!dirty;
}
window.markArgsDirty=markArgsDirty;

// Applies on the next start, like the entry file: the running process keeps
// the arguments it was launched with.
async function changeArgs(){
  const list=argsFromInput(),box=document.getElementById('args-control');
  if(!list||!box||JSON.stringify(list)===box.getAttribute('data-current'))return;

  const p=new URLSearchParams({name:NAME,action:'set-args',args:JSON.stringify(list)});
  const r=await fetch(`${API}/action.raw?${p}`,{method:'POST'})
    .then(x=>x.json()).catch(()=>null);

  if(!r||!r.ok){
    toast('error',r&&r.error==='invalid_args'?t('app.args.err_invalid'):((r&&r.message)||t('errors.network')));
    return;
  }
  box.setAttribute('data-current',JSON.stringify(list));
  markArgsDirty();
  toast('success',r.restart_required?t('app.entry.saved_restart'):t('app.args.saved'));
  loadStatus();
}
window.changeArgs=changeArgs;

// Enables the confirm button once the picked version differs from the one in
// use, so the row reads as settled until there is something to apply.
function markNvDirty(){
  const sel=document.getElementById('nv-select'),box=document.getElementById('nv-control');
  if(!sel||!box)return;
  const current=box.getAttribute('data-current')||'';
  box.classList.toggle('is-dirty',sel.value!==current);
  // A native module built for one version does not load in another: warn what
  // the switch will do, or that it will not manage to.
  const rb=document.getElementById('rb-warn');
  if(rb){
    const natives=(infoDeps&&infoDeps.natives)||[];
    const muda=sel.value!==current&&natives.length>0;
    rb.style.display=muda?'':'none';
    if(muda){
      const blocked=infoDeps.policy&&infoDeps.policy.ignore_scripts;
      document.getElementById('rb-warn-text').textContent=t(blocked?'app.rebuild.blocked':'app.rebuild.will',{pkgs:natives.join(', ')});
    }
  }
  // Warns on choosing, before applying: the core would refuse the start later.
  const nv=nodeVersions.find(v=>v.path===sel.value);
  const entry=(document.getElementById('entry-control')||{getAttribute:()=>''}).getAttribute('data-current');
  const w=document.getElementById('ts-warn');
  if(w){
    const ruim=tsUnsupported(entry,nv&&nv.version);
    w.style.display=ruim?'':'none';
    if(ruim)document.getElementById('ts-warn-text').textContent=tsText(entry,nv.version);
  }
}

function tsText(entry,version){
  return t('app.ts.unsupported',{v:String(version||'').replace(/^v/,''),entry:String(entry||'')});
}
window.markNvDirty=markNvDirty;

async function changeNodeVersion(){
  const sel=document.getElementById('nv-select');
  if(!sel)return;
  const nv=sel.value;
  const status=await fetch(`${API}/apps.raw`).then(r=>r.json()).catch(()=>null);
  const app=status&&status.ok?(status.apps||[]).find(a=>a.name===NAME):null;
  const wasRunning=app&&app.status==='RUNNING';

  if(wasRunning){
    const ok=await slyConfirm({
      title:t('app.nv.confirm_title'),
      text:t('app.nv.confirm_text',{name:NAME}),
      okText:t('app.nv.confirm_ok'),
      cancelText:t('common.cancel')
    });
    if(!ok)return;
    const stopR=await callAction('stop');
    if(!stopR.ok){
      toast('error',stopR.message||stopR.error||t('errors.stop_failed'));
      loadStatus();return;
    }
  }

  const r=await callAction('set-node-version',{node_version:nv});
  if(!r.ok){
    toast('error',r.message||r.error||t('errors.change_node_failed'));
    if(wasRunning) await callAction('start');
    loadStatus();return;
  }

  // Rebuilds the native modules for the new version before starting again:
  // with the previous version's addon, the application does not start.
  const natives=(infoDeps&&infoDeps.natives)||[];
  if(natives.length){
    if(infoDeps.policy&&infoDeps.policy.ignore_scripts){
      toast('warning',t('app.rebuild.blocked',{pkgs:natives.join(', ')}));
    } else if(!(await runRebuild())){
      toast('error',t('app.rebuild.failed'));
      loadDeps().then(loadStatus);return;
    }
  }

  if(wasRunning){
    const startR=await callAction('start');
    if(!startR.ok){
      toast('error',startR.message||startR.error||t('errors.version_partial'));
      loadStatus();return;
    }
  }
  toast('success',t('app.nv.changed'));
  loadStatus();
}
window.changeNodeVersion=changeNodeVersion;

async function doRemove(){
  if(await removeApp(API,NAME)){
    setTimeout(()=>{window.location.href='/CMD_PLUGINS/selynt_panel/apps';},1200);
  }
}
window.doRemove=doRemove;

async function loadLog(tg){
  const box=document.getElementById('log-'+tg);
  const r=await fetch(`${API}/logs.raw?name=${encodeURIComponent(NAME)}&type=${tg}&lines=100`).then(r=>r.json()).catch(()=>null);
  if(!r)return;
  if(!r.ok){box.textContent=t('app.log.error',{msg:r.message||r.error||''});return;}
  // A stopped app keeps its last run's output: that is where the reason it
  // stopped is, so it is shown, labelled as past.
  const text=(r.lines||[]).join('\n');
  const running=r.running??appRunning;
  if(running)box.textContent=text||t('app.log.empty');
  else box.textContent=text?t('app.log.last_run')+'\n\n'+text:t('app.log.stopped');
  box.scrollTop=box.scrollHeight;
}
window.loadLog=loadLog;

// The console: one line to the app's standard input. What it accepts is up to
// the app; its answer shows up in the log.
const CONSOLE_ERRORS={app_not_running:'app.console.err_stopped',console_unavailable:'app.console.err_unavailable',console_busy:'app.console.err_busy',invalid_line:'app.console.err_line'};
async function sendConsole(ev){
  ev.preventDefault();
  const input=document.getElementById('console-input');
  const line=input.value;
  const p=new URLSearchParams({name:NAME,line});
  const r=await fetch(`${API}/console.raw?${p}`,{method:'POST'}).then(x=>x.json()).catch(()=>null);
  if(!r){toast('error',t('errors.network'));return;}
  if(!r.ok){const k=CONSOLE_ERRORS[r.error];toast('error',k?t(k):(r.message||r.error||t('errors.generic')));return;}
  input.value='';
  tab('out');
  setTimeout(()=>loadLog('out'),700);
}
window.sendConsole=sendConsole;

// Limits come before the first draw; afterwards they follow the same cycle.
Promise.all([loadStats(),loadDeps()]).then(loadStatus);
setInterval(()=>loadStats().then(loadStatus),8000);
loadLog('out');
setInterval(()=>loadLog(activeTab),5000);

// An application's jobs (npm and binary commands). The command runs on the
// server, detached from the request: closing the page does not interrupt it,
// and reopening finds its state again.
const JOB_POLL_MS = 2000;

let activeJob = null;
let jobDialog = null;   // open job dialog, to swap the footer action
// This session's jobs: the running one and those that finished. Closing the
// dialog must not mean losing the result. The server keeps the last job of the
// app; this list lives until the page reloads.
const jobs = [];

// A finished job stays on the list: it is a record of something that really
// ran, and making it vanish by itself would erase the only evidence of what
// happened. It goes when the user clears it.

// One job step. `estado` is what the UI needs to know: running, success,
// failure or cancelled — exactly what is missing elsewhere and leaves users
// not knowing whether it ran.
function jobHtml(j) {
  // Without real progress the bar is indeterminate: npm does not say how much
  // is left, and a bar advancing on its own would lie about the progress.
  const indeterminate = j.progress === null;
  const pct = indeterminate ? 100 : Math.min(100, Math.round(j.progress));
  const icon = { running: 'fa-spinner fa-spin', ok: 'fa-circle-check',
                  erro: 'fa-circle-xmark', parado: 'fa-ban',
                  timeout: 'fa-hourglass-end', interrupted: 'fa-circle-exclamation' }[j.state];
  const tone = { running: '', ok: 'job-ok', erro: 'job-error', parado: 'job-stopped',
                timeout: 'job-error', interrupted: 'job-error' }[j.state];
  const label = { running: t('app.job.running'), ok: t('app.job.done'),
                   erro: t('app.job.failed'), parado: t('app.job.stopped'),
                   timeout: t('app.job.timeout'), interrupted: t('app.job.interrupted') }[j.state];

  return '<div class="job-head">' +
      '<span class="job-cmd"><i class="fa-solid ' + icon + '"></i> ' + esc(j.cmd) + '</span>' +
      '<span class="job-state ' + tone + '">' + esc(label) + '</span>' +
    '</div>' +
    '<div class="job-bar"><div class="job-bar-fill ' + tone +
      (indeterminate ? ' job-bar-indet' : '') + '" style="width:' + pct + '%"></div></div>' +
    '<div class="job-meta">' +
      '<span>' + esc(t('app.job.elapsed', { s: String(Math.max(0, j.seconds)) })) + '</span>' +
    '</div>' +
    nativeBuildNotice(j) + stopNotice(j) +
    '<pre class="job-log" id="job-log">' + esc(j.log.join('\n')) + '</pre>';
}

// Why the job ended other than by the command itself: the server stopped it
// because it opened an external port, or the process died without recording
// its outcome.
function stopNotice(j) {
  const key = j.stop_reason === 'network_port_forbidden' ? 'app.job.port_forbidden'
    : (j.state === 'interrupted' ? 'app.job.interrupted_hint' : null);
  if (!key) return '';
  return '<div class="deps-box deps-warn"><span class="deps-info">' +
    '<i class="fa-solid fa-triangle-exclamation"></i><span>' + esc(t(key)) +
    '</span></span></div>';
}

// A package that compiles native code installs "successfully" without the
// install script and only breaks at start, with a Node error that does not
// say why. The server points out which ones were left unbuilt and why — and
// the way out depends on the reason: the admin blocked the scripts, or npm
// requires the project to approve them in package.json.
function nativeBuildNotice(j) {
  if (j.state !== 'ok' || !j.skipped.length) return '';
  const key = j.reason === 'not_approved'
    ? 'app.job.native_not_approved' : 'app.job.native_skipped';
  return '<div class="deps-box deps-warn"><span class="deps-info">' +
    '<i class="fa-solid fa-triangle-exclamation"></i><span>' +
    esc(t(key, {
      pkgs: j.skipped.join(', '),
      exemplo: '"allowScripts": {' + j.skipped.map((n) => '"' + n + '": true').join(', ') + '}',
    })) +
    '</span></span></div>';
}

// The job action lives in the dialog footer, left of "Close". Stopping does
// not close the dialog (`closes: false`): whoever stops it wants to read the
// log to see where it stopped. Back switches dialogs, so it closes this one.
function jobAction(j) {
  // Stopping is the terminal's Ctrl+C: the server sends SIGINT to the process
  // group, giving npm the chance to exit without leaving node_modules half
  // done. It does not close the dialog — whoever stops wants to read where.
  return j.state === 'running'
    ? { text: t('app.job.stop'), className: 'btn-xs btn-danger',
        closes: false, onClick: stopJob }
    : { text: t('app.job.back'), className: 'btn-xs btn-soft',
        onClick: backToRunDialog };
}

async function stopJob() {
  const p = new URLSearchParams({ name: NAME, action: 'stop' });
  const r = await fetch(`${API}/job.raw?${p}`, { method: 'POST' })
    .then((x) => x.json()).catch(() => null);
  if (!r || !r.ok) {
    toast('error', (r && r.message) || t('errors.network'));
    return;
  }
  followJob();
}
window.stopJob = stopJob;

function paintJob() {
  // With no dialog open the job keeps going; there is just nothing to draw.
  if (!jobDialog || !activeJob) return;
  jobDialog.setHtml(jobHtml(activeJob));
  // When it ends, "Stop" becomes "Back" in the same place.
  jobDialog.setExtra(jobAction(activeJob));

  const log = document.getElementById('job-log');
  if (log) log.scrollTop = log.scrollHeight;   // follow the output
}

// Runs `npm rebuild` as a job, shows its progress and waits for the end. The
// server answers as soon as the job starts, not when it ends — a large
// install outlasts the CGI timeout.
async function runRebuild(){
  const p=new URLSearchParams({name:NAME,command:'rebuild'});
  const r=await fetch(`${API}/job.raw?${p}`,{method:'POST'}).then(x=>x.json()).catch(()=>null);
  if(!r||!r.ok){
    const known={rebuild_needs_scripts:'app.rebuild.blocked',command_disabled:'app.job.err_disabled'}[r&&r.error];
    toast('error',known?t(known,{pkgs:((infoDeps&&infoDeps.natives)||[]).join(', ')}):((r&&r.message)||t('errors.network')));
    return false;
  }
  openJob();
  followJob();
  for(;;){
    await new Promise(ok=>setTimeout(ok,JOB_POLL_MS));
    const s=await fetch(`${API}/job.raw?name=${encodeURIComponent(NAME)}`).then(x=>x.json()).catch(()=>null);
    const st=s&&s.ok&&s.job&&s.job.status;
    if(st&&st!=='running')return st==='ok';
  }
}

async function runJob(command, script, args) {
  const p = new URLSearchParams({ name: NAME, command });
  if (script) p.set('script', script);
  if (args) p.set('args', args);

  const r = await fetch(`${API}/job.raw?${p}`, { method: 'POST' })
    .then((x) => x.json()).catch(() => null);

  if (!r || !r.ok) {
    const known = {
      app_running: 'app.job.err_running',
      job_running: 'app.job.err_busy',
      not_node: 'app.scripts.not_node',
      invalid_script: 'app.job.err_script',
      invalid_arguments: 'app.job.err_args',
      not_binary: 'app.bin.not_binary',
      unknown_command: 'app.bin.unknown',
      invalid_manifest: 'app.bin.invalid_manifest',
      missing_arguments: 'app.bin.missing_args',
      sandbox_unavailable: 'app.job.err_sandbox',
      command_disabled: 'app.job.err_disabled',
    }[r && r.error];
    toast('error', known ? t(known) : ((r && r.message) || t('errors.network')));
    return;
  }

  openJob();
  followJob();
}

// Polls the state until the command ends. While it runs, the log grows on
// screen; when it ends, the outcome stays visible without depending on the
// page being open at the right moment.
let pollTimer = null;
async function followJob() {
  clearTimeout(pollTimer);
  const r = await fetch(`${API}/job.raw?name=${encodeURIComponent(NAME)}`)
    .then((x) => x.json()).catch(() => null);

  const j = r && r.ok && r.job;
  if (!j) return;

  const state = j.status;

  activeJob = {
    id: j.started_at || 0,
    cmd: j.command || '',
    state,
    log: j.lines || [],
    seconds: (j.finished_at || Math.floor(Date.now() / 1000)) - (j.started_at || 0),
    // No real progress: npm does not say how much is left, and a bar advancing
    // on its own would lie about what is happening.
    progress: state === 'running' ? null : 100,
    fim: j.finished_at || null,
    skipped: Array.isArray(j.skipped_builds) ? j.skipped_builds : [],
    reason: j.skipped_reason || null,
    stop_reason: j.reason || null,
  };

  const i = jobs.findIndex((x) => x.id === activeJob.id);
  if (i >= 0) jobs[i] = activeJob; else jobs.unshift(activeJob);

  paintJob();
  paintPanel();

  if (state === 'running') pollTimer = setTimeout(followJob, JOB_POLL_MS);
  // Finished: the dependencies may have changed.
  else loadDeps().then(loadStatus);
}

// Opens the job dialog without triggering anything — used on start and reopen.
function openJob() {
  jobDialog = slyAlert({
    title: t('app.job.title'), html: '', okText: t('common.close'),
    extra: activeJob ? jobAction(activeJob) : undefined,
  });
}

function backToRunDialog() { openScripts(); }
window.backToRunDialog = backToRunDialog;

// Opens a job from the history. If it still runs, follows it live again; if
// it finished, shows the result as it ended.
function viewJob(id) {
  const j = jobs.find((x) => x.id === Number(id));
  if (!j) return;
  activeJob = j;
  openJob();
  paintJob();
  // Still running: follow it from where it is.
  if (j.state === 'running') followJob();
}
window.viewJob = viewJob;

// Run dialog: start arguments, then the runtime's group (npm or binary).
async function openScripts() {
  // The job keeps running with the dialog closed — stopping the clock here
  // would freeze the run when switching screens, the opposite of what the
  // feature promises. Only the dialog is released.
  activeJob = null;
  jobDialog = null;
  paintPanel();

  if (!currentApp) await loadStatus();
  const r = await fetch(`${API}/scripts.raw?name=${encodeURIComponent(NAME)}`)
    .then(x => x.json()).catch(() => null);

  const reason = { no_package: 'app.scripts.no_package',
                   invalid_package: 'app.scripts.invalid_package' }[r && r.reason];

  let body = argsSection((currentApp && currentApp.args) || []);

  // Each runtime adds its own group below the arguments: npm for Node, the
  // binary's own commands otherwise. Never mixed in one list.
  if (!currentApp || currentApp.type !== 'node') {
    body += binarySection(r);
    slyAlert({ title: t('app.run.title'), html: body, okText: t('common.close') });
    return;
  }

  body += '<h4 class="run-section">' + esc(t('app.scripts.title')) + '</h4>';

  // Only what the server allows. A binary older than the preset does not
  // return the policy: what it always allowed applies.
  const allowed = (r && r.policy && Array.isArray(r.policy.commands))
    ? r.policy.commands : ['install', 'update', 'ci', 'run'];

  // Dependencies: the state decides the action. Offering install and update
  // with everything in order contradicts the notice itself — nothing to install.
  const dep = (r && r.ok && r.deps) || 'unknown';
  const CENARIO = {
    ok:         { tone: 'deps-ok',       icon: 'fa-circle-check',        actions: [] },
    none:       { tone: 'deps-neutral',   icon: 'fa-circle-info',         actions: [] },
    missing:    { tone: 'deps-missing', icon: 'fa-triangle-exclamation', actions: ['install'] },
    incomplete: { tone: 'deps-missing', icon: 'fa-triangle-exclamation', actions: ['install'] },
    outdated:   { tone: 'deps-warn',  icon: 'fa-arrow-rotate-right',  actions: ['install', 'update'] },
    unknown:    { tone: 'deps-neutral',   icon: 'fa-circle-info',         actions: [] },
  }[dep] || { tone: 'deps-neutral', icon: 'fa-circle-info', actions: [] };

  if (dep !== 'unknown') {
    const actionLabels = { install: t('app.deps.install'), update: t('app.deps.update') };
    const actions = CENARIO.actions.filter((a) => allowed.includes(a));
    // There was something to do, but the server does not allow it: say why,
    // instead of leaving the notice with no way out.
    const blocked = CENARIO.actions.length && !actions.length
      ? '<span class="deps-actions text-half">' + esc(t('app.deps.disabled')) + '</span>' : '';
    body += '<div class="deps-box ' + CENARIO.tone + '">' +
        '<span class="deps-info"><i class="fa-solid ' + CENARIO.icon + '"></i>' +
          '<span>' + esc(t('app.deps.' + dep)) + '</span></span>' + blocked +
        (actions.length
          ? '<span class="deps-actions">' + actions.map((a, i) =>
              '<button type="button" class="btn-xs ' + (i === 0 ? 'btn-primary' : 'btn-soft') +
              '" onclick="runNpm(\'' + a + '\')">' + esc(actionLabels[a]) + '</button>').join('') +
            '</span>'
          : '') +
      '</div>';
  }

  if (!allowed.includes('run')) {
    body += '<p class="cfg-desc">' + esc(t('app.scripts.run_disabled')) + '</p>';
    slyAlert({ title: t('app.run.title'), html: body, okText: t('common.close') });
    return;
  }

  body += '<div class="form-field"><label class="form-label" for="scripts-args">' +
    esc(t('app.scripts.args')) + '</label>' +
    '<input type="text" id="scripts-args" class="inline-input" placeholder="' +
    esc(t('app.scripts.args_ph')) + '"></div>';

  if (reason || !r || !r.ok || !r.scripts || !r.scripts.length) {
    body += '<p class="cfg-desc">' + esc(t(reason || 'app.scripts.empty')) + '</p>';
  } else {
    body += '<div class="scripts-list">' + r.scripts.map(n =>
      '<div class="cfg-row"><span class="cfg-lbl">' + esc(n) + '</span>' +
      '<span class="cfg-val"><button type="button" class="btn-xs btn-soft" ' +
      'onclick="runScript(\'' + esc(n) + '\')">' +
      '<i class="fa-solid fa-play"></i> ' + esc(t('app.scripts.run')) +
      '</button></span></div>').join('') + '</div>';
  }

  slyAlert({ title: t('app.run.title'), html: body, okText: t('common.close') });
}
window.openScripts = openScripts;

function scriptArgs() {
  const el = document.getElementById('scripts-args');
  return el ? el.value.trim() : '';
}
window.runNpm = (qual) => runJob(qual, '', '');

// Binary group: commands declared in selynt.json, plus free arguments, one per
// line. Both run the app's own entry file as a job, never another program.
function binarySection(r) {
  let h = '<h4 class="run-section">' + esc(t('app.bin.title')) + '</h4>';
  if (!r || !r.ok) return h + '<p class="cfg-desc">' + esc((r && r.message) || t('errors.network')) + '</p>';
  if (!(r.binary_policy && r.binary_policy.enabled)) {
    return h + '<p class="cfg-desc">' + esc(t('app.bin.disabled')) + '</p>';
  }
  if (r.reason === 'invalid_manifest') {
    h += '<div class="deps-box deps-warn"><span class="deps-info">' +
      '<i class="fa-solid fa-triangle-exclamation"></i><span>' +
      esc(t('app.bin.invalid_manifest')) + ' ' + esc(r.detail || '') + '</span></span></div>';
  } else if (!r.commands || !r.commands.length) {
    h += '<p class="cfg-desc">' + esc(t('app.bin.none')) + '</p>' +
      '<pre class="bin-example">{ "commands": { "migrate": ["migrate", "--yes"] } }</pre>';
  } else {
    h += '<div class="scripts-list">' + r.commands.map(n =>
      '<div class="cfg-row"><span class="cfg-lbl">' + esc(n) + '</span>' +
      '<span class="cfg-val"><button type="button" class="btn-xs btn-soft" ' +
      'onclick="runBin(\'' + esc(n) + '\')">' +
      '<i class="fa-solid fa-play"></i> ' + esc(t('app.scripts.run')) +
      '</button></span></div>').join('') + '</div>';
  }
  return h + '<div class="form-field bin-free">' +
    '<label class="form-label" for="bin-args">' + esc(t('app.bin.free')) + '</label>' +
    '<textarea id="bin-args" class="inline-input" rows="2" spellcheck="false" ' +
    'autocapitalize="off" placeholder="' + esc(t('app.bin.free_ph')) + '"></textarea>' +
    '<div class="args-foot"><span class="args-hint">' + esc(t('app.bin.free_hint')) + '</span>' +
    '<button type="button" class="btn-xs btn-primary" onclick="runBin(\'\')">' +
    '<i class="fa-solid fa-play"></i> ' + esc(t('app.scripts.run')) + '</button></div></div>';
}

function binArgs() {
  const el = document.getElementById('bin-args');
  if (!el) return [];
  return el.value.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim() !== '');
}
window.runBin = (scriptName) => {
  const extra = scriptName ? [] : binArgs();
  runJob('bin', scriptName, extra.length ? JSON.stringify(extra) : '');
};

window.runScript = (scriptName) => runJob('run', scriptName, scriptArgs());

// ─── Jobs side panel ─────────────────────────────────────────────────────
//
// Sits in the corner, over the page, without dimming the background:
// following a run must not stop you from using the panel. Collapsed, it is
// just an indicator; open, it lists what runs and what finished recently.
//
// Lives outside `.selynt-panel`, like the modal, so it has its own CSS.
let panelOpen = false;

function panelEl() {
  let el = document.getElementById('selynt-jobs');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'selynt-jobs';
  el.className = 'selynt-jobs';
  const p = document.querySelector('.selynt-panel');
  if (p && p.classList.contains('theme-light')) el.classList.add('theme-light');
  document.body.appendChild(el);
  return el;
}

// Clears a finished job. What still runs does not leave the list: it goes when
// it ends and the user decides.
function clearJob(id) {
  const i = jobs.findIndex((x) => x.id === Number(id) && x.state !== 'running');
  if (i >= 0) jobs.splice(i, 1);
  paintPanel();
}
window.clearJob = clearJob;

function clearFinished() {
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (jobs[i].state !== 'running') jobs.splice(i, 1);
  }
  paintPanel();
}
window.clearFinished = clearFinished;

function paintPanel() {
  const el = panelEl();

  // The panel is a fixed part of the screen, not an alert popping out of
  // nowhere: it stays in place even with nothing to show, so the user knows
  // where to look.
  el.classList.add('has-jobs');

  const running = jobs.filter((j) => j.state === 'running').length;

  if (!panelOpen) {
    // Collapsed: the indicator says what is happening now. With nothing to
    // report the text adds nothing and becomes just the icon. With a run or
    // history, the text is the information — it stays.
    const label = running ? t('app.job.running_n', { n: String(running) })
                 : jobs.length ? t('app.job.recent')
                 : '';
    el.innerHTML = '<button type="button" class="jobs-tag' + (label ? '' : ' jobs-empty') +
      '" onclick="togglePanel()" title="' + esc(t('app.job.panel_title')) + '">' +
      '<i class="fa-solid ' + (running ? 'fa-spinner fa-spin' : 'fa-list-check') + '"></i>' +
      (label ? '<span>' + esc(label) + '</span>' : '') + '</button>';
    return;
  }

  el.innerHTML = '<div class="jobs-caixa">' +
      '<div class="jobs-topo">' +
        '<span>' + esc(t('app.job.panel_title')) + '</span>' +
        '<span class="jobs-head-actions">' +
          (jobs.some((j) => j.state !== 'running')
            ? '<button type="button" class="jobs-clear-all" onclick="clearFinished()">' +
              esc(t('app.job.clear_all')) + '</button>'
            : '') +
          '<button type="button" class="jobs-fechar" onclick="togglePanel()" aria-label="' +
            esc(t('common.close')) + '"><i class="fa-solid fa-chevron-down"></i></button>' +
        '</span>' +
      '</div>' +
      (jobs.length
        ? ''
        : '<p class="jobs-nada">' + esc(t('app.job.none')) + '</p>') +
      '<div class="jobs-list">' + jobs.map((j) => {
        const tone = { ok: 'job-ok', erro: 'job-error', parado: 'job-stopped', running: '' }[j.state];
        const ic = { ok: 'fa-circle-check', erro: 'fa-circle-xmark',
                     parado: 'fa-ban', running: 'fa-spinner fa-spin' }[j.state];
        const rot = { ok: t('app.job.done'), erro: t('app.job.failed'),
                      parado: t('app.job.stopped'), running: t('app.job.running') }[j.state];
        return '<div class="jobs-item" onclick="viewJob(' + j.id + ')">' +
            '<span class="jobs-item-head">' +
              '<span class="jobs-cmd"><i class="fa-solid ' + ic + ' ' + tone + '"></i> ' +
                esc(j.cmd) + '</span>' +
              '<span class="job-state ' + tone + '">' + esc(rot) + '</span>' +
              (j.state === 'running'
                ? ''
                : '<button type="button" class="jobs-clear" title="' +
                  esc(t('app.job.clear')) + '" onclick="event.stopPropagation();clearJob(' +
                  j.id + ')"><i class="fa-solid fa-xmark"></i></button>') +
            '</span>' +
            (j.state === 'running'
              ? '<span class="jobs-bar"><span class="jobs-bar-fill" style="width:' +
                Math.min(100, Math.round(j.progress)) + '%"></span></span>'
              : '') +
          '</div>';
      }).join('') + '</div>' +
    '</div>';
}

function togglePanel() { panelOpen = !panelOpen; paintPanel(); }
window.togglePanel = togglePanel;

// Draws the panel right on load: it is part of the screen, not a consequence
// of a run.
paintPanel();
