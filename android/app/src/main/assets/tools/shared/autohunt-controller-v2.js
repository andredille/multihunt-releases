'use strict';
// Cada perfil possui seu próprio motor, relatório e conjunto exclusivo de contas.
(function (root) {
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = v => String(v || '').trim().toLocaleLowerCase();
  const fmt = v => Number(v || 0).toLocaleString('pt-BR');
  const duration = ms => { const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const latest = new Map(), rosters = new Map(), catalogs = new Map(), runs = new Map();
  const commands = root.createAutoHuntCommandRunner();
  const partyCoordinator = root.createAutoHuntParty({ game, focus: id => activate(id),
    activeId: () => cfg.ui.activeId, say, stop });
  const persistentRecovery = true;
  const enabledProfiles = () => Array.isArray(cfg?.autoHuntEnabledProfiles) ? cfg.autoHuntEnabledProfiles : [];
  const attention = () => (cfg.autoHuntAttention ||= {});
  const profileAttention = p => root.AutoHuntProfile.specs(p).map(s=>attention()[s.id]).find(Boolean);
  const telemetry = (event,state,r,code,attempt,extra={}) => root.AutoHuntTelemetry?.emit(event,state,{
    profileId:r?.profileId,mode:r?.followers?.length?'party':'solo',huntId:r?.huntId,
    accounts:r?.ids?.length||0,code,attempt,...extra });
  const outsideSince = () => {
    if (!cfg.autoHuntOutsideSince || typeof cfg.autoHuntOutsideSince !== 'object' ||
        Array.isArray(cfg.autoHuntOutsideSince)) cfg.autoHuntOutsideSince = {};
    return cfg.autoHuntOutsideSince;
  };
  function diagnosticCharacter(r,id,now,report) {
    const name=r.names.get(id), current=snap(id), hunting=!!current?.hunt && current.staminaDraining===true;
    const key=`${r.profileId}:${id}:${name}`, since=outsideSince();
    if (hunting) delete since[key];
    else if (!Number.isFinite(since[key])) since[key]=now;
    const person=report?.people?.find(p=>p.id===personKey(id,name));
    const dispatch=r.dispatchRuns.get(id);
    return { account:cfg.accounts.find(a=>a.id===id)?.name||'',name,
      gamePremium:typeof r.membership.get(id)==='boolean'?r.membership.get(id):null,
      hunting,huntId:current?.hunt?.id||r.huntId,huntName:current?.hunt?.name||r.huntName,
      staminaMs:current?.staminaMs,sessionLeftMs:current?.huntSessionRemainingMs,
      outsideSince:hunting?null:since[key],outsideMs:hunting?0:now-since[key],
      activeMs:person?.activeMs,xpGained:person?.xpGained,xpLost:person?.xpLost,
      deaths:person?.deaths,lootValue:person?.lootValue,waste:person?.waste,
      dispatchSell:person?.routes?.sell,dispatchDepot:person?.routes?.depot,
      dispatchGuild:person?.routes?.guild,
      dispatchPhase:dispatch?.phase||'idle',dispatchNextAt:dispatch?.nextAt,
      dispatchLastAt:dispatch?.at,dispatchSelected:dispatch?.selected?.length||0 };
  }
  function diagnosticSnapshot(r,code='periodic') {
    if (!r?.report || !r?.ids) return;
    const now=Date.now(), report=r.report.view(now);
    const characters=r.ids.slice(0,30).map(id=>diagnosticCharacter(r,id,now,report));
    telemetry('snapshot',characters.some(c=>c.hunting)?'running':'waiting',r,code,0,{characters});
  }
  const reasonCode = reason => {
    const v=String(reason||'').toLowerCase();
    if (/bridge|leitura|desconectad|conexão|não está aberta|fora do huntera/.test(v)) return 'connection';
    if (/stamina/.test(v)) return 'stamina';
    if (/morte/.test(v)) return 'death';
    if (/personagem alterado/.test(v)) return 'character_changed';
    if (/saída antecipada|término natural|motivo do fim/.test(v)) return 'hunt_end_unconfirmed';
    if (/início não confirmado|seguidor não entrou/.test(v)) return 'hunt_start_unconfirmed';
    if (/confirmação/.test(v)) return 'game_confirmation';
    if (/party|convite/.test(v)) return 'party';
    if (/plano gold|licença/.test(v)) return 'license';
    return 'action_required';
  };
  const retryable = reason => /bridge|leitura|desconectad|conexão|não está aberta|fora do huntera|início não confirmado|seguidor não entrou|estado inconsistente|plano Gold indisponível/i.test(reason);
  let selectedId = null, selectedRunId = null, message = 'Desativado', busy = false, bridgeLost = false;
  let catalogLoading = false, catalogRetryTimer = null;
  const idsOf = p => { root.AutoHuntProfile.normalize(p); return p.mode === 'party'
    ? [p.leaderId, ...p.followers].filter(Boolean) : p.selectedAccounts; };
  const profileRuns = p => [...runs.values()].filter(r => r.profileId === p.id);
  const effective = (p, spec) => p.mode === 'solo' ? { ...p, ...spec,
    mode: 'solo', followers: [], selectedAccounts: spec.ids,
    characters: { [spec.leaderId]: { primary: root.AutoHuntProfile.plan(p,spec.leaderId).primary,
      alternate: root.AutoHuntProfile.plan(p,spec.leaderId).alternate } } } : p;
  function profiles() {
    if (!Array.isArray(cfg.autoHuntProfiles)) {
      const old = cfg.autoHunt || {};
      cfg.autoHuntProfiles = [{ id: 'principal', name: 'Principal', mode: old.followers?.length ? 'party' : 'solo',
        leaderId: old.leaderId || cfg.ui.activeId || null, followers: old.followers || [],
        huntId: old.huntId || null, tier: old.tier || 0, altHuntId: null, altTier: 0,
        characters: {}, goal: 'normal', bestiaryHunts: [], tuneAttacks: false, autoDispatch: true,
        afterStamina: old.afterStamina === 'switch' ? 'pause' : old.afterStamina || 'pause',
        trainingSkill: old.trainingSkill || 'auto' }];
    }
    if (!cfg.autoHuntProfiles.length) cfg.autoHuntProfiles.push(blank());
    return cfg.autoHuntProfiles;
  }
  function blank() { return { id: `ah-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: `Configuração ${cfg.autoHuntProfiles?.length + 1 || 1}`, mode: 'solo', leaderId: cfg.ui.activeId || cfg.accounts[0]?.id || null,
    followers: [], huntId: null, tier: 0, altHuntId: null, altTier: 0, characters: {},
    goal: 'normal', bestiaryHunts: [], tuneAttacks: false, autoDispatch: true, afterStamina: 'pause', trainingSkill: 'auto' }; }
  function current() { const list = profiles(); if (!list.some(p => p.id === selectedId)) selectedId = list[0].id; return list.find(p => p.id === selectedId); }
  const snap = id => { const x = latest.get(id); return x && Date.now() - x.at < 25000 ? x.value : null; };
  const personKey = (id, name) => `${id}:${name}`;
  async function game(id, command) {
    const pane = panes.get(id), wv = pane?.wv;
    if (!wv || !pane.domReady) return { ok: false, reason: 'Conta não está aberta' };
    try {
      const url = new URL(wv.getURL());
      if (url.protocol !== 'https:' || url.hostname !== 'huntera.com.br') return { ok: false, reason: 'Conta fora do Huntera' };
      return await commands.run(id, command, () => wv.executeJavaScript(`(${root.AutoHuntPageCommand.toString()})(${JSON.stringify(command)})`));
    } catch (e) { return { ok: false, reason: String(e?.message || e).slice(0, 120) }; }
  }
  function say(r, value) {
    if (r.message !== value) r.report.event(null, `Auto Hunt: ${value}`, 'status');
    r.message = value;
    if (r.profileId === selectedId) { message = value; render(); } else renderStatus();
  }
  function stop(r, reason = 'Desativado') {
    if (!r || !runs.has(r.id)) return;
    r.engine.stop(reason); r.report.event(null, reason, 'stop'); r.report.stop();
    cfg.autoHuntLastReports ||= {}; cfg.autoHuntLastReports[r.id] = r.report.view();
    runs.delete(r.id);
    const manual = reason === 'Parado pelo usuário';
    if (manual) {
      if (!profileRuns({id:r.profileId}).length)
        cfg.autoHuntEnabledProfiles = enabledProfiles().filter(id => id !== r.profileId);
      delete attention()[r.id];
      telemetry('stopped','off',r,'manual');
    } else {
      const code=reasonCode(reason);
      const retry=retryable(reason), prior=attention()[r.id];
      const since=prior?.retry && prior.code===code ? prior.since : Date.now();
      const notified=prior?.notified===true || (!retry || Date.now()-since>=120000);
      attention()[r.id] = { reason, code, at:Date.now(), since, retry,
        retryAt:Date.now()+Math.min(120000,30000*((prior?.attempt||0)+1)),
        attempt:(prior?.attempt||0)+1, notified };
      telemetry(retry?'retry':'attention',retry?'recovering':'attention',r,code,(prior?.attempt||0)+1);
      if (notified && !prior?.notified && typeof Chars !== 'undefined')
        Chars.pushAlert(null,'autohunt',`Auto Hunt precisa de você: ${reason}`,true);
    }
    root.__mhMobileAutoHuntState?.(enabledProfiles().length > 0);
    save(); say(r,reason);
  }
  function renderExitPrompts() {
    const pending=[...runs.values()].filter(r=>r.engine.pendingExit);
    let box=$('ahExitPrompt');
    if (!pending.length) { box?.remove(); return; }
    if (!box) {
      box=document.createElement('div'); box.id='ahExitPrompt';
      box.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#090c12d9;display:flex;align-items:center;justify-content:center;padding:16px';
      document.body.appendChild(box);
      box.onclick=e=>{
        const button=e.target.closest('button[data-exit-id]'); if (!button) return;
        const r=runs.get(button.dataset.exitId); if (!r?.engine.pendingExit) return;
        const choice=button.dataset.choice;
        if (choice==='manual') telemetry('hunt-exit-decision','off',r,'user_confirmed',0,
          {remainingMs:r.engine.pendingExit.remainingMs,reportReason:r.engine.pendingExit.reportReason});
        r.report.event(null,choice==='manual'?'Saída da caçada confirmada pelo usuário; Auto Hunt desligado':'Saída não solicitada; retomando caçada','status');
        if (choice==='manual') manualOff(profiles().find(p=>p.id===r.profileId));
        else { r.exitAnswer='user_resume'; r.engine.resumeExit(); void tick(); }
        renderExitPrompts();
      };
    }
    box.innerHTML=`<div role="alertdialog" aria-modal="true" aria-label="Confirmar saída da caçada" style="background:#1c2230;color:#fff;border:1px solid #e6a23c;border-radius:12px;max-width:480px;width:100%;padding:20px;box-shadow:0 12px 42px #0009;max-height:85vh;overflow:auto">
      <h2 style="margin:0 0 10px;font-size:20px">Saída antecipada da caçada</h2>
      ${pending.map(r=>{ const left=Math.max(0,Math.ceil((10000-(Date.now()-r.engine.pendingExit.at))/1000));
        return `<div style="border-top:1px solid #596170;padding:12px 0"><strong>${esc(r.huntName)}</strong><p style="margin:8px 0">Você pediu para sair da caçada? Sem resposta, o Auto Hunt tentará voltar em ${left} s.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-exit-id="${esc(r.id)}" data-choice="manual">Sim, fui eu · desligar</button><button type="button" data-exit-id="${esc(r.id)}" data-choice="resume">Não · voltar agora</button></div></div>`; }).join('')}
      <small>Se o jogo impedir a entrada, o Auto Hunt continuará tentando e registrará a falha.</small></div>`;
  }
  function trackExitPrompt(r,statuses,snaps) {
    const pending=r.engine.pendingExit;
    if (pending && r.exitPromptAt!==pending.at) {
      r.exitPromptAt=pending.at; r.exitAnswer=null;
      const characters=r.ids.map((id,i)=>({name:r.names.get(id),hunting:!!snaps[i]?.hunt,
        staminaMs:snaps[i]?.staminaMs,sessionLeftMs:snaps[i]?.huntSessionRemainingMs,
        gamePremium:statuses[i]?.premium}));
      telemetry('hunt-exit-pending','waiting',r,'hunt_end_unconfirmed',0,
        {remainingMs:pending.remainingMs,reportReason:pending.reportReason,reportEndedAt:pending.reportEndedAt,
          lastActiveAt:pending.lastActiveAt,characters});
      r.report.event(null,`Saída antecipada de ${r.huntName}; aguardando confirmação por 10 segundos`,'warning');
      root.__mhOpenHuntExitPrompt?.();
      if (typeof Chars!=='undefined') Chars.pushAlert(null,'autohunt',`Auto Hunt: ${r.huntName} saiu antes do previsto. Confirme em 10 segundos se foi você.`,true);
    } else if (!pending && r.exitPromptAt) {
      const decision=snaps[0]?.hunt?'hunt_returned':r.exitAnswer||
        (statuses[0]?.huntReport?.reason==='session'?'game_report':'timeout_resume');
      telemetry('hunt-exit-decision',snaps[0]?.hunt?'running':'recovering',r,decision);
      r.report.event(null,decision==='hunt_returned'?'Caçada continuou; aviso cancelado':
        decision==='game_report'?'Fim da caçada confirmado pelo jogo':'Sem confirmação de saída; retomando caçada','status');
      r.exitPromptAt=0; r.exitAnswer=null;
    }
    renderExitPrompts();
  }
  function manualOff(p) {
    for (const r of profileRuns(p)) stop(r,'Parado pelo usuário');
    cfg.autoHuntEnabledProfiles=enabledProfiles().filter(id=>id!==p.id);
    for (const spec of root.AutoHuntProfile.specs(p)) delete attention()[spec.id];
    telemetry('stopped','off',{profileId:p.id,ids:idsOf(p),followers:p.followers,huntId:p.huntId},'manual');
    message='Desligado pelo usuário';
    root.__mhMobileAutoHuntState?.(enabledProfiles().length>0);
    save(); fillProfiles(); renderStatus();
  }
  function selectedRun() { return selectedRunId ? runs.get(selectedRunId) : profileRuns(current())[0]; }
  function selectedCatalog() { return catalogs.get(current().mode === 'solo' ? idsOf(current())[0] : current().leaderId) || []; }
  function renderStatus() {
    const p=current(), specs=root.AutoHuntProfile.specs(p);
    const options=specs.map(spec=>({id:spec.id,name:cfg.accounts.find(a=>a.id===spec.leaderId)?.name||spec.leaderId}));
    const view=$('ahRunView');
    if (view.options.length!==options.length || options.some((o,i)=>view.options[i]?.value!==o.id))
      view.innerHTML=options.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');
    if (!options.some(o=>o.id===selectedRunId)) selectedRunId=options[0]?.id||null;
    view.value=selectedRunId||'';
    const r = selectedRun(), data = r?.report.view(), main = data?.people?.find(p => p.id === personKey(r.leaderId, r.names.get(r.leaderId)));
    const short = main?.hunting ? `${runs.size} ativo(s) · ${duration(main.sessionElapsedMs)} / ${duration(main.sessionLimitMs)}` : `${runs.size} ativo(s) · ${r?.message || message}`;
    const intended=enabledProfiles().length;
    $('autoHuntStatus').textContent = runs.size ? short : intended ? (profileAttention(p)?.reason || message || 'Reconectando…') : message;
    $('autoHuntStatus').title = r?.message || message;
    $('autoHuntToggle').textContent = intended ? `Auto Hunt • ${intended}` : 'Auto Hunt';
    if (persistentRecovery) {
      const power = $('ahPower');
      if (power) {
        power.hidden = false;
        const on=enabledProfiles().includes(p.id);
        power.textContent = on ? '● Ligado' : '● Desligado';
        power.className = on ? 'auto-hunt-power on' : 'auto-hunt-power off';
        power.setAttribute('aria-pressed', String(on));
      }
    }
    $('ahMessage').textContent = r?.message || message;
    $('ahProfilesStatus').textContent = profiles().map(p => {
      const active = profileRuns(p);
      if (!enabledProfiles().includes(p.id)) return `${p.name}: desligado`;
      return root.AutoHuntProfile.specs(p).map(spec => {
        const r=runs.get(spec.id), label=cfg.accounts.find(a=>a.id===spec.leaderId)?.name||spec.leaderId;
        return `${p.name} / ${label}: ${r?.message || attention()[spec.id]?.reason || 'reconectando'}`;
      }).join(' · ');
    }).join(' · ');
    $('ahBestProgress').textContent = r?.bestSummary || '';
    $('ahMembership').textContent = r ? r.ids.map(id => {
      const premium = r.membership.get(id), account = cfg.accounts.find(a => a.id === id)?.name || id;
      return `${account}: ${premium === true ? 'Premium' : premium === false ? 'Free' : 'não identificado'}`;
    }).join(' · ') : 'Tipo da conta Huntera: aguarde a leitura do jogo';
    const active = enabledProfiles().includes(p.id);
    for (const id of ['ahProfileName','ahMode','ahLeader','ahHunt','ahTier','ahAltHunt','ahAltTier','ahRefresh','ahRefreshCharacters','ahAfterStamina','ahTrainingSkill','ahGoal','ahTuneAttacks','ahAutoDispatch']) $(id).disabled = active;
    $('ahFollowers').querySelectorAll('input').forEach(x => x.disabled = active);
    $('ahAccounts').querySelectorAll('input').forEach(x => x.disabled = active);
    $('ahBestHunts').querySelectorAll('input').forEach(x => x.disabled = active);
    $('ahCharacters').querySelectorAll('select').forEach(x => x.disabled = active);
    $('ahStart').disabled = profileRuns(p).length===root.AutoHuntProfile.specs(p).length || !idsOf(current()).length;
    $('ahStart').textContent = active ? 'Retomar Auto Hunt' : 'Iniciar Auto Hunt';
    $('ahStop').disabled = !active;
    $('ahDeleteProfile').disabled = active;
    renderReport();
  }
  function renderReport() {
    const p = current(), r = selectedRun(), data = r?.report.view() || cfg.autoHuntLastReports?.[selectedRunId] || cfg.autoHuntLastReports?.[p.id];
    if (!data) { $('ahTimers').innerHTML = '<span class="hint">Inicie esta configuração para acompanhar os personagens.</span>'; $('ahPeople').innerHTML = ''; $('ahTimeline').innerHTML = ''; return; }
    const main = r ? data.people?.find(x => x.id === personKey(r.leaderId, r.names.get(r.leaderId))) : data.people?.at(-1);
    $('ahTimers').innerHTML = [['Auto Hunt', duration(data.elapsedMs)], [`Caçada atual / ${duration(main?.sessionLimitMs || 4 * 3600000)}`, main?.hunting ? duration(main.sessionElapsedMs) : '—'],
      ['Tempo caçando', duration(main?.activeMs)], ['Stamina usada / 12 h', main?.staminaMs != null ? duration(43200000 - main.staminaMs) : '—'],
      ['Stamina restante', main?.staminaMs != null ? duration(main.staminaMs) : '—']]
      .map(([label, value]) => `<div class="auto-hunt-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
    $('ahPeople').innerHTML = (data.people || []).map(x => {
      const skills = Object.entries(x.skills || {}).filter(([, n]) => n).map(([k,n]) => `${esc(k)} ${n > 0 ? '+' : ''}${n}`).join(', ') || 'sem aumento registrado';
      const loot = (x.loot || []).slice(0,12).map(v => `${fmt(v.count)}× ${esc(v.name)}`).join(', ') || 'nenhum item recolhido confirmado';
      return `<div class="auto-hunt-person"><h5>${esc(x.name)} · Lv ${esc(x.level ?? '—')}</h5><p>XP de caçadas: <b>${fmt(x.huntXp)}</b> · XP observado: ${fmt(x.xpGained)}${x.xpLost ? ` · Perdido: ${fmt(x.xpLost)}` : ''}</p>
        <p>Níveis: +${fmt(x.levelsGained)}${x.levelsLost ? ` · -${fmt(x.levelsLost)}` : ''} · Mortes: ${fmt(x.deaths)}</p><p>Skills: ${skills}</p>
        <p>Abates: ${fmt(x.kills)} · Loot recolhido: ${loot}</p><p>Valor recolhido: ${x.lootValue == null ? '—' : `${fmt(x.lootValue)} gp`} · Gastos: ${fmt(x.waste)} gp</p>
        <small>Mochila: ${x.inventoryReads ? `${fmt(x.inventoryTypes)} tipo(s) lido(s)` : 'leitura pendente'}. Itens contados quando aumentam no inventário durante a caçada. Coletas retiradas entre duas leituras podem não aparecer; valor ausente indica preço não confirmado. Rotas: venda ${fmt(x.routes?.sell)} tipo(s), depósito ${fmt(x.routes?.depot)} tipo(s), guild ${fmt(x.routes?.guild)} tipo(s). O despacho efetivo depende de confirmação do jogo.</small></div>`;
    }).join('');
    $('ahTimeline').innerHTML = (data.events || []).slice(0,35).map(e => `<div class="auto-hunt-event"><time>${new Date(e.at).toLocaleTimeString('pt-BR')}</time>${esc(e.text)}</div>`).join('') || '<span class="hint">Sem ocorrências registradas.</span>';
  }
  function fillProfiles() { $('ahProfile').innerHTML = profiles().map(p => `<option value="${esc(p.id)}" ${p.id === current().id ? 'selected' : ''}>${esc(p.name)}${profileRuns(p).length ? ' • ativo' : ''}</option>`).join(''); }
  function fillTiers(which) {
    const p = current(), alt = which === 'alt', huntId = alt ? p.altHuntId : p.huntId, key = alt ? 'altTier' : 'tier', el = $(alt ? 'ahAltTier' : 'ahTier');
    const tiers = selectedCatalog().find(h => h.id === huntId)?.tiers || [];
    if (tiers.length && !tiers.some(t => t.index === p[key])) p[key] = tiers[0].index;
    el.innerHTML = tiers.length ? tiers.map(t => `<option value="${t.index}" ${t.index === p[key] ? 'selected' : ''}>${esc(['Cauteloso','Ousado','Agressivo'][t.index] || t.name)} · ${t.monsterCount ?? '—'} monstros</option>`).join('')
      : '<option value="">Escolha uma caçada disponível</option>';
  }
  function fillCatalog() {
    const p = current(), list = selectedCatalog();
    if (p.goal==='bestiary' && !p.bestiaryConfigured && list.length) {
      p.bestiaryHunts=list.filter(h=>h.monsters?.length && h.monsters.every(m=>m.id)).map(h=>h.id);
      p.bestiaryConfigured=true;
    }
    for (const [id, chosen] of [['ahHunt',p.huntId],['ahAltHunt',p.altHuntId]]) {
      const placeholder = !list.some(h => h.id === chosen)
        ? `<option value="${esc(chosen || '')}" selected>${chosen ? `Caçada salva indisponível (${esc(chosen)})` : 'Escolha uma caçada'}</option>` : '';
      $(id).innerHTML = placeholder + list.map(h => `<option value="${esc(h.id)}" ${h.id === chosen ? 'selected' : ''}>${esc(h.name)}</option>`).join('');
    }
    $('ahCatalogCount').textContent = `${list.length} caçadas`; fillTiers('main'); fillTiers('alt');
    $('ahBestHunts').innerHTML = list.map(h => `<label><input type="checkbox" value="${esc(h.id)}" ${p.bestiaryHunts?.includes(h.id) ? 'checked' : ''}>${esc(h.name)} · ${h.monsters?.length || 0} monstro(s)</label>`).join('');
  }
  function optionsFor(id, chosen, optional) {
    const live = snap(id)?.name, list = rosters.get(id) || [], names = [...new Set([live, ...list.map(x => x.name), chosen].filter(Boolean))];
    return `${optional ? '<option value="">Sem alternância</option>' : ''}${names.map(name => {
      const char = list.find(x => x.name === name), level = char?.level ? ` · Lv ${char.level}` : '';
      return `<option value="${esc(name)}" ${name === chosen ? 'selected' : ''}>${esc(name + level)}</option>`;
    }).join('')}`;
  }
  function huntOptions(id, chosen) {
    const list=catalogs.get(id)||[];
    const missing=chosen&&!list.some(h=>h.id===chosen) ? `<option value="${esc(chosen)}" selected>Caçada salva indisponível (${esc(chosen)})</option>` : '';
    return '<option value="">Escolha a caçada</option>'+missing+list.map(h=>`<option value="${esc(h.id)}" ${h.id===chosen?'selected':''}>${esc(h.name)}</option>`).join('');
  }
  function tierOptions(id,huntId,chosen) {
    const tiers=(catalogs.get(id)||[]).find(h=>h.id===huntId)?.tiers||[];
    return tiers.map(t=>`<option value="${t.index}" ${t.index===chosen?'selected':''}>${esc(['Cauteloso','Ousado','Agressivo'][t.index]||t.name)}</option>`).join('')||'<option value="">Leia as caçadas</option>';
  }
  const actionOptions = chosen => [['pause','Pausar'],['train','Treinar online'],['rotate','Alternar personagem'],['wait','Aguardar stamina']]
    .map(([value,label])=>`<option value="${value}" ${chosen===value?'selected':''}>${label}</option>`).join('');
  const skillOptions = chosen => [['auto','Detectar pela arma'],['axe','Axe'],['sword','Sword'],['club','Club'],['distance','Distance'],['magic','Magic'],['shielding','Shielding'],['fist','Fist']]
    .map(([value,label])=>`<option value="${value}" ${chosen===value?'selected':''}>${label}</option>`).join('');
  function fillCharacters() {
    const p = current(); root.AutoHuntProfile.normalize(p);
    $('ahCharacters').innerHTML = idsOf(p).map(id => {
      const a = cfg.accounts.find(x => x.id === id), x = p.accountPlans[id];
      if (!x.primary) x.primary = snap(id)?.name || rosters.get(id)?.[0]?.name || '';
      p.characters[id] = { primary:x.primary, alternate:x.alternate };
      const attr=`data-account="${esc(id)}"`;
      return `<div class="auto-hunt-char-row"><strong>${esc(a?.name || id)}${p.mode==='party' ? id===p.leaderId?' · líder':' · seguidor':''}</strong>
        <label>Personagem principal<select ${attr} data-slot="primary">${optionsFor(id,x.primary,false)}</select></label>
        <label>Após 12 h<select ${attr} data-slot="afterStamina">${actionOptions(x.afterStamina)}</select></label>
        <label ${x.afterStamina!=='train'?'hidden':''}>Treino online<select ${attr} data-slot="trainingSkill">${skillOptions(x.trainingSkill)}</select></label>
        <label ${x.afterStamina!=='rotate'?'hidden':''}>Personagem alternativo<select ${attr} data-slot="alternate">${optionsFor(id,x.alternate,true)}</select></label>
        ${p.mode==='solo'?`<label>Caçada principal<select ${attr} data-slot="huntId">${huntOptions(id,x.huntId)}</select></label>
          <label>Intensidade<select ${attr} data-slot="tier">${tierOptions(id,x.huntId,x.tier)}</select></label>
          <label ${x.afterStamina!=='rotate'?'hidden':''}>Caçada alternativo<select ${attr} data-slot="altHuntId">${huntOptions(id,x.altHuntId)}</select></label>
          <label ${x.afterStamina!=='rotate'?'hidden':''}>Intensidade alternativo<select ${attr} data-slot="altTier">${tierOptions(id,x.altHuntId,x.altTier)}</select></label>`:''}</div>`;
    }).join('') || '<span class="hint">Escolha uma conta.</span>';
    $('ahCharacterCount').textContent = [...rosters.values()].reduce((n,x) => n+x.length,0) + ' personagens lidos';
  }
  function fill() {
    const p = root.AutoHuntProfile.normalize(current()); fillProfiles(); $('ahProfileName').value = p.name; $('ahMode').value = p.mode;
    $('ahAccounts').innerHTML = cfg.accounts.map(a=>`<label><input type="checkbox" value="${esc(a.id)}" ${p.selectedAccounts.includes(a.id)?'checked':''}>${esc(a.name)}</label>`).join('')||'<span class="hint">Conecte uma conta.</span>';
    $('ahLeader').innerHTML = cfg.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === p.leaderId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    $('ahLeader').hidden=p.mode!=='party'; document.querySelector('label[for="ahLeader"]').hidden=p.mode!=='party';
    $('ahFollowers').hidden = true; $('ahFollowersLabel').hidden = true;
    $('ahFollowers').innerHTML = cfg.accounts.filter(a => a.id !== p.leaderId).map(a => `<label><input type="checkbox" value="${esc(a.id)}" ${p.followers.includes(a.id) ? 'checked' : ''}>${esc(a.name)}</label>`).join('') || '<span class="hint">Adicione contas para formar party.</span>';
    for (const id of ['ahHunt','ahTier','ahAltHunt','ahAltTier','ahAfterStamina']) {
      const hide=p.mode==='solo'||id==='ahAfterStamina';
      $(id).hidden=hide; document.querySelector(`label[for="${id}"]`).hidden=hide;
    }
    fillCatalog(); fillCharacters(); $('ahAfterStamina').value = p.afterStamina;
    $('ahGoal').value = p.goal || 'normal'; $('ahBestRow').hidden = p.goal !== 'bestiary';
    $('ahTuneAttacks').checked = !!p.tuneAttacks;
    $('ahAutoDispatch').checked = p.autoDispatch !== false;
    $('ahTrainingRow').hidden = true; $('ahTrainingSkill').value = p.trainingSkill;
    $('ahNextAccountRow').hidden = true; render();
  }
  function render() { renderStatus(); }
  function queueCatalogRetry() {
    if (catalogRetryTimer) return;
    catalogRetryTimer = setTimeout(() => {
      catalogRetryTimer = null;
      if ($('autoHuntPanel') && !$('autoHuntPanel').hidden) void loadCatalog();
    }, 10000);
  }
  async function loadCatalog() {
    if (catalogLoading) return;
    catalogLoading = true;
    try {
      const p = current(), ids = p.mode==='solo'?idsOf(p):[p.leaderId], profileId = p.id;
      if (!ids.length) { message = 'Escolha uma conta'; fillCatalog(); render(); return; }
      message = 'Lendo caçadas…'; render();
      try { await Tools.ensureBridge?.(); if (Tools._db()?.bridge) await Tools.bridgeTick(); } catch {}
      let failed = false;
      for (const id of ids) {
        const out=await game(id,{type:'catalog'});
        if (!out.ok||!Array.isArray(out.hunts)) {
          failed = true;
          message=`${cfg.accounts.find(a=>a.id===id)?.name||id}: ${out.reason||'catálogo indisponível'}`;
          continue;
        }
        const hunts=out.hunts.filter(h=>h.id&&h.name&&h.tiers?.length);
        catalogs.set(id,hunts);
        if (!hunts.length) { failed = true; message = 'Catálogo vazio; aguardando leitura do jogo'; }
      }
      if (current().id!==profileId) { queueCatalogRetry(); return; }
      if (!failed) {
        message=`${ids.length} conta(s) · ${ids.reduce((n,id)=>n+(catalogs.get(id)?.length||0),0)} caçadas lidas`;
        if (catalogRetryTimer) { clearTimeout(catalogRetryTimer); catalogRetryTimer = null; }
      } else queueCatalogRetry();
      fillCatalog(); fillCharacters(); render(); save();
    } finally { catalogLoading = false; }
  }
  async function loadRosters() {
    const p = current(), ids = idsOf(p), profileId=p.id; message = 'Lendo personagens…'; render();
    try { await Tools.bridgeTick(); } catch {}
    let partial=0, failed=0;
    for (const id of ids) { const out = await game(id, { type: 'roster' }); if (!out.ok) { failed++; message = `${cfg.accounts.find(a=>a.id===id)?.name}: ${out.reason}`; continue; } rosters.set(id, out.characters); if(out.partial) partial++; }
    if (current().id!==profileId) return;
    if (!failed) message=partial ? `Personagens conectados lidos; lista completa pendente em ${partial} conta(s)` : `${ids.length} conta(s) com personagens lidos`;
    fillCharacters(); render();
  }
  function validate(p) {
    const ids = idsOf(p);
    if (!p.leaderId || !cfg.accounts.some(a => a.id === p.leaderId)) return 'Escolha uma conta líder conectada';
    if (p.mode === 'party' && ids.length < 2) return 'A party precisa de pelo menos duas contas';
    if (new Set(ids).size !== ids.length) return 'Uma conta foi escolhida duas vezes';
    for (const id of ids) if ([...runs.values()].some(r => r.profileId !== p.id && r.ids.includes(id))) return `Conta ${cfg.accounts.find(a=>a.id===id)?.name || id} já está em outro Auto Hunt`;
    const list = catalogs.get(p.leaderId) || [];
    if (!list.find(h => h.id === p.huntId)?.tiers?.some(t => t.index === p.tier)) return 'Escolha caçada e intensidade válidas';
    if (p.goal === 'bestiary') {
      if (!p.bestiaryHunts?.length) return 'Escolha as caçadas do bestiário';
      for (const huntId of p.bestiaryHunts) {
        const h = list.find(x=>x.id===huntId);
        if (!h?.monsters?.length || h.monsters.some(m=>!m.id)) return `Monstros de ${h?.name || huntId} não foram identificados no catálogo`;
        if (!h.tiers?.some(t=>t.index===p.tier)) return `Intensidade indisponível em ${h.name}`;
      }
    }
    const levelIssue = (id, name, huntId, tier) => {
      const hunt=list.find(h=>h.id===huntId), stage=hunt?.tiers?.find(t=>t.index===tier);
      const required=Math.max(Number(hunt?.minimumLevel)||0,Number(stage?.minimumLevel)||0);
      const level=rosters.get(id)?.find(c=>c.name===name)?.level ?? (snap(id)?.name===name?snap(id)?.level:null);
      return required && level!=null && level<required ? `${name} é Lv ${level}; ${hunt.name} exige Lv ${required}` : null;
    };
    for (const id of ids) {
      const x = p.characters?.[id], s = snap(id);
      if (!x?.primary || !s?.logged || !s.name) return 'Aguarde a leitura dos personagens conectados';
      if (x.primary !== s.name) return `Abra ${x.primary} na conta ${cfg.accounts.find(a=>a.id===id)?.name || id} antes de iniciar`;
      if (s.dead || s.health === 0 || !Number.isFinite(s.staminaMs)) return 'Personagem sem vida ou stamina não lida';
      const known = rosters.get(id);
      if (known && !known.some(c => c.name === x.primary)) return `${x.primary} não pertence à conta escolhida`;
      const issue=levelIssue(id,x.primary,p.huntId,p.tier); if (issue) return issue;
    }
    if (new Set(ids.map(id => norm(p.characters[id].primary))).size !== ids.length) return 'Personagens repetidos';
    if (p.afterStamina === 'rotate' || (p.mode==='party' && ids.some(id=>p.accountPlans?.[id]?.afterStamina==='rotate'))) {
      if (!list.find(h => h.id === p.altHuntId)?.tiers?.some(t => t.index === p.altTier)) return 'Escolha a caçada dos alternativos';
      for (const id of ids) {
        const x = p.characters[id], roster = rosters.get(id);
        if (!x.alternate || x.alternate === x.primary || !roster?.some(c => c.name === x.alternate))
          return `Leia e escolha um personagem alternativo da conta ${cfg.accounts.find(a=>a.id===id)?.name || id}`;
        const issue=levelIssue(id,x.alternate,p.altHuntId,p.altTier); if (issue) return issue;
      }
      if (new Set(ids.map(id => norm(p.characters[id].alternate))).size !== ids.length) return 'Alternativos repetidos';
    }
    const snaps = ids.map(snap), sameHunt = snaps.every(s => s.hunt?.id === p.huntId && s.staminaDraining === true);
    if (!sameHunt && snaps.some(s => s.hunt || s.staminaDraining)) return 'Encerre outras caçadas antes de iniciar';
    return null;
  }
  function begin(resume = false) {
    if (!Lic.can('autohunt')) {
      if (resume) return;
      message = 'Auto Hunt disponível no Gold'; render();
      void Lic.upsell('Auto Hunt', 'gold'); return;
    }
    const p = current(); if (!resume && profileRuns(p).length===root.AutoHuntProfile.specs(p).length) return;
    const specs=root.AutoHuntProfile.specs(p);
    if (!resume) for (const spec of specs) delete attention()[spec.id];
    if (!specs.length) { message='Escolha pelo menos uma conta'; render(); return; }
    for (const spec of specs) {
    if (runs.has(spec.id) || (resume && attention()[spec.id] &&
      (!attention()[spec.id].retry || Date.now()<attention()[spec.id].retryAt))) continue;
      const problem=resume ? null : validate(effective(p,spec));
      if (problem) { message=`${cfg.accounts.find(a=>a.id===spec.leaderId)?.name||spec.leaderId}: ${problem}`; render(); return; }
      if (!spec.ids.length || !spec.huntId || spec.ids.some(id => !cfg.accounts.some(a => a.id === id) || !effective(p,spec).characters?.[id]?.primary)) return;
    }
    let created=0;
    for (const spec of specs) {
      if (runs.has(spec.id) || (resume && attention()[spec.id] &&
        (!attention()[spec.id].retry || Date.now()<attention()[spec.id].retryAt))) continue;
    const config=effective(p,spec), ids=spec.ids, names=new Map(ids.map(id=>[id,config.characters[id].primary]));
    const already=ids.every(id=>snap(id)?.hunt?.id===spec.huntId&&snap(id)?.staminaDraining);
    const engine=root.createAutoHuntEngine({huntId:spec.huntId,tier:spec.tier,partySize:ids.length}); engine.start();
    const r = { id:spec.id, profileId:p.id, ids, leaderId:spec.leaderId, followers:ids.slice(1), names, huntId:spec.huntId,
      huntName:(catalogs.get(spec.leaderId)||[]).find(h=>h.id===spec.huntId)?.name || spec.huntId, tier:spec.tier,
      engine, report:root.createAutoHuntReport(), reportSavedAt:0, started:already, seenActive:already,
      adopting:already, lastStartAt:already ? Date.now() : 0, lastReportAt:null,
      inviteAt:new Map(), inviteTries:new Map(), following:new Set(), followSentAt:new Map(),
      rateioRequestedAt:0,
      switching:null,
      afterStamina:spec.afterStamina, trainingSkill:spec.trainingSkill, goal:p.goal||'normal',
      bestiaryHunts:(p.bestiaryHunts||[]).slice(), tuneAttacks:!!p.tuneAttacks, autoDispatch:p.autoDispatch!==false,
      bestCheckedStartAt:null, bestSelected:already, bestTargets:new Map(), bestCheckAt:0, bestLeaveAt:0,
      attackKey:null, attackDone:new Set(), attackPending:new Map(),
      statusTimeouts:new Set(), inventoryWarning:new Map(), dispatchRuns:new Map(), cityDispatchRuns:new Map(), membership:new Map(),
      trainingStopAt:new Map(), trainingStopSince:new Map(), trainingStopAlerted:new Set(),
      reconnectSince:0, reconnectAt:new Map(), reconnectNavigateAt:new Map(), message:'Preparando caçada…' };
    for (const id of ids) if (snap(id)) r.report.record(personKey(id,names.get(id)), snap(id));
    r.report.event(null, already ? 'Auto Hunt assumiu caçada em andamento' : 'Auto Hunt iniciado', 'start');
    runs.set(r.id,r); created++; root.__mhMobileAutoHuntState?.(true); say(r,already ? 'Acompanhando caçada em andamento…' : 'Preparando caçada…');
    }
    if (!created) return;
    cfg.autoHuntEnabledProfiles = [...new Set([...enabledProfiles(),p.id])];
    telemetry(resume?'resumed':'started','running',profileRuns(p)[0],resume?'auto':'manual');
    for (const run of profileRuns(p)) diagnosticSnapshot(run,resume?'resumed':'started');
    fillProfiles(); save(); tick();
  }
  async function recover(r,id) {
    const now=Date.now(), name=r.names.get(id), pane=panes.get(id), wv=pane?.wv;
    if (!r.reconnectSince) {
      r.reconnectSince=now;
      r.report.event(personKey(id,name),`${name}: desconectado; Auto Hunt permanece ligado`,'warning');
      telemetry('account-lost','recovering',r,'connection');
    }
    if (!r.reconnectNotified && now-r.reconnectSince>=120000 && typeof Chars!=='undefined') {
      r.reconnectNotified=true;
      Chars.pushAlert(null,'autohunt',`Auto Hunt aguarda reconexão de ${name} há 2 minutos`,true);
      telemetry('attention','recovering',r,'connection');
    }
    if (!wv || !pane.domReady) { say(r,`${name}: aguardando abertura da conta`); return; }
    let url;
    try { url=new URL(wv.getURL()); } catch { say(r,`${name}: aguardando página do jogo`); return; }
    if (url.protocol!=='https:' || url.hostname!=='huntera.com.br') {
      say(r,`${name}: aguardando Huntera`); return;
    }
    if (url.pathname==='/characters') {
      if (now-(r.reconnectAt.get(id)||0)<3000) { say(r,`${name}: reconectando…`); return; }
      r.reconnectAt.set(id,now);
      const confirm=await game(id,{type:'character-confirm',name});
      if (confirm.sent) { say(r,`${name}: confirmando entrada…`); return; }
      const play=await game(id,{type:'character-play',name});
      if (play.sent) { say(r,`${name}: entrando no jogo…`); return; }
      const select=await game(id,{type:'character-select',name});
      say(r,select.sent?`${name}: personagem selecionado…`:`${name}: ${select.reason||'aguardando seleção'}`);
      return;
    }
    if (url.pathname.startsWith('/game')) {
      if (now-r.reconnectSince<60000) { say(r,`${name}: aguardando reconexão do jogo…`); return; }
      if (now-(r.reconnectNavigateAt.get(id)||0)<90000) return;
      r.reconnectNavigateAt.set(id,now);
      try { await wv.loadURL('https://huntera.com.br/characters'); }
      catch { say(r,`${name}: nova tentativa de abrir personagens em breve`); return; }
      say(r,`${name}: abrindo seleção de personagens para reconectar…`);
      return;
    }
    say(r,`${name}: aguardando login no Huntera…`);
  }
  function activeParty(r, statuses) {
    if (statuses.some(s => !s.inHunt || s.huntId !== r.huntId)) return false;
    const leader = statuses[0], party = leader.party;
    if (!r.followers.length) return !party || party.members.length === 1;
    if (!party || party.leaderId !== leader.playerId) return false;
    const expected = statuses.map(s=>norm(s.character)).sort(), actual = party.members.map(m=>norm(m.name)).sort();
    return expected.length === actual.length && actual.every((n,i)=>n===expected[i]) && statuses.slice(1).every(s=>s.party?.leaderId===leader.playerId);
  }
  async function accept(r, statuses, snaps) {
    const leader=statuses[0].character;
    for (let i=0;i<r.followers.length;i++) {
      if (snaps[i+1].hunt) continue;
      const s=statuses[i+1], t=s.teamInvite, f=s.leaderInvite;
      if (!((t?.canAnswer && norm(t.leaderName)===norm(leader) && t.huntId===r.huntId) ||
            (norm(f?.leaderName)===norm(leader) && f?.huntId===r.huntId))) continue;
      const out=await game(r.followers[i],{type:'hunt-accept',leaderName:leader,huntId:r.huntId});
      if (!out.ok) { stop(r,`Pausado: ${out.reason}`); return false; }
      say(r,`Convite da caçada aceito por ${s.character}`);
    }
    return true;
  }
  async function stamina(r, snaps, statuses) {
    const low=r.ids.filter((_,i)=>snaps[i].staminaMs<r.engine.settings.minimum*60000);
    if (!low.length) return false;
    const p=profiles().find(x=>x.id===r.profileId);
    const actions=low.map(id=>p?.accountPlans?.[id]?.afterStamina||r.afterStamina);
    const action=actions.every(x=>x==='rotate')?'rotate':actions.includes('train')?'train':actions.includes('wait')?'wait':'pause';
    if (action==='wait') { say(r,'Aguardando recuperação da stamina'); return true; }
    if (action==='pause') { stop(r,'Pausado: stamina insuficiente'); return true; }
    if (snaps.some(s=>s.hunt||s.staminaDraining)) { say(r,'Aguardando saída da caçada'); return true; }
    if (action==='train') {
      if (r.trainingConfirmed && r.trainingIds?.every(id=>statuses[r.ids.indexOf(id)].training)) {
        say(r,'Treinando online; Auto Hunt permanece ligado'); return true;
      }
      if (r.trainingConfirmed) { r.trainingAt=0; r.trainingIds=null; r.trainingConfirmed=false; }
      if (!r.trainingAt) {
        if (low.some(id=>!statuses[r.ids.indexOf(id)].inCity)) { say(r,'Aguardando cidade para treino'); return true; }
        for (const id of low) {
          const skill=p?.accountPlans?.[id]?.trainingSkill||r.trainingSkill;
          const out=await game(id,{type:'start-training',character:r.names.get(id),skill});
          if (!out.ok) { stop(r,`Pausado: ${out.reason}`); return true; }
          r.report.event(personKey(id,r.names.get(id)),`${r.names.get(id)}: treino online solicitado (${out.skill||skill})`,'training');
        }
        r.trainingAt=Date.now(); r.trainingIds=low;
      }
      if (r.trainingIds.every(id=>statuses[r.ids.indexOf(id)].training)) {
        r.trainingConfirmed=true;
        telemetry('training','waiting',r,'stamina');
        say(r,'Treinando online; Auto Hunt permanece ligado');
      }
      else if (Date.now()-r.trainingAt>30000) stop(r,'Pausado: treino não confirmado');
      else say(r,'Aguardando confirmação do treino');
      return true;
    }
    if (action==='rotate') {
      const next=1-r.stage;
      const target=id=>p?.accountPlans?.[id]?.[next?'alternate':'primary'];
      if (!p || r.ids.some(id=>!target(id))) { stop(r,'Pausado: alternativos incompletos'); return true; }
      r.exhausted ||= new Map();
      for (const id of low) r.exhausted.set(`${id}:${r.names.get(id)}`,Date.now());
      if (r.ids.some(id=>Date.now()-(r.exhausted.get(`${id}:${target(id)}`)||0)<3600000)) {
        say(r,'Aguardando recuperação da stamina dos personagens; tentará alternar novamente'); return true;
      }
      r.switching={ stage:next, startedAt:Date.now(), steps:new Map(r.ids.map(id=>[id,'navigate'])) };
      r.report.event(null,`Alternando para ${next?'alternativos':'principais'}`,'switch');
      say(r,'Alternando personagens…'); return true;
    }
    return false;
  }
  async function switchCharacters(r) {
    const p=profiles().find(x=>x.id===r.profileId), sw=r.switching;
    if (!p || !sw) return false;
    if (Date.now()-sw.startedAt>120000) { stop(r,'Pausado: troca de personagem não confirmada em 2 minutos'); return true; }
    for (const id of r.ids) {
      const target=p.accountPlans[id][sw.stage?'alternate':'primary'], step=sw.steps.get(id), pane=panes.get(id), url=pane?.wv?.getURL()||'';
      if (step==='navigate') {
        if (!pane?.wv || !pane.domReady) { say(r,'Aguardando conta para trocar personagem'); return true; }
        if (new URL(url).pathname!=='/characters') { await pane.wv.loadURL('https://huntera.com.br/characters'); say(r,`Abrindo personagens: ${target}`); return true; }
        sw.steps.set(id,'select');
      }
      if (sw.steps.get(id)==='select') {
        const out=await game(id,{type:'character-select',name:target});
        if (!out.ok) { say(r,`Aguardando seleção de ${target}: ${out.reason}`); return true; }
        sw.steps.set(id,'play'); say(r,`Selecionado ${target}`); return true;
      }
      if (sw.steps.get(id)==='play') {
        const out=await game(id,{type:'character-play',name:target});
        if (!out.ok) { say(r,`Aguardando entrada de ${target}: ${out.reason}`); return true; }
        sw.steps.set(id,'verify'); say(r,`Entrando com ${target}`); return true;
      }
      if (sw.steps.get(id)==='verify') {
        if (snap(id)?.name===target && snap(id)?.logged) sw.steps.set(id,'done');
        else {
          if (new URL(url).pathname==='/characters') {
            const confirmation=await game(id,{type:'character-confirm',name:target});
            if (confirmation.sent) { say(r,`Confirmando entrada de ${target}`); return true; }
          }
          say(r,`Aguardando ${target} entrar no jogo`); return true;
        }
      }
    }
    if (r.ids.some(id=>sw.steps.get(id)!=='done')) return true;
    r.stage=sw.stage; r.switching=null; r.names=new Map(r.ids.map(id=>[id,p.accountPlans[id][r.stage?'alternate':'primary']]));
    const plan=p.accountPlans[r.leaderId];
    r.huntId=r.stage?(p.mode==='solo'?plan.altHuntId:p.altHuntId):(p.mode==='solo'?plan.huntId:p.huntId);
    r.tier=r.stage?(p.mode==='solo'?plan.altTier:p.altTier):(p.mode==='solo'?plan.tier:p.tier);
    r.huntName=(catalogs.get(r.leaderId)||[]).find(h=>h.id===r.huntId)?.name||r.huntId;
    r.engine.stop('Troca de personagem'); r.engine=root.createAutoHuntEngine({huntId:r.huntId,tier:r.tier,partySize:r.ids.length}); r.engine.start();
    r.started=false; r.seenActive=false; r.adopting=false; r.lastStartAt=0; r.inviteAt.clear(); r.inviteTries.clear(); r.following.clear(); r.dispatchRuns.clear(); r.cityDispatchRuns.clear();
    r.bestSelected=false; r.bestCheckedStartAt=null; r.bestTargets.clear(); r.bestCheckAt=0;
    r.bestLeaveAt=0; r.attackKey=null; r.attackDone.clear(); r.attackPending.clear();
    r.justSwitched=true;
    for (const id of r.ids) r.report.record(personKey(id,r.names.get(id)),snap(id));
    say(r,`${r.huntName}: personagens alternados`); return true;
  }
  async function readBestiary(r) {
    let list=catalogs.get(r.leaderId)||[];
    if (r.bestiaryHunts.some(huntId => list.find(h=>h.id===huntId)?.monsters?.some(m=>!Number.isFinite(Number(m.req))||Number(m.req)<=0))) {
      const refreshed=await game(r.leaderId,{type:'catalog'});
      if (refreshed.ok && Array.isArray(refreshed.hunts)) {
        catalogs.set(r.leaderId,refreshed.hunts.filter(h=>h.id&&h.name&&h.tiers?.length));
        list=catalogs.get(r.leaderId);
      }
      if (r.bestiaryHunts.some(huntId => list.find(h=>h.id===huntId)?.monsters?.some(m=>!Number.isFinite(Number(m.req))||Number(m.req)<=0)))
        return {error:'Aguardando catálogo do bestiário'};
    }
    const progress=[];
    for (const id of r.ids) {
      const out=await game(id,{type:'bestiary'});
      if (!out.ok || out.character!==r.names.get(id)) return {error:out.reason||'bestiário do personagem mudou'};
      progress.push(out);
    }
    const eligible=list.filter(h=>{
      const req=Math.max(Number(h.minimumLevel)||0,Number(h.tiers?.find(t=>t.index===r.tier)?.minimumLevel)||0);
      return r.ids.every(id=>{
        const name=r.names.get(id), level=rosters.get(id)?.find(c=>c.name===name)?.level ?? (snap(id)?.name===name?snap(id)?.level:null);
        return level==null || level>=req;
      });
    });
    return root.AutoHuntPlanner.chooseBestiaryHunt(r.bestiaryHunts,eligible,progress,r.huntId,r.bestTargets);
  }
  async function selectBestiary(r) {
    const choice=await readBestiary(r);
    if (choice.error) {
      if (choice.error==='Aguardando catálogo do bestiário') say(r,choice.error);
      else stop(r,`Pausado: ${choice.error}`);
      return false;
    }
    if (choice.complete) { stop(r,'Bestiário concluído nas caçadas escolhidas'); return false; }
    r.bestSummary=`${choice.hunt.name}: ${choice.left.length} meta(s) pendente(s) · `+
      choice.left.slice(0,4).map(x=>`${x.character} · ${x.monster} (fase ${x.phase}) ${fmt(x.kills)}/${fmt(x.target)}`).join(' · ');
    if (choice.hunt.id!==r.huntId) {
      r.report.event(null,`Bestiário: ${r.huntName} concluída; próxima caçada ${choice.hunt.name}`,'bestiary');
      r.huntId=choice.hunt.id; r.huntName=choice.hunt.name;
      r.engine.stop('Troca de caçada'); r.engine=root.createAutoHuntEngine({huntId:r.huntId,tier:r.tier,partySize:r.ids.length}); r.engine.start();
      r.started=false; r.seenActive=false; r.adopting=false; r.attackKey=null; r.attackDone.clear(); r.attackPending.clear();
    }
    r.bestSelected=true; r.bestCheckedStartAt=r.lastStartAt;
    return true;
  }
  function weaknessScores(hunt) {
    const elements={fisico:'physical',fogo:'fire',terra:'earth',energia:'energy',gelo:'ice',sagrado:'holy',morte:'death'};
    const monsters=hunt?.monsters||[], scores={};
    for (const [local,gameKey] of Object.entries(elements))
      scores[local]=monsters.length ? monsters.reduce((sum,m)=>sum+100-(Number(m.elements?.[gameKey])||0),0)/monsters.length : 100;
    return scores;
  }
  async function prepareAttacks(r) {
    if (!r.tuneAttacks) return true;
    const key=`${r.huntId}:${r.ids.map(id=>r.names.get(id)).join('|')}`;
    if (r.attackKey!==key) { r.attackKey=key; r.attackDone.clear(); r.attackPending.clear(); }
    let hunt=(catalogs.get(r.leaderId)||[]).find(h=>h.id===r.huntId);
    if (persistentRecovery && !hunt?.monsters?.length && Date.now()-(r.catalogRetryAt||0)>=5000) {
      r.catalogRetryAt=Date.now();
      const out=await game(r.leaderId,{type:'catalog'});
      if (out.ok && Array.isArray(out.hunts)) {
        catalogs.set(r.leaderId,out.hunts.filter(h=>h.id&&h.name&&h.tiers?.length));
        hunt=(catalogs.get(r.leaderId)||[]).find(h=>h.id===r.huntId);
        if (hunt?.name) r.huntName=hunt.name;
      }
    }
    const db=typeof Tools!=='undefined' ? Tools._db()?.spells : null;
    if (!hunt?.monsters?.length || !db) {
      if (persistentRecovery) say(r,'Aguardando fraquezas dos monstros e lista de magias do jogo…');
      else stop(r,'Pausado: fraquezas ou lista de magias indisponíveis');
      return false;
    }
    const scores=weaknessScores(hunt);
    for (const id of r.ids) {
      if (r.attackDone.has(id)) continue;
      const out=await game(id,{type:'attack-snapshot'});
      if (!out.ok || out.character!==r.names.get(id)) { stop(r,`Pausado: ${out.reason||'barra de ações mudou'}`); return false; }
      const pending=r.attackPending.get(id);
      if (pending) {
        if (pending.changes.every(x=>out.slots[x.slot]?.[x.kind==='spell'?'spellId':'runeId']===x.to)) {
          r.attackPending.delete(id); r.attackDone.add(id); continue;
        }
        if (Date.now()-pending.at>20000) { stop(r,'Pausado: ajuste dos ataques não foi confirmado pelo jogo'); return false; }
        say(r,`Aguardando confirmação dos ataques de ${out.character}`); return false;
      }
      const voc=typeof Chars!=='undefined' ? Chars.vocCode(out.vocation||'') : null;
      const plan=root.AutoHuntPlanner.planAttacks(out.slots,db,scores,{
        vocation:voc,level:Number(out.level)||0,magicLevel:Number(out.magicLevel)||0,
        knownSpells:out.knownSpells||[],availableRunes:out.availableRunes||[]
      });
      if (!plan.eligible.length) { stop(r,`Pausado: ${out.character} precisa de ataque configurado após o slot 6`); return false; }
      if (!plan.changes.length) { r.attackDone.add(id); continue; }
      const changed=await game(id,{type:'attack-tune',character:out.character,changes:plan.changes});
      if (!changed.ok || changed.sent!==plan.changes.length) { stop(r,`Pausado: ${changed.reason||'ajuste de ataques falhou'}`); return false; }
      r.attackPending.set(id,{changes:plan.changes,at:Date.now()});
      r.report.event(personKey(id,out.character),`${out.character}: ${plan.changes.length} ataque(s) ajustado(s) para ${r.huntName}`,'spells');
      say(r,`Ajustando ataques de ${out.character}`); return false;
    }
    return true;
  }
  async function handleDispatch(r, snaps, statuses) {
    if (!r.autoDispatch) return false;
    for (let i=0;i<r.ids.length;i++) {
      const id=r.ids[i], current=snaps[i], status=statuses[i], control=status.dispatchControl;
      if (!r.started || current.hunt?.id!==r.huntId || current.staminaDraining!==true || !control) continue;
      const now=Date.now(), interval=(control.premium===true?32:62)*60000;
      let d=r.dispatchRuns.get(id);
      if (!d) { d={nextAt:now,phase:null,at:0,selected:[],warning:null}; r.dispatchRuns.set(id,d); }
      const key=personKey(id,r.names.get(id));
      const defer=(reason,minutes=5)=>{
        d.phase=null; d.selected=[]; d.nextAt=Date.now()+minutes*60000;
        if (d.warning!==reason) {
          d.warning=reason; r.report.event(key,`${r.names.get(id)}: despacho adiado (${reason})`,'warning');
          telemetry('dispatch-deferred','waiting',r,reasonCode(reason),0,
            {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
        }
      };
      if (d.phase==='verify') {
        if (control.cooldownEndsAt>now) {
          d.phase=null; d.selected=[]; d.nextAt=now+interval; d.warning=null;
          r.report.event(key,`${r.names.get(id)}: jogo aceitou o despacho; próxima tentativa em ${control.premium===true?32:62} min`,'dispatch');
          telemetry('dispatch-accepted','running',r,'confirmed',0,
            {character:diagnosticCharacter(r,id,now,r.report.view())});
        } else if (now-d.at>20000) defer('o jogo não confirmou o despacho',control.premium===true?32:62);
        return true;
      }
      if (d.phase && now-d.at>30000) { defer('a confirmação dos itens demorou'); return true; }
      if (!d.phase && now<d.nextAt) continue;
      if (!control.reachable || control.cooldownEndsAt>now || control.previewEndsAt>now ||
          (!d.phase && control.promptOpen)) { defer('o jogo ainda não permite despachar'); return true; }
      if (!d.phase) {
        const out=await game(id,{type:'dispatch-select',character:r.names.get(id)});
        if (!out.ok) { defer(out.reason||'lista indisponível'); return true; }
        if (out.empty) {
          d.nextAt=now+5*60000;
          if (d.warning!=='nenhum item elegível') {
            d.warning='nenhum item elegível';
            r.report.event(key,`${r.names.get(id)}: nenhum item elegível para despacho; nova leitura em 5 min`,'info');
          }
          return true;
        }
        d.warning=null;
        d.selected=out.selected; d.phase='open'; d.at=Date.now();
        say(r,`${r.names.get(id)}: preparando despacho do loot`); return true;
      }
      if (d.phase==='open') {
        const out=await game(id,{type:'dispatch-open',character:r.names.get(id),selected:d.selected});
        if (!out.ok) { defer(out.reason||'janela indisponível'); return true; }
        d.phase='confirm'; d.at=Date.now(); return true;
      }
      if (d.phase==='confirm') {
        const out=await game(id,{type:'dispatch-confirm',character:r.names.get(id),selected:d.selected});
        if (!out.ok) {
          await game(id,{type:'dispatch-cancel',character:r.names.get(id)});
          defer(out.reason||'confirmação indisponível'); return true;
        }
        d.phase='verify'; d.at=Date.now();
        r.report.event(key,`${r.names.get(id)}: despacho do loot solicitado ao jogo`,'dispatch');
        telemetry('dispatch-request','running',r,'requested',0,
          {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
        return true;
      }
    }
    return false;
  }
  async function handleCityCapacity(r, statuses) {
    for (let i=0;i<r.ids.length;i++) {
      const id=r.ids[i], status=statuses[i], cap=status.capacity, now=Date.now();
      const key=personKey(id,r.names.get(id));
      if (!cap || !Number.isFinite(cap.ratio)) {
        if (status.huntReport?.reason==='capacity') {
          say(r,`${r.names.get(id)}: capacidade indisponível; aguardando leitura para liberar espaço`);
          return true;
        }
        continue;
      }
      let d=r.cityDispatchRuns.get(id);
      if (cap.ratio<=0.9) {
        if (d?.phase) {
          r.report.event(key,`${r.names.get(id)}: capacidade liberada (${Math.round(cap.ratio*100)}% ocupada)`,'dispatch');
          telemetry('dispatch-accepted','waiting',r,'city_capacity',0,
            {character:diagnosticCharacter(r,id,now,r.report.view())});
        }
        r.cityDispatchRuns.delete(id);
        continue;
      }
      if (!d) { d={phase:null,mode:'dispatch',at:0,nextAt:0,beforeUsed:cap.used,selected:[],warning:null}; r.cityDispatchRuns.set(id,d); }
      const warn=reason=>{
        if (d.warning!==reason) {
          d.warning=reason;
          r.report.event(key,`${r.names.get(id)}: capacidade ${Math.round(cap.ratio*100)}%; ${reason}`,'warning');
          telemetry('dispatch-deferred','waiting',r,'city_capacity',0,
            {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
          if (typeof Chars!=='undefined') Chars.pushAlert(null,'autohunt',
            `Auto Hunt: ${r.names.get(id)} precisa liberar capacidade. ${reason}`,true);
        }
        say(r,`${r.names.get(id)}: ${reason}`);
      };
      const defer=reason=>{ d.phase=null; d.nextAt=Date.now()+5*60000; warn(reason); };
      if (!r.autoDispatch) { warn('despacho automático desativado'); return true; }
      if (!status.inCity || status.inHunt) { warn('aguardando chegar à cidade para liberar capacidade'); return true; }
      if (d.phase==='verify') {
        if (cap.used<d.beforeUsed) {
          r.report.event(key,`${r.names.get(id)}: ${d.mode==='depot'?'transferência ao depot':'despacho'} confirmado pela redução do peso`,'dispatch');
          telemetry('dispatch-accepted','waiting',r,d.mode==='depot'?'depot_fallback':'city_capacity',0,
            {character:diagnosticCharacter(r,id,now,r.report.view())});
          d.phase=null; d.nextAt=now; d.warning=null;
          if (cap.ratio>0.9) { say(r,`${r.names.get(id)}: liberando mais capacidade`); return true; }
          continue;
        }
        if (now-d.at<=20000) { say(r,`${r.names.get(id)}: aguardando confirmação do ${d.mode==='depot'?'depot':'despacho'}`); return true; }
        if (d.mode==='dispatch') {
          await game(id,{type:'dispatch-cancel',character:r.names.get(id)});
          d.mode='depot'; d.phase=null; d.nextAt=now;
        }
        else defer('transferência ao depot não foi confirmada pelo jogo');
        return true;
      }
      if (now<d.nextAt) { say(r,`${r.names.get(id)}: capacidade alta; nova tentativa de liberação programada`); return true; }
      if (d.mode==='depot') {
        const out=await game(id,{type:'city-depot-transfer',character:r.names.get(id)});
        if (!out.ok || out.empty) { defer(out.reason||'nenhum item marcado pode ser depositado'); return true; }
        if (out.pending) {
          if (d.phase!=='opening') { d.phase='opening'; d.at=now; }
          if (now-d.at>20000) defer('o depot não abriu em 20 segundos');
          else say(r,`${r.names.get(id)}: abrindo depot`);
          return true;
        }
        d.beforeUsed=cap.used; d.phase='verify'; d.at=Date.now();
        r.report.event(key,`${r.names.get(id)}: transferência do item ${out.itemId} ao depot solicitada${out.route==='sell'?' (rota de venda, fallback sem venda)':''}`,'dispatch');
        telemetry('dispatch-request','waiting',r,'depot_fallback',0,
          {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
        say(r,`${r.names.get(id)}: transferindo loot ao depot`); return true;
      }
      if (!d.phase) {
        const out=await game(id,{type:'dispatch-select',city:true,character:r.names.get(id)});
        if (!out.ok || out.empty) { d.mode='depot'; d.nextAt=now; say(r,`${r.names.get(id)}: despacho indisponível; tentando depot`); return true; }
        d.selected=out.selected; d.phase='open'; d.at=now;
        say(r,`${r.names.get(id)}: preparando despacho na cidade`); return true;
      }
      if (d.phase==='open') {
        const out=await game(id,{type:'dispatch-open',city:true,character:r.names.get(id),selected:d.selected});
        if (!out.ok) { d.mode='depot'; d.phase=null; say(r,`${r.names.get(id)}: tentando depot após falha do despacho`); return true; }
        d.phase='confirm'; d.at=Date.now(); return true;
      }
      if (d.phase==='confirm') {
        const out=await game(id,{type:'dispatch-confirm',city:true,character:r.names.get(id),selected:d.selected});
        if (!out.ok) {
          await game(id,{type:'dispatch-cancel',character:r.names.get(id)});
          d.mode='depot'; d.phase=null; say(r,`${r.names.get(id)}: tentando depot após falha da confirmação`); return true;
        }
        d.beforeUsed=cap.used; d.phase='verify'; d.at=Date.now();
        r.report.event(key,`${r.names.get(id)}: despacho na cidade solicitado ao jogo`,'dispatch');
        telemetry('dispatch-request','waiting',r,'city_capacity',0,
          {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
        say(r,`${r.names.get(id)}: aguardando despacho do loot`); return true;
      }
    }
    return false;
  }
  async function runOne(r) {
    if (!runs.has(r.id)) return;
    try {
      if (!Lic.can('autohunt')) { stop(r,'Pausado: plano Gold indisponível'); return; }
      if (r.ids.some(id=>!cfg.accounts.some(a=>a.id===id))) { stop(r,'Pausado: conta removida'); return; }
      for (const id of r.ids) {
        const reward=await game(id,{type:'daily-reward'});
        if (reward?.present) {
          if (reward.sent) r.report.event(personKey(id,r.names.get(id)),`${r.names.get(id)}: recompensa diária, ação ${reward.sent==='recommended'?'item recomendado selecionado':'coleta solicitada'}`,'reward');
          say(r,`${r.names.get(id)}: ${reward.reason||'processando recompensa diária'}`); return;
        }
      }
      if (r.switching) { await switchCharacters(r); return; }
      const snaps=r.ids.map(snap);
      if (snaps.some(s=>!s)) {
        if (persistentRecovery) await recover(r,r.ids[snaps.findIndex(s=>!s)]);
        else say(r,'Aguardando leitura das contas…');
        return;
      }
      for (let i=0;i<snaps.length;i++) {
        const s=snaps[i]; if (!s.logged) {
          if (persistentRecovery) await recover(r,r.ids[i]);
          else stop(r,'Pausado: conta desconectada');
          return;
        }
        if (s.dead||s.health===0) { stop(r,'Pausado: morte'); return; }
        if (s.name!==r.names.get(r.ids[i])) { stop(r,'Pausado: personagem alterado'); return; }
        if (s.hunt&&s.hunt.id!==r.huntId) { stop(r,'Pausado: outra caçada ativa'); return; }
      }
      const statuses=await Promise.all(r.ids.map(id=>game(id,{type:'status'})));
      if (!runs.has(r.id)) return;
      for (let i=0;i<statuses.length;i++) {
        const s=statuses[i], id=r.ids[i];
        if (s.transient) {
          if (s.timedOut && !r.statusTimeouts.has(id)) {
            r.statusTimeouts.add(id);
            r.report.event(personKey(id,r.names.get(id)),`${r.names.get(id)}: leitura do jogo sem resposta; Auto Hunt aguardando nova tentativa`,'warning');
          }
          say(r,`${r.huntName}: ${s.reason}; nova tentativa em breve`); return;
        }
        if (!s.ok||s.character!==r.names.get(id)) {
          if (persistentRecovery && (!s.ok && /desconectado|bridge indisponível|conta não está aberta/i.test(s.reason||'')))
            await recover(r,id);
          else stop(r,`Pausado: ${s.reason||'estado da conta mudou'}`);
          return;
        }
        r.membership.set(id,s.premium);
        r.report.setMembership(personKey(id,r.names.get(id)),s.premium);
        if (r.statusTimeouts.delete(id))
          r.report.event(personKey(id,r.names.get(id)),`${r.names.get(id)}: leitura do jogo restabelecida`,'info');
        if (s.warning || (s.partyConfirm && (id!==r.leaderId || !r.followers.length))) {
          stop(r,'Pausado: confirmação do jogo requer atenção'); return;
        }
        r.report.setRoutes(personKey(id,r.names.get(id)),s.dispatch);
        r.report.recordInventory(personKey(id,r.names.get(id)),s.carried);
      }
      if (statuses.some(s=>s.training) && !snaps.some(s=>s.hunt)) {
        const minimum=r.engine.settings.minimum*60000;
        if (snaps.some(s=>!Number.isFinite(s.staminaMs)||s.staminaMs<minimum)) {
          r.trainingStopAt.clear(); r.trainingStopSince.clear(); r.trainingStopAlerted.clear();
          say(r,'Treinando online; aguardando stamina para caçar'); return;
        }
        const id=r.ids.find((_,i)=>statuses[i].training), now=Date.now();
        if (!r.trainingStopSince.has(id)) r.trainingStopSince.set(id,now);
        if (!r.trainingStopAt.has(id) || now-r.trainingStopAt.get(id)>=10000) {
          const out=await game(id,{type:'stop-training',character:r.names.get(id)});
          r.trainingStopAt.set(id,now);
          if (out.ok) {
            r.trainingAt=0; r.trainingIds=null; r.trainingConfirmed=false;
            if (out.sent) r.report.event(personKey(id,r.names.get(id)),`${r.names.get(id)}: saída do treino solicitada para retomar caçada`,'training');
          }
          say(r,`${r.names.get(id)}: ${out.ok?'encerrando treino para voltar à caçada':out.reason}`);
        } else say(r,`${r.names.get(id)}: aguardando saída do treino`);
        if (now-r.trainingStopSince.get(id)>=120000 && !r.trainingStopAlerted.has(id)) {
          r.trainingStopAlerted.add(id);
          if (typeof Chars!=='undefined') Chars.pushAlert(null,'autohunt',`Auto Hunt precisa encerrar o treino de ${r.names.get(id)} para retomar a caçada`,true);
        }
        return;
      }
      if (persistentRecovery && (r.reconnectSince || !r.started) && !r.switching) {
        const active=snaps.every(s=>s.hunt?.id===r.huntId && s.staminaDraining===true);
        if (r.reconnectSince) {
          r.report.event(null,active?'Personagens reconectados na caçada':'Personagens reconectados; retomando caçada','info');
          telemetry('account-restored',active?'running':'waiting',r,'connection');
          r.reconnectSince=0; r.reconnectAt.clear(); r.reconnectNavigateAt.clear();
          r.reconnectNotified=false;
          r.engine.stop('Reconexão'); r.engine.start();
          r.started=active; r.seenActive=active; r.adopting=active;
          r.lastStartAt=active?Date.now():0;
        } else if (active) {
          r.started=true; r.seenActive=true; r.adopting=true; r.lastStartAt=Date.now();
        }
      }
      if (await handleDispatch(r,snaps,statuses) || !runs.has(r.id)) return;
      if (r.adopting) { if (!activeParty(r,statuses)) { stop(r,'Pausado: caçada atual não corresponde à party'); return; } r.adopting=false; }
      const leader=snaps[0], ending=statuses[0].huntReport;
      if (r.seenActive&&!leader.hunt&&ending?.huntId===r.huntId&&ending.endedAt!=null&&ending.endedAt!==r.lastReportAt) {
        r.lastReportAt=ending.endedAt; r.report.finish(personKey(r.leaderId,r.names.get(r.leaderId)),ending);
        r.report.event(null,`${r.names.get(r.leaderId)}: caçada encerrada (${ending.reason||'motivo desconhecido'})`,'end');
        telemetry('hunt-end','waiting',r,ending.reason==='session'?'session':'game_report');
        diagnosticSnapshot(r,'hunt_end');
      }
      if (r.goal==='bestiary' && r.bestLeaveAt) {
        if (snaps.some(s=>s.hunt||s.staminaDraining)) {
          say(r,'Bestiário: aguardando saída da caçada'); return;
        }
        r.engine.stop('Fase do bestiário concluída');
        r.engine=root.createAutoHuntEngine({huntId:r.huntId,tier:r.tier,partySize:r.ids.length}); r.engine.start();
        r.started=false; r.seenActive=false; r.bestSelected=false; r.bestLeaveAt=0;
      }
      if (r.goal==='bestiary' && leader.hunt && Date.now()-r.bestCheckAt>=30000) {
        r.bestCheckAt=Date.now();
        const choice=await readBestiary(r);
        if (choice.error) { say(r,`Aguardando leitura do bestiário: ${choice.error}`); return; }
        if (choice.complete || choice.changed) {
          const out=await game(r.leaderId,{type:'bestiary-leave',character:r.names.get(r.leaderId),huntId:r.huntId});
          if (!out.ok) { say(r,`Bestiário: ${out.reason}`); return; }
          r.bestLeaveAt=Date.now();
          r.report.event(null,`Fase do bestiário concluída em ${r.huntName}; saída solicitada`,'bestiary');
          say(r,'Bestiário: saindo da caçada para avançar'); return;
        }
        r.bestSummary=`${choice.hunt.name}: ${choice.left.length} meta(s) pendente(s) · `+
          choice.left.slice(0,4).map(x=>`${x.character} · ${x.monster} (fase ${x.phase}) ${fmt(x.kills)}/${fmt(x.target)}`).join(' · ');
      }
      if (r.started) {
        const state=r.engine.tick({...leader,premium:statuses[0].premium,huntReport:ending});
        trackExitPrompt(r,statuses,snaps);
        if (!r.engine.enabled) { stop(r,state); return; }
        if (!leader.hunt && r.goal==='bestiary' && r.bestCheckedStartAt!==r.lastStartAt &&
            ['Descansando','Aguardando reinício','Pronto para reiniciar'].includes(state)) {
          if (!await selectBestiary(r) || !runs.has(r.id)) return;
        }
        if (r.started && state==='Descansando'&&await stamina(r,snaps,statuses)) return;
        if (leader.hunt) { r.seenActive=true; r.justSwitched=false; }
        if (!await accept(r,statuses,snaps)||!runs.has(r.id)) return;
        if (r.started&&leader.hunt&&r.followers.some((_,i)=>!snaps[i+1].hunt)&&Date.now()-r.lastStartAt>90000) { stop(r,'Pausado: seguidor não entrou na caçada'); return; }
        if (r.started&&!r.seenActive&&Date.now()-r.lastStartAt>90000) { stop(r,'Pausado: início não confirmado'); return; }
        if (r.started && !r.engine.restartDue) {
          if (leader.hunt && attention()[r.id]?.retry) { delete attention()[r.id]; save(); }
          say(r,leader.hunt?`${r.huntName}: ${state}`:state); return;
        }
      } else if (snaps.some(s=>s.hunt||s.staminaDraining)) { stop(r,'Pausado: outra caçada começou'); return; }
      if (snaps.some(s=>s.hunt||s.staminaDraining)) { say(r,'Aguardando todos saírem da caçada'); return; }
      if (r.goal==='bestiary' && !r.bestSelected) {
        if (!await selectBestiary(r) || !runs.has(r.id)) return;
      }
      if (snaps.some(s=>s.staminaMs<r.engine.settings.minimum*60000)) { if (await stamina(r,snaps,statuses)) return; say(r,'Aguardando stamina mínima'); return; }
      if (await handleCityCapacity(r,statuses) || !runs.has(r.id)) return;
      if (!await prepareAttacks(r) || !runs.has(r.id)) return;
      if (!await partyCoordinator.prepare(r,statuses)||!runs.has(r.id)) return;
      const out=await game(r.leaderId,{type:'start-hunt',huntId:r.huntId,tier:r.tier,withTeam:!!r.followers.length,memberNames:r.followers.map(id=>r.names.get(id))});
      if (!out.ok) { stop(r,`Pausado: ${out.reason}`); return; }
      if (attention()[r.id]?.retry) { delete attention()[r.id]; save(); }
      if (r.started) r.engine.acknowledgeRestart(); else r.started=true;
      r.seenActive=false; r.lastStartAt=Date.now();
      r.report.event(personKey(r.leaderId,r.names.get(r.leaderId)),`${r.names.get(r.leaderId)}: início de ${r.huntName} solicitado`,'hunt');
      telemetry('hunt-start','waiting',r,'requested');
      diagnosticSnapshot(r,'hunt_start');
      say(r,`${r.huntName}: início solicitado${r.followers.length?' com party':''}`);
    } catch (e) { stop(r,`Pausado: ${String(e?.message||e).slice(0,100)}`); }
  }
  async function tick() { if (busy) return; busy=true; try { for (const r of [...runs.values()]) await runOne(r); } finally { busy=false; } }
  root.AutoHuntAlpha = {
    record(id,value) {
      if (id===null&&!value) {
        if (persistentRecovery) {
          if (!bridgeLost) for (const r of runs.values()) telemetry('bridge-lost','recovering',r,'bridge');
          bridgeLost=true;
          for (const r of runs.values()) say(r,'Aguardando leitura do jogo…');
        }
        else for (const r of [...runs.values()]) stop(r,'Pausado: bridge indisponível');
        return;
      }
      if (bridgeLost && value?.logged) {
        bridgeLost=false;
        for (const r of runs.values()) telemetry('bridge-restored','running',r,'bridge');
      }
      const previous=latest.get(id)?.value;
      latest.set(id,{value,at:Date.now()});
      for (const r of runs.values()) if (r.ids.includes(id)&&value?.logged&&value.name===r.names.get(id)) {
        if (id===r.leaderId && r.started && value.hunt?.id===r.huntId && value.staminaDraining===true) {
          const state=r.engine.tick({...value,premium:r.membership.get(id)});
          if (!r.engine.enabled) { stop(r,state); continue; }
          if (!r.seenActive) { r.seenActive=true; say(r,`${r.huntName}: ${state}`); }
        }
        r.report.record(personKey(id,value.name),value);
        const wasHunting=!!previous?.hunt && previous.staminaDraining===true;
        const isHunting=!!value?.hunt && value.staminaDraining===true;
        if (wasHunting!==isHunting) {
          const key=`${r.profileId}:${id}:${value.name}`;
          if (isHunting) delete outsideSince()[key]; else outsideSince()[key]=Date.now();
          telemetry(isHunting?'hunt-enter':'hunt-exit',isHunting?'running':'waiting',r,
            isHunting?'confirmed':'observed',0,
            {character:diagnosticCharacter(r,id,Date.now(),r.report.view())});
        }
        if (value.carried?.ok) {
          r.report.recordInventory(personKey(id,value.name),value.carried);
          if (r.inventoryWarning.get(id)) {
            r.inventoryWarning.delete(id);
            r.report.event(personKey(id,value.name),`${value.name}: leitura da mochila restabelecida`,'info');
          }
        } else if (value.carried?.reason && r.inventoryWarning.get(id)!==value.carried.reason) {
          r.inventoryWarning.set(id,value.carried.reason);
          r.report.event(personKey(id,value.name),`${value.name}: ${value.carried.reason}; loot recolhido ainda não pode ser confirmado`,'warning');
        }
        if (Date.now()-r.reportSavedAt>60000) { cfg.autoHuntLastReports ||= {}; cfg.autoHuntLastReports[r.id]=r.report.view(); r.reportSavedAt=Date.now(); save(); }
      }
      renderStatus();
    },
    stop() { for (const p of profiles()) if (enabledProfiles().includes(p.id)) manualOff(p); },
    get running() { return enabledProfiles().length>0; }, get message() { return selectedRun()?.message||message; },
    usesAccount(id) { return [...runs.values()].some(r => r.ids.includes(id)); },
    wantsAccount(id) { return [...runs.values()].some(r=>r.ids.includes(id)) ||
      profiles().some(p=>enabledProfiles().includes(p.id)&&idsOf(p).includes(id)) ||
      (!$('autoHuntPanel')?.hidden && idsOf(current()).includes(id)); },
    tick,
    get activeProfiles() { return [...runs.keys()]; }
  };
  function bindController() {
    if (root.__mhAutoHuntBound) return;
    root.__mhAutoHuntBound=true;
    $('autoHuntToggle').onclick=()=>{
      if (!Lic.can('autohunt')) { void Lic.upsell('Auto Hunt', 'gold'); return; }
      $('autoHuntPanel').hidden=false; fill(); if (!selectedCatalog().length) loadCatalog(); loadRosters();
    };
    $('ahClose').onclick=()=>{ $('autoHuntPanel').hidden=true; };
    $('ahProfile').onchange=e=>{ selectedId=e.target.value; message='Desativado'; fill(); if (!selectedCatalog().length) loadCatalog(); };
    $('ahRunView').onchange=e=>{ selectedRunId=e.target.value; render(); };
    $('ahAddProfile').onclick=()=>{ const p=blank(); profiles().push(p); selectedId=p.id; save(); fill(); if (!selectedCatalog().length) loadCatalog(); };
    $('ahDeleteProfile').onclick=()=>{ const p=current(); if (profileRuns(p).length) return; cfg.autoHuntProfiles=profiles().filter(x=>x.id!==p.id); selectedId=null; save(); fill(); };
    $('ahProfileName').onchange=e=>{ current().name=e.target.value.trim()||current().name; save(); fillProfiles(); };
    $('ahMode').onchange=e=>{ const p=current(); p.mode=e.target.value; if(p.mode==='party'&&!p.selectedAccounts.includes(p.leaderId)) p.leaderId=p.selectedAccounts[0]||null; save(); fill(); };
    $('ahAccounts').onchange=()=>{ const p=current(); p.selectedAccounts=[...$('ahAccounts').querySelectorAll('input:checked')].map(x=>x.value); if(!p.selectedAccounts.includes(p.leaderId)) p.leaderId=p.selectedAccounts[0]||null; p.followers=p.selectedAccounts.filter(id=>id!==p.leaderId); root.AutoHuntProfile.normalize(p); save(); fill(); loadCatalog(); loadRosters(); };
    $('ahLeader').onchange=e=>{ const p=current(); p.leaderId=e.target.value; if(!p.selectedAccounts.includes(p.leaderId)) p.selectedAccounts.push(p.leaderId); p.followers=p.selectedAccounts.filter(id=>id!==p.leaderId); save(); fill(); if (!selectedCatalog().length) loadCatalog(); };
    $('ahFollowers').onchange=()=>{ const p=current(); p.followers=[...$('ahFollowers').querySelectorAll('input:checked')].map(x=>x.value); p.selectedAccounts=[p.leaderId,...p.followers]; save(); fill(); };
    $('ahCharacters').onchange=e=>{ const id=e.target.dataset.account, slot=e.target.dataset.slot; if (!id||!slot) return; const p=current(), plan=root.AutoHuntProfile.plan(p,id);
      plan[slot]=['tier','altTier'].includes(slot)?Number(e.target.value):e.target.value;
      if(['primary','alternate'].includes(slot)) { p.characters[id]||={}; p.characters[id][slot]=plan[slot]; }
      if(['afterStamina','huntId','altHuntId'].includes(slot)) fillCharacters(); save(); render(); };
    $('ahRefresh').onclick=loadCatalog; $('ahRefreshCharacters').onclick=loadRosters;
    $('ahHunt').onchange=e=>{ current().huntId=e.target.value; fillTiers('main'); save(); };
    $('ahTier').onchange=e=>{ current().tier=Number(e.target.value); save(); };
    $('ahAltHunt').onchange=e=>{ current().altHuntId=e.target.value; fillTiers('alt'); save(); };
    $('ahAltTier').onchange=e=>{ current().altTier=Number(e.target.value); save(); };
    $('ahGoal').onchange=e=>{ const p=current(); p.goal=e.target.value; if (p.goal==='bestiary'&&!p.bestiaryHunts?.length) p.bestiaryConfigured=false;
      $('ahBestRow').hidden=p.goal!=='bestiary'; fillCatalog(); save(); };
    $('ahBestHunts').onchange=()=>{ const p=current(); p.bestiaryHunts=[...$('ahBestHunts').querySelectorAll('input:checked')].map(x=>x.value);
      p.bestiaryConfigured=true; save(); };
    $('ahTuneAttacks').onchange=e=>{ current().tuneAttacks=e.target.checked; save(); };
    $('ahAutoDispatch').onchange=e=>{ current().autoDispatch=e.target.checked; save(); };
    $('ahAfterStamina').onchange=e=>{ current().afterStamina=e.target.value; $('ahTrainingRow').hidden=e.target.value!=='train'; save(); };
    $('ahTrainingSkill').onchange=e=>{ current().trainingSkill=e.target.value; save(); };
    $('ahStart').onclick=()=>begin(); $('ahStop').onclick=()=>manualOff(current());
    if (persistentRecovery) $('ahPower').onclick=()=>{
      if (enabledProfiles().includes(current().id)) manualOff(current()); else begin();
    };
    $('ahExport').onclick=()=>{ const r=selectedRun(), data=r?.report.view()||cfg.autoHuntLastReports?.[selectedRunId]; if (!data) return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})), a=document.createElement('a');
      a.href=url; a.download=`multihunt-autohunt-${current().id}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); };
      profiles(); fill(); setInterval(tick,2500); setInterval(renderStatus,1000); setInterval(renderExitPrompts,1000);
      root.__mhMobileAutoHuntState?.(enabledProfiles().length>0);
      root.AutoHuntTelemetry?.loginChanged();
      if (persistentRecovery) setInterval(()=>{
        if (!Lic.can('autohunt')) return;
        const previous=selectedId;
        for (const id of enabledProfiles()) {
          const p=profiles().find(x=>x.id===id);
          if (!p || profileRuns(p).length===root.AutoHuntProfile.specs(p).length) continue;
          selectedId=id; begin(true);
        }
        selectedId=previous; renderStatus();
      },5000);
      setInterval(()=>{
        for (const p of profiles()) if (enabledProfiles().includes(p.id)) {
          for (const spec of root.AutoHuntProfile.specs(p)) {
            const r=runs.get(spec.id), hold=attention()[spec.id];
            if (r) diagnosticSnapshot(r,hold?.code||'periodic');
            else telemetry('heartbeat',hold ? (hold.retry?'recovering':'attention') : 'waiting',
              {profileId:p.id,ids:spec.ids,followers:spec.ids.slice(1),huntId:spec.huntId},hold?.code||'periodic');
          }
        }
      },300000);
  }
  if (root.appReady) bindController();
  else root.addEventListener('app-ready',bindController,{once:true});
})(typeof window !== 'undefined' ? window : globalThis);
