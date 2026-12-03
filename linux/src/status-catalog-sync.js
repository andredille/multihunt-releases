'use strict';
// Envio de leituras para o painel do site. Nenhuma ação de jogo é executada aqui.
(function (root) {
  const num = v => v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
  const validTime = v => Number.isFinite(Number(v)) && Number(v) > 1.6e12 ? Number(v) : null;
  function statusRow(id, snap, seenAt, now = Date.now()) {
    if (!snap?.name) return null;
    const hunting = !!(snap.logged && snap.hunt);
    const an = hunting ? snap.analyzer : null;
    const hours = Number(an?.durationMs) > 0 ? Number(an.durationMs) / 3600000 : null;
    const xpH = hours && an?.experience != null ? Number(an.experience) / hours : null;
    const profitH = hours && an?.lootValue != null && an?.waste != null
      ? (Number(an.lootValue) - Number(an.waste)) / hours : null;
    const state = !snap.logged ? 'logged_out' : now - seenAt > 120000 ? 'offline'
      : snap.dead || snap.health === 0 ? 'dead' : hunting ? 'hunting'
      : snap.training ? 'training' : 'idle';
    const key = `acc-${String(id).replace(/[^\w-]/g, '-').slice(0, 76)}`;
    const freeSessionLeft = hunting && snap.premium === false && num(snap.huntSessionRemainingMs) > 0
      ? num(snap.huntSessionRemainingMs) : null;
    return { key, name:snap.name, vocation:snap.vocation ?? null, level:num(snap.level),
      gamePremium:typeof snap.premium==='boolean'?snap.premium:null, state,
      huntId:hunting ? snap.hunt.id ?? null : null,
      huntName:hunting ? snap.hunt.name ?? null : null,
      tierName:hunting ? snap.huntInfo?.tierName ?? null : null,
      xpH:Number.isFinite(xpH)?Math.round(xpH):null,
      profitH:Number.isFinite(profitH)?Math.round(profitH):null,
      staminaMs:num(snap.staminaMs),
      sessionLeftMs:freeSessionLeft,
      huntStartedAt:hunting ? validTime(an?.startedAt) : null };
  }

  // Esta função é serializada e executada apenas na WebView da própria conta.
  function readCatalog(command, page = globalThis) {
    const g=page.__huntera?.state;
    if (!g || !page.__huntera?.ready) return {ready:false,reason:'bridge'};
    let cy;
    try { cy=g.cyclopediaCatalog?.(); } catch {}
    if (!cy?.items?.length || !cy?.monsters?.length) {
      try { g.requestCyclopedia?.(); } catch {}
      return {ready:false,reason:'cyclopedia'};
    }
    const items=cy.items, monsters=cy.monsters;
    const fingerprint=()=>{
      const raw=JSON.stringify([items,monsters]);
      let hash=2166136261;
      for(let i=0;i<raw.length;i++) hash=Math.imul(hash^raw.charCodeAt(i),16777619);
      return `cy-${items.length}-${monsters.length}-${(hash>>>0).toString(16)}`;
    };
    if(command.type==='meta') return {ready:true,version:fingerprint(),items:items.length,
      monsters:monsters.length,lootEntries:monsters.reduce((n,m)=>n+(Array.isArray(m.loot)?m.loot.length:0),0)};
    const start=Math.max(0,Math.floor(Number(command.start)||0)), count=Math.min(500,Math.max(1,Math.floor(Number(command.count)||500)));
    if(command.type==='items') {
      let npc;
      try { npc=g.npcSellPrices?.(); } catch {}
      const categoryFromSlot={ring:'Rings',amulet:'Amulets',weapon:'Weapons',shield:'Shields',helmet:'Helmets',armor:'Armors',legs:'Legs',boots:'Boots',backpack:'Backpacks'};
      const categoryCodes={2:'Amulets',3:'Boots',6:'Food',7:'Helmets',13:'Shields',17:'Axes',18:'Clubs',19:'Distance'};
      const readable=k=>String(k).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').toLowerCase();
      const excluded=new Set(['id','itemId','name','category','slot','weight','level','requiredLevel','minLevel','vocations','requiredVocations','description','npcValue','icon','iconId','spriteId']);
      const clean=(value,depth=0)=>{
        if(value==null || typeof value==='function') return null;
        if(['string','number','boolean'].includes(typeof value)) return typeof value==='string'?value.slice(0,300)
          :typeof value==='boolean'?value:Number.isFinite(value)?value:null;
        if(depth>=2) return null;
        if(Array.isArray(value)) return value.slice(0,20).map(v=>clean(v,depth+1)).filter(v=>v!=null);
        if(typeof value==='object') return Object.fromEntries(Object.entries(value).slice(0,30)
          .map(([k,v])=>[readable(k),clean(v,depth+1)]).filter(([,v])=>v!=null));
        return null;
      };
      return {ready:true,items:items.slice(start,start+count).map(it=>{
        const attributes={};
        for(const [key,value] of Object.entries(it)) {
          if(excluded.has(key)) continue;
          const v=clean(value);
          if(v==null || v==='' || (Array.isArray(v)&&!v.length)) continue;
          const label=readable(key);
          if(JSON.stringify({...attributes,[label]:v}).length>=3500) continue;
          attributes[label]=v;
        }
        if(typeof it.category==='number') attributes['game category code']=it.category;
        const slot=typeof it.slot==='string'?it.slot:null;
        const voc=it.vocations??it.requiredVocations;
        const id=Number(it.itemId ?? it.id);
        return {id:Number.isFinite(id)?id:null,name:it.name??null,
          category:typeof it.category==='string'?it.category:(categoryCodes[it.category]??categoryFromSlot[slot]??null),
          slot,weight:it.weight==null?null:Number(it.weight)/100,
          level:it.requiredLevel??it.minLevel??it.level??null,
          vocations:Array.isArray(voc)?voc.map(v=>typeof v==='string'?v:v?.name).filter(Boolean):[],
          attributes,description:typeof it.description==='string'?it.description:null,
          npcValue:npc?.get?.(id)??null};
      }).filter(it=>it.id!=null&&it.name)};
    }
    if(command.type==='monsters') {
      const names=new Map(items.map(it=>[Number(it.itemId??it.id),it.name]));
      return {ready:true,monsters:monsters.slice(start,start+count).map(m=>{
        const mid=Number(m.id);
        return {id:Number.isFinite(mid)?mid:null,name:m.name??null,
          level:m.level??null,hp:m.maxHealth??m.hp??null,experience:m.experience??null,
          loot:(Array.isArray(m.loot)?m.loot:[]).map(l=>{
            const id=Number(l.itemId??l.id),entry={id:Number.isFinite(id)?id:null,
              name:l.name??names.get(id)??null,rarity:typeof l.rarity==='string'?l.rarity:null};
            if(l.chance!=null&&Number.isFinite(Number(l.chance))) entry.chance=Number(l.chance);
            return entry;
          }).filter(l=>l.id!=null)};
      }).filter(m=>m.name)};
    }
    return {ready:false,reason:'action'};
  }

  function createSync(env) {
    const latest=new Map();
    let nextStatusAt=env.now()+10000, nextCatalogAt=env.now()+120000, loginAt=env.now();
    let statusBusy=false,catalogBusy=false,blocked=false,freeUntil=0,limitUntil=0,lastLootMissing=null;
    const logged=()=>env.logged();
    function record(id,snap) {
      const prev=latest.get(id)?.snap;
      if(!snap) return;
      const value=!snap.logged&&prev?.name?{...snap,name:prev.name,vocation:prev.vocation,level:prev.level,
        premium:prev.premium,staminaMs:prev.staminaMs}:snap;
      latest.set(id,{snap:value,at:env.now()});
      if(prev && !blocked && env.now()>=freeUntil && env.now()>=limitUntil &&
          (prev?.hunt?.id||null)!==(value?.hunt?.id||null))
        nextStatusAt=Math.min(nextStatusAt,env.now()+1500);
    }
    async function statusTick() {
      const now=env.now();
      if(statusBusy||blocked||!logged()||now<nextStatusAt||now<limitUntil) return;
      statusBusy=true;
      try {
        const accounts=env.accounts().slice(0,30);
        if(accounts.some(a=>!latest.has(a.id)) && now-loginAt<45000) {
          nextStatusAt=env.now()+5000;
          return;
        }
        const chars=accounts.map(a=>{
          const entry=latest.get(a.id);
          return entry?statusRow(a.id,entry.snap,entry.at,now):null;
        }).filter(Boolean);
        const res=await env.api.syncStatus(chars);
        if(res?.status===401) {blocked=true;return;}
        if(res?.status===429) {limitUntil=env.now()+300000;nextStatusAt=limitUntil;return;}
        const seconds=res?.status===200&&Number.isFinite(Number(res.data?.next))
          ? Math.max(1,Number(res.data.next)):60;
        nextStatusAt=env.now()+seconds*1000;
        if(seconds>=300) freeUntil=nextStatusAt;
      } catch {nextStatusAt=env.now()+60000;}
      finally {statusBusy=false;}
    }
    async function catalogTick() {
      if(catalogBusy||blocked||!logged()||env.now()<nextCatalogAt||env.now()<limitUntil) return;
      catalogBusy=true;
      const sixHours=6*3600000;
      try {
        const reader=env.reader();
        if(!reader) {nextCatalogAt=env.now()+30000;return;}
        const meta=await reader({type:'meta'});
        if(!meta?.ready) {nextCatalogAt=env.now()+30000;return;}
        const need=await env.api.syncCatalog('need',{version:meta.version});
        if(need?.status===401) {blocked=true;return;}
        if(need?.status===429) {limitUntil=env.now()+300000;nextCatalogAt=limitUntil;return;}
        nextCatalogAt=env.now()+sixHours;
        if(need?.status!==200||need.data?.need!==true) return;
        for(let start=0;start<meta.items;start+=500) {
          const chunk=await reader({type:'items',start,count:500});
          if(!chunk?.ready) return;
          const res=await env.api.syncCatalog('items',{version:meta.version,items:chunk.items});
          if(res?.status===401) {blocked=true;return;}
          if(res?.status!==200) return;
        }
        for(let start=0;start<meta.monsters;start+=500) {
          const chunk=await reader({type:'monsters',start,count:500});
          if(!chunk?.ready) return;
          const res=await env.api.syncCatalog('monsters',{version:meta.version,
            last:start+500>=meta.monsters,monsters:chunk.monsters});
          if(res?.status===401) {blocked=true;return;}
          if(res?.status!==200) return;
        }
        lastLootMissing=meta.lootEntries===0;
      } catch {nextCatalogAt=env.now()+sixHours;}
      finally {catalogBusy=false;}
    }
    function loginChanged(isLogged) {if(!isLogged) {blocked=false;freeUntil=0;limitUntil=0;} else {
      loginAt=env.now();nextStatusAt=loginAt+10000;nextCatalogAt=loginAt+120000;}}
    return {record,statusTick,catalogTick,loginChanged,get diagnostics(){return {nextStatusAt,nextCatalogAt,blocked,lastLootMissing};}};
  }

  const api={statusRow,readCatalog,createSync};
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  else {
    root.MultiHuntSync=api;
    const start=()=>{
      const env={now:()=>Date.now(),logged:()=>root.__mhCanSync?root.__mhCanSync():typeof Lic!=='undefined'&&Lic.state.status==='in',
        accounts:()=>typeof cfg!=='undefined'&&Array.isArray(cfg?.accounts)?cfg.accounts:[],api:root.api.lic,
        reader:()=>{
          if(typeof cfg==='undefined'||typeof panes==='undefined') return null;
          const views=cfg?.accounts?.map(a=>panes.get(a.id)).filter(p=>p?.domReady&&
            /\/game(?:[/?#]|$)/.test(p.wv?.getURL?.()||'')).map(p=>p.wv)||[];
          if(!views.length) return null;
          let chosen=null;
          return async command=>{
            const code=`(${readCatalog.toString()})(${JSON.stringify(command)})`;
            if(chosen) return chosen.executeJavaScript(code);
            for(const wv of views) {
              try {const result=await wv.executeJavaScript(code);if(result?.ready){chosen=wv;return result;}}
              catch {}
            }
            return {ready:false};
          };
        }};
      const sync=createSync(env);
      root.MultiHuntSync=sync;
      let wasLogged=false;
      setInterval(()=>{const logged=env.logged();if(logged!==wasLogged){sync.loginChanged(logged);wasLogged=logged;}
        sync.statusTick().catch(()=>{});sync.catalogTick().catch(()=>{});},1000);
    };
    if(root.document?.readyState==='loading') root.document.addEventListener('DOMContentLoaded',start);
    else start();
  }
})(typeof window!=='undefined'?window:globalThis);
