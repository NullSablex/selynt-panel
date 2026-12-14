// Configuração do servidor: runtimes disponíveis e o padrão de isolamento.
//
// A página entrega os dados em `window.__SELYNT_CONFIG`; o resto vive aqui.

import { t } from './i18n.min.js';
import { toast } from './notify.min.js';
import { esc } from './ui.min.js';

// O endpoint completo, como na página de configurações da conta: com só a
// base, `${API}?action=` caía em `/api`, que o DirectAdmin responde com uma
// página HTML — e versão, isolamento, runtimes e preset falhavam calados.
const { endpoint: API } = window.__SELYNT_CONFIG ?? {};
let allowed=[];
let detected=[];
// Ambiente em exibição. Cada um tem sua própria natureza: Node oferece
// versões que o admin escolhe; um binário roda o executável que o cliente
// enviou, e portanto não tem nada a configurar aqui.
let runtime='node';

function switchRuntime(){
  runtime=document.getElementById('runtime-select').value;
  detected=[];
  renderRuntime();
}
window.switchRuntime=switchRuntime;

// Desenha o corpo do card conforme o ambiente selecionado.
function renderRuntime(){
  const body=document.getElementById('runtime-body');
  const actions=document.getElementById('runtime-actions');
  if(runtime!=='node'){
    body.innerHTML='<p class="cfg-desc">'+esc(t('admin.cfg.runtime_none'))+'</p>';
    actions.style.display='none';
    return;
  }
  actions.style.display='';
  body.innerHTML='<div id="node-list"><em class="text-faded">'+
    esc(t('admin.cfg.node_detect_hint'))+'</em></div>';
  if(detected.length)render();
}

async function detect(){
  const list=document.getElementById('node-list');
  if(list)list.innerHTML='<em class="text-faded">'+esc(t('admin.cfg.detecting'))+'</em>';
  const [r,a]=await Promise.all([
    fetch(API+'?action=detect_nodes').then(r=>r.json()).catch(()=>null),
    fetch(API+'?action=allowed_versions').then(r=>r.json()).catch(()=>null)
  ]);
  if(a&&a.ok) allowed=a.versions||[];
  if(!r||!r.ok){return;}
  detected=r.versions||[];
  if(!detected.length){
    const l=document.getElementById('node-list');
    if(l)l.innerHTML='<em class="text-faded">'+esc(t('admin.cfg.node_none'))+'</em>';
    return;
  }
  document.getElementById('runtime-section').style.display='';
  render();
  document.getElementById('btn-save').classList.remove('d-none');document.getElementById('btn-save').classList.remove('btn-save-hidden');
}

function render(){
  const list=document.getElementById('node-list');
  if(!list)return;
  list.innerHTML='<ul class="cfg-node-list">'+detected.map(v=>{
    const chk=allowed.includes(v.version)?'checked':'';
    return `<li><label><input type="checkbox" value="${esc(v.path)}" ${chk}>`+
      `<span class="cfg-node-ver">${esc(v.version)}</span></label>`+
      `<code class="cfg-node-path">${esc(v.path)}</code></li>`;
  }).join('')+'</ul>';
}

async function save(){
  const checked=[...document.querySelectorAll('#node-list input:checked')];
  if(!checked.length){msg(t('errors.no_selection'),'err');return;}
  const selected=checked.map(i=>detected.findIndex(d=>d.path===i.value)).filter(x=>x>=0);
  const res=await fetch(API+'?action=save_node_versions&s='+selected.join('-'),{method:'POST'});
  const txt=await res.text();
  let r=null;
  try{r=JSON.parse(txt);}catch(e){console.error('Response:',txt);}
  if(r&&r.ok){
    allowed=checked.map(i=>{
      const v=detected.find(d=>d.path===i.value);
      return v?v.version:'';
    }).filter(x=>x);
    msg(t('admin.cfg.save_ok'),'ok');
  } else {
    msg(r?.message||t('admin.cfg.save_err_http',{status:res.status,text:txt.substring(0,200)}),'err');
  }
}

function msg(tx,c){const el=document.getElementById('node-msg');el.className='cfg-msg '+c;el.textContent=tx;setTimeout(()=>el.textContent='',3000);}

async function copyCmd(id){
  const el=document.getElementById(id);
  if(!el)return;
  try{
    await navigator.clipboard.writeText(el.textContent.trim());
  } catch(e){
    const r=document.createRange();r.selectNode(el);
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);
    try{document.execCommand('copy');}catch(_){}
    sel.removeAllRanges();
  }
}
window.copyCmd=copyCmd;

window.detect=detect;
window.renderRuntime=renderRuntime;
window.save=save;
// Desenha o card no ambiente padrão e já busca o que houver instalado.
renderRuntime();
detect();
fetch(API+'?action=version').then(r=>r.json()).then(r=>{
  const el=document.getElementById('bin-ver');
  if(el){el.textContent=r.ok?r.version:t('admin.cfg.version_err');el.classList.remove('text-half');}
}).catch(()=>{});

// Server-wide isolation default. Only applies to accounts that never chose for
// themselves — an explicit per-account setting always wins.
const isoState=document.getElementById('iso-default-state');
const isoBtn=document.getElementById('iso-default-toggle');
let isoDefault=false;

function renderIsoDefault(){
  isoState.textContent=t(isoDefault?'settings.isolation.on':'settings.isolation.off');
  isoState.className='cfg-val '+(isoDefault?'ok':'text-half');
  document.getElementById('iso-default-label').textContent=
    t(isoDefault?'settings.isolation.disable':'settings.isolation.enable');
  isoBtn.disabled=false;
}

fetch(API+'?action=get_default_isolated').then(r=>r.json()).then(r=>{
  if(!r||!r.ok){isoState.textContent=t('errors.generic');return;}
  isoDefault=!!r.isolated; renderIsoDefault();
}).catch(()=>{isoState.textContent=t('errors.generic');});

isoBtn.addEventListener('click',async()=>{
  isoBtn.disabled=true;
  const next=isoDefault?'0':'1';
  const r=await fetch(API+'?action=save_default_isolated&isolated='+next,{method:'POST'})
    .then(x=>x.json()).catch(()=>null);
  if(!r||!r.ok){toast('error',(r&&r.message)||t('errors.generic'));isoBtn.disabled=false;return;}
  isoDefault=!!r.isolated; renderIsoDefault();
  toast('success',t('settings.isolation.saved'));
});

// Preset npm do servidor: quais comandos o painel oferece às contas e se a
// instalação roda sem os scripts dos pacotes. Vale para o servidor inteiro.
const NPM_COMMANDS=['install','update','ci','run'];
const npmList=document.getElementById('npm-commands');
const npmIgnore=document.getElementById('npm-ignore-scripts');
const npmSave=document.getElementById('npm-save');

function npmMsg(tx,c){
  const el=document.getElementById('npm-msg');
  el.className='cfg-msg '+c;el.textContent=tx;
  setTimeout(()=>{el.textContent='';el.className='';},3000);
}

function renderNpmPolicy(p){
  npmList.innerHTML=NPM_COMMANDS.map(c=>
    `<li><label><input type="checkbox" value="${esc(c)}" ${p.commands.includes(c)?'checked':''}>`+
    `<span class="cfg-node-ver">npm ${esc(c)}</span></label>`+
    `<span class="cfg-node-path">${esc(t('admin.cfg.npm_cmd_'+c))}</span></li>`
  ).join('');
  npmIgnore.checked=!!p.ignore_scripts;
  npmIgnore.disabled=false;
  npmSave.disabled=false;
}

fetch(API+'?action=get_npm_policy').then(r=>r.json()).then(r=>{
  if(!r||!r.ok){npmMsg((r&&r.message)||t('errors.generic'),'err');return;}
  renderNpmPolicy(r);
}).catch(()=>npmMsg(t('errors.generic'),'err'));

npmSave.addEventListener('click',async()=>{
  npmSave.disabled=true;
  const commands=[...npmList.querySelectorAll('input:checked')].map(i=>i.value);
  const p=new URLSearchParams({action:'save_npm_policy',commands:commands.join(','),
    ignore_scripts:npmIgnore.checked?'1':'0'});
  const r=await fetch(API+'?'+p,{method:'POST'}).then(x=>x.json()).catch(()=>null);
  npmSave.disabled=false;
  if(!r||!r.ok){npmMsg((r&&r.message)||t('errors.generic'),'err');return;}
  renderNpmPolicy(r);
  npmMsg(t('admin.cfg.npm_saved'),'ok');
});

// Binary apps' own commands: a separate switch from npm.
const binEnabled=document.getElementById('bin-enabled');
const binSave=document.getElementById('bin-save');

function binMsg(tx,c){
  const el=document.getElementById('bin-msg');
  el.className='cfg-msg '+c;el.textContent=tx;
  setTimeout(()=>{el.textContent='';el.className='';},3000);
}

function renderBinPolicy(p){
  binEnabled.checked=!!p.enabled;
  binEnabled.disabled=false;
  binSave.disabled=false;
}

fetch(API+'?action=get_binary_policy').then(r=>r.json()).then(r=>{
  if(!r||!r.ok){binMsg((r&&r.message)||t('errors.generic'),'err');return;}
  renderBinPolicy(r);
}).catch(()=>binMsg(t('errors.generic'),'err'));

binSave.addEventListener('click',async()=>{
  binSave.disabled=true;
  const p=new URLSearchParams({action:'save_binary_policy',enabled:binEnabled.checked?'1':'0'});
  const r=await fetch(API+'?'+p,{method:'POST'}).then(x=>x.json()).catch(()=>null);
  binSave.disabled=false;
  if(!r||!r.ok){binMsg((r&&r.message)||t('errors.generic'),'err');return;}
  renderBinPolicy(r);
  binMsg(t('admin.cfg.npm_saved'),'ok');
});
