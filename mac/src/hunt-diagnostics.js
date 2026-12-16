'use strict';
(function(root){
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const str = v => typeof v === 'string' ? v.slice(0,120) : null;
  const hunt = h => h ? {id: typeof h.id === 'number' ? h.id : str(h.id), name:str(h.name), tier:num(h.tier), tierName:str(h.tierName), partySize:num(h.partySize)} : null;
  function uiState(){
    if(typeof document==='undefined')return null;
    const ids=['huntDiagToggle','btnAddAccount','autoHuntToggle','btnToolHunt','btnToolAuction','btnToolLibrary','btnToolChars','btnToolAlerts'];
    const controls=Object.fromEntries(ids.map(id=>{
      const el=document.getElementById(id);
      if(!el)return [id,{missing:true}];
      const r=el.getBoundingClientRect(), hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return [id,{handler:typeof el.onclick,visible:!!(r.width&&r.height),hitId:hit?.id||null,
        hitTag:hit?.tagName||null,hitClass:typeof hit?.className==='string'?hit.className.slice(0,80):null}];
    }));
    return {appReady:!!root.appReady,toolsReady:!!root.__mhToolsReady,
      toolsInitError:root.__mhToolsInitError||null,autoHuntBound:!!root.__mhAutoHuntBound,
      startupWarning:root.__mhStartupWarning||null,goldEnabled:typeof Lic!=='undefined'?Lic.can('autohunt'):null,
      gateOpen:!document.getElementById('gate')?.hidden,tourOpen:!document.getElementById('tour')?.hidden,
      openModals:[...document.querySelectorAll('.modal')].filter(el=>!el.hidden).map(el=>el.id),controls};
  }
  function create(){
    let active=false, rows=[], accounts=new Map(), dropped=0;
    return { start(){active=true; rows=[]; accounts=new Map(); dropped=0; this.record(null,null,'diagnostic-start');}, stop(){active=false;}, get active(){return active;}, get count(){return rows.length;}, record(id,s,status){
      if(!active)return;
      if(id!=null&&!accounts.has(id))accounts.set(id,accounts.size+1);
      const row={at:new Date().toISOString(),account:id==null?null:accounts.get(id),status,logged:!!s?.logged,staminaMs:num(s?.staminaMs),remainingMs:num(s?.huntSessionRemainingMs),draining:!!s?.staminaDraining,dead:!!s?.dead,health:num(s?.health),maxHealth:num(s?.maxHealth),hunt:hunt(s?.huntInfo || s?.hunt),selection:hunt(s?.screenHunt)};
      if(rows.length>=10000){rows.shift();dropped++;} rows.push(row);
    }, export(){return {schema:1,dropped,ui:uiState(),rows:rows.slice()};}};
  }
  if(typeof module !== 'undefined' && module.exports){module.exports=create;return;}
  const d=root.HuntDiagnostics=create();
  let probing=false;
  async function probe(){
    if(!d.active||probing)return;
    probing=true;
    try{
      const db=typeof Tools!=='undefined' ? Tools._db?.() : null;
      if(root.__mhToolsInitError)d.record(null,null,'tools-init-error');
      if(!db){d.record(null,null,'tools-not-ready');return;}
      if(root.__mhToolsDataState==='error')d.record(null,null,'data-load-error');
      if(!db.bridge){d.record(null,null,'bridge-code-missing');return;}
      const list=typeof cfg!=='undefined' && Array.isArray(cfg.accounts) ? cfg.accounts : [];
      if(!list.length){d.record(null,null,'no-accounts');return;}
      for(const account of list){
        const pane=typeof panes!=='undefined' ? panes.get(account.id) : null;
        if(!pane?.wv||!pane.domReady){d.record(account.id,null,'webview-not-ready');continue;}
        try{
          const page=await pane.wv.executeJavaScript('({exists:!!window.__huntera,ready:!!window.__huntera?.ready,state:!!window.__huntera?.state,error:!!window.__huntera?.error})');
          d.record(account.id,null,!page?.exists?'page-bridge-missing':page.ready&&page.state?'page-bridge-ready':page.error?'page-bridge-error':'page-bridge-initializing');
        }catch{d.record(account.id,null,'page-probe-failed');}
      }
    }finally{probing=false;}
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const b=document.getElementById('huntDiagToggle'), e=document.getElementById('huntDiagExport');
    b.onclick=()=>{if(d.active){d.stop();b.textContent='Iniciar diagnóstico';}else{d.start();b.textContent='Parar diagnóstico';void probe();} e.disabled=false;};
    e.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(d.export(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='multihunt-hunt-diagnostic.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    setInterval(probe,5000);
  });
})(typeof window !== 'undefined' ? window : globalThis);
