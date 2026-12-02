'use strict';
// Controle do Auto Hunt. As escolhas ficam salvas; a execução começa sempre desligada.
(function (root) {
  const latest = new Map();
  let catalog = [], catalogLeader = null, runtime = null, busy = false;
  let message = 'Desativado';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = value => String(value || '').trim().toLocaleLowerCase();
  const fmt = value => Number(value || 0).toLocaleString('pt-BR');
  const duration = ms => {
    const n = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return `${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  };
  const config = () => {
    cfg.autoHunt = cfg.autoHunt || { leaderId: cfg.ui.activeId, followers: [], huntId: null, tier: 0 };
    if (!cfg.accounts.some(a => a.id === cfg.autoHunt.leaderId)) cfg.autoHunt.leaderId = cfg.ui.activeId;
    cfg.autoHunt.followers = (cfg.autoHunt.followers || []).filter(id => id !== cfg.autoHunt.leaderId && cfg.accounts.some(a => a.id === id));
    if (!['pause', 'train', 'switch', 'wait'].includes(cfg.autoHunt.afterStamina)) cfg.autoHunt.afterStamina = 'pause';
    if (!cfg.autoHunt.trainingSkill) cfg.autoHunt.trainingSkill = 'auto';
    return cfg.autoHunt;
  };
  const snapshot = id => {
    const item = latest.get(id);
    return item && Date.now() - item.at < 25000 ? item.value : null;
  };
  async function inGame(id, command) {
    const pane = panes.get(id), wv = pane?.wv;
    if (!wv || !pane.domReady) return { ok: false, reason: 'Conta não está aberta' };
    try {
      const url = new URL(wv.getURL());
      if (url.protocol !== 'https:' || url.hostname !== 'huntera.com.br')
        return { ok: false, reason: 'Conta fora do Huntera' };
      const code = `(${root.AutoHuntPageCommand.toString()})(${JSON.stringify(command)})`;
      return await wv.executeJavaScript(code) || { ok: false, reason: 'Sem resposta do jogo' };
    } catch (error) { return { ok: false, reason: String(error?.message || error).slice(0, 120) }; }
  }
  function renderStatus() {
    const live = runtime?.report.view(), person = live?.people?.find(p => p.id === runtime?.leaderId);
    const short = person?.hunting ? `Auto ${duration(live.elapsedMs)} · Hunt ${duration(person.sessionElapsedMs)} / 04:00:00` : message;
    $('autoHuntStatus').textContent = short;
    $('autoHuntStatus').title = person?.hunting ? `${message} · Auto Hunt ${duration(live.elapsedMs)} · Caçada ${duration(person.sessionElapsedMs)} de 4 horas` : message;
    $('autoHuntToggle').textContent = runtime ? 'Auto Hunt • ativo' : 'Auto Hunt';
    $('ahMessage').textContent = message;
    const active = !!runtime;
    for (const id of ['ahLeader', 'ahHunt', 'ahTier', 'ahRefresh', 'ahAfterStamina', 'ahTrainingSkill', 'ahNextAccount']) $(id).disabled = active;
    $('ahFollowers').querySelectorAll('input').forEach(input => input.disabled = active);
    $('ahStart').disabled = active || !catalog.length;
    $('ahStop').disabled = !active;
    renderReport();
  }
  function renderReport() {
    if (!$('ahTimers')) return;
    const data = runtime?.report.view() || cfg?.autoHuntLastReport;
    $('autoHuntPanel').querySelector('.auto-hunt-box').classList.toggle('has-report', !!data?.people?.length);
    if (!data) {
      $('ahTimers').innerHTML = '<span class="hint">Inicie o Auto Hunt para acompanhar o personagem.</span>';
      $('ahPeople').innerHTML = ''; $('ahTimeline').innerHTML = ''; return;
    }
    const main = runtime ? data.people?.find(p => p.id === runtime.leaderId) : data.people?.at(-1);
    $('ahTimers').innerHTML = [
      ['Auto Hunt', duration(data.elapsedMs)],
      ['Caçada atual / 4 h', main?.hunting ? duration(main.sessionElapsedMs) : '—'],
      ['Tempo caçando no Auto Hunt', duration(main?.activeMs)],
      ['Stamina usada / 12 h', main?.staminaMs != null ? duration(12 * 3600000 - main.staminaMs) : '—'],
      ['Stamina restante', main?.staminaMs != null ? duration(main.staminaMs) : '—']
    ].map(([label, value]) => `<div class="auto-hunt-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
    $('ahPeople').innerHTML = (data.people || []).map(p => {
      const skills = Object.entries(p.skills || {}).filter(([, n]) => n).map(([k, n]) => `${esc(k)} ${n > 0 ? '+' : ''}${n}`).join(', ') || 'sem aumento registrado';
      const items = (p.loot || []).slice(0, 12).map(x => `${fmt(x.count)}× ${esc(x.name)}`).join(', ') || 'nenhum item registrado';
      return `<div class="auto-hunt-person"><h5>${esc(p.name)} · Lv ${esc(p.level ?? '—')}</h5>
        <p>XP de caçadas: <b>${fmt(p.huntXp)}</b> · XP observado no personagem: ${fmt(p.xpGained)}${p.xpLost ? ` · XP perdido: <b>${fmt(p.xpLost)}</b>` : ''}</p>
        <p>Níveis: +${fmt(p.levelsGained)}${p.levelsLost ? ` · -${fmt(p.levelsLost)}` : ''} · Mortes: ${fmt(p.deaths)}</p>
        <p>Skills: ${skills}</p><p>Abates: ${fmt(p.kills)} · Loot recebido: ${items}</p>
        <p>Valor do loot: ${fmt(p.lootValue)} gp · Gastos: ${fmt(p.waste)} gp</p>
        <small>Destino configurado: venda ${fmt(p.routes?.sell)} tipo(s), depósito ${fmt(p.routes?.depot)} tipo(s). Quantidades efetivamente vendidas ou depositadas não são confirmadas pelo jogo.</small></div>`;
    }).join('');
    $('ahTimeline').innerHTML = (data.events || []).slice(0, 35).map(e =>
      `<div class="auto-hunt-event"><time>${new Date(e.at).toLocaleTimeString('pt-BR')}</time>${esc(e.text)}</div>`).join('') || '<span class="hint">Sem ocorrências registradas.</span>';
  }
  function renderAfterStamina() {
    const c = config();
    $('ahAfterStamina').value = c.afterStamina;
    $('ahTrainingRow').hidden = c.afterStamina !== 'train';
    $('ahNextAccountRow').hidden = c.afterStamina !== 'switch';
    $('ahTrainingSkill').value = c.trainingSkill;
    const others = cfg.accounts.filter(a => a.id !== c.leaderId);
    if (!others.some(a => a.id === c.nextAccountId)) c.nextAccountId = others[0]?.id || null;
    $('ahNextAccount').innerHTML = others.map(a => `<option value="${esc(a.id)}" ${a.id === c.nextAccountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  }
  function say(text) { message = text; renderStatus(); }
  function stop(reason = 'Desativado') {
    if (runtime) {
      runtime.engine.stop(reason); runtime.report.event(null, reason, 'stop'); runtime.report.stop();
      cfg.autoHuntLastReport = runtime.report.view(); save();
    }
    runtime = null; say(reason);
  }
  function fillTiers() {
    const c = config(), tiers = catalog.find(h => h.id === c.huntId)?.tiers || [];
    if (!tiers.some(t => t.index === c.tier)) c.tier = tiers[0]?.index ?? 0;
    $('ahTier').innerHTML = tiers.map(t => `<option value="${t.index}" ${t.index === c.tier ? 'selected' : ''}>${esc(['Cauteloso', 'Ousado', 'Agressivo'][t.index] || t.name)} · ${t.monsterCount ?? '—'} monstros</option>`).join('');
    renderStatus();
  }
  function fillCatalog() {
    const c = config();
    if (!catalog.some(h => h.id === c.huntId)) c.huntId = catalog[0]?.id || null;
    $('ahHunt').innerHTML = catalog.map(h => `<option value="${esc(h.id)}" ${h.id === c.huntId ? 'selected' : ''}>${esc(h.name)}</option>`).join('');
    $('ahCatalogCount').textContent = `${catalog.length} caçadas`;
    fillTiers(); save();
  }
  function fillAccounts() {
    const c = config();
    $('ahLeader').innerHTML = cfg.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === c.leaderId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    $('ahFollowers').innerHTML = cfg.accounts.filter(a => a.id !== c.leaderId).map(a =>
      `<label><input type="checkbox" value="${esc(a.id)}" ${c.followers.includes(a.id) ? 'checked' : ''}>${esc(a.name)}</label>`).join('') || '<span class="hint">Adicione outra conta para caçar em party.</span>';
    renderAfterStamina(); renderStatus();
  }
  async function loadCatalog() {
    if (runtime) return;
    const leaderId = config().leaderId;
    if (!leaderId) { catalog = []; fillCatalog(); say('Escolha uma conta líder'); return; }
    catalog = []; catalogLeader = null; fillCatalog();
    say('Lendo catálogo do Huntera…');
    const result = await inGame(leaderId, { type: 'catalog' });
    if (config().leaderId !== leaderId) return;
    if (!result.ok || !Array.isArray(result.hunts)) {
      catalog = []; catalogLeader = null; fillCatalog();
      say(result.reason || 'Catálogo indisponível'); return;
    }
    catalog = result.hunts.filter(h => h.id && h.name && Array.isArray(h.tiers) && h.tiers.length);
    catalogLeader = leaderId; fillCatalog(); say(`${catalog.length} caçadas disponíveis`);
  }
  function openPanel() {
    $('autoHuntPanel').hidden = false; fillAccounts();
    if (catalogLeader !== config().leaderId || !catalog.length) loadCatalog();
    else fillCatalog();
  }
  function begin() {
    if (runtime) return;
    if (!Lic.can('autohunt')) return say('Auto Hunt disponível no Gold');
    const c = config(), hunt = catalog.find(h => h.id === c.huntId);
    if (catalogLeader !== c.leaderId) return say('Atualize as caçadas da conta líder');
    if (!hunt || !hunt.tiers.some(t => t.index === c.tier)) return say('Escolha caçada e intensidade');
    if (c.afterStamina === 'switch' && c.followers.length)
      return say('Troca automática de conta disponível somente para caçada solo');
    if (c.afterStamina === 'switch' && (!c.nextAccountId || c.nextAccountId === c.leaderId))
      return say('Escolha outra conta conectada para a troca automática');
    const ids = [c.leaderId, ...c.followers], names = new Map();
    for (const id of ids) {
      const s = snapshot(id);
      if (!s?.logged || !s.name) return say('Aguarde a leitura de todas as contas conectadas');
      if (s.dead || s.health === 0) return say('Uma conta está morta');
      if (!Number.isFinite(s.staminaMs)) return say('Stamina indisponível');
      names.set(id, s.name);
    }
    const snaps = ids.map(snapshot);
    const alreadyHunting = snaps.every(s => s.hunt?.id === hunt.id && s.staminaDraining === true);
    if (!alreadyHunting && snaps.some(s => s.hunt || s.staminaDraining))
      return say('Encerre as outras caçadas antes de iniciar o Auto Hunt');
    if (new Set([...names.values()].map(norm)).size !== ids.length)
      return say('Personagens repetidos nas contas selecionadas');
    const engine = root.createAutoHuntEngine({ huntId: hunt.id, tier: c.tier, partySize: ids.length });
    engine.start();
    runtime = { leaderId: c.leaderId, followers: c.followers.slice(), huntId: hunt.id,
      huntName: hunt.name, tier: c.tier, names, engine, started: alreadyHunting,
      seenActive: alreadyHunting, adopting: alreadyHunting, lastStartAt: alreadyHunting ? Date.now() : 0,
      inviteAt: new Map(), inviteTries: new Map(),
      following: new Set(), afterStamina: c.afterStamina, trainingSkill: c.trainingSkill,
      nextAccountId: c.nextAccountId, report: root.createAutoHuntReport(), reportSavedAt: 0 };
    for (const id of ids) runtime.report.record(id, snapshot(id));
    runtime.report.event(null, alreadyHunting ? 'Auto Hunt assumiu caçada em andamento' : 'Auto Hunt iniciado', 'start');
    say(alreadyHunting ? 'Acompanhando caçada em andamento…' : 'Preparando caçada…'); save(); run();
  }
  function verifyActiveParty(r, statuses) {
    if (statuses.some(s => !s.inHunt || s.huntId !== r.huntId)) return false;
    const leader = statuses[0], party = leader.party;
    if (!r.followers.length) return !party || party.members.length === 1;
    if (!party || party.leaderId !== leader.playerId) return false;
    const expected = [leader.character, ...statuses.slice(1).map(s => s.character)].map(norm).sort();
    const actual = party.members.map(m => norm(m.name)).sort();
    if (actual.length !== expected.length || actual.some((name, i) => name !== expected[i])) return false;
    return statuses.slice(1).every(s => s.party?.leaderId === leader.playerId);
  }
  async function ensureParty(r, statuses) {
    const leader = statuses[0], followers = statuses.slice(1);
    if (!r.followers.length) {
      if (leader.party?.members?.length > 1) { stop('Pausado: líder já está em outra party'); return false; }
      return true;
    }
    const expected = [leader.character, ...followers.map(x => x.character)].map(norm);
    const party = leader.party;
    if (party && party.leaderId !== leader.playerId) {
      stop('Pausado: conta líder não lidera a party'); return false;
    }
    const actual = party?.members?.map(m => norm(m.name)) || [];
    if (actual.some(name => !expected.includes(name))) {
      stop('Pausado: party contém conta não selecionada'); return false;
    }
    for (let i = 0; i < followers.length; i++) {
      const follower = followers[i], id = r.followers[i];
      if (follower.party && follower.party.leaderId !== leader.playerId) {
        stop('Pausado: seguidor está em outra party'); return false;
      }
      if (follower.party) continue;
      r.following.delete(id);
      if (follower.partyInvite) {
        if (norm(follower.partyInvite.fromName) !== norm(leader.character)) {
          stop('Pausado: seguidor recebeu convite de outra pessoa'); return false;
        }
        const answer = await inGame(id, { type: 'party-accept', leaderName: leader.character });
        if (!answer.ok) { stop(`Pausado: ${answer.reason}`); return false; }
        say(`Aceitando party: ${follower.character}`); return false;
      }
      const tries = r.inviteTries.get(id) || 0, last = r.inviteAt.get(id) || 0;
      if (Date.now() - last >= 20000) {
        if (tries >= 3) { stop(`Pausado: ${follower.character} não entrou na party`); return false; }
        const sent = await inGame(r.leaderId, { type: 'party-invite', name: follower.character });
        if (!sent.ok) { stop(`Pausado: ${sent.reason}`); return false; }
        r.inviteAt.set(id, Date.now()); r.inviteTries.set(id, tries + 1);
        say(`Convite de party enviado a ${follower.character}`);
      } else say(`Aguardando ${follower.character} entrar na party`);
      return false;
    }
    const sortedExpected = expected.slice().sort(), sortedActual = actual.slice().sort();
    if (sortedActual.length !== sortedExpected.length ||
        sortedActual.some((name, i) => name !== sortedExpected[i])) {
      say('Aguardando atualização dos membros da party'); return false;
    }
    return true;
  }
  async function ensureFollowing(r, statuses) {
    const leader = statuses[0];
    for (let i = 0; i < r.followers.length; i++) {
      const id = r.followers[i];
      if (r.following.has(id)) continue;
      const result = await inGame(id, { type: 'party-follow-leader',
        leaderId: leader.playerId, leaderName: leader.character });
      if (!result.ok) { stop(`Pausado: ${result.reason}`); return false; }
      r.following.add(id);
      say(`${statuses[i + 1].character} acompanhando o líder`);
    }
    return true;
  }
  async function acceptHuntInvites(r, statuses, snaps) {
    const leaderName = statuses[0].character;
    for (let i = 0; i < r.followers.length; i++) {
      if (snaps[i + 1].hunt) continue;
      const status = statuses[i + 1], team = status.teamInvite, follow = status.leaderInvite;
      const matching = (team?.canAnswer && norm(team.leaderName) === norm(leaderName) && team.huntId === r.huntId)
        || (norm(follow?.leaderName) === norm(leaderName) && follow?.huntId === r.huntId);
      if (!matching) continue;
      const accepted = await inGame(r.followers[i], { type: 'hunt-accept', leaderName, huntId: r.huntId });
      if (!accepted.ok) { stop(`Pausado: ${accepted.reason}`); return false; }
      say(`Convite da caçada aceito por ${status.character}`);
    }
    return true;
  }
  async function handleStamina(r, ids, snaps, statuses) {
    const low = ids.filter((_, i) => snaps[i].staminaMs < r.engine.settings.minimum * 60000);
    if (!low.length) return false;
    if (r.afterStamina === 'wait') { say('Aguardando recuperação da stamina'); return true; }
    if (r.afterStamina === 'pause') { stop('Pausado: stamina insuficiente para outra caçada'); return true; }
    if (snaps.some(s => s.hunt || s.staminaDraining)) {
      say('Aguardando todos saírem da caçada para concluir a ação de stamina'); return true;
    }
    if (r.afterStamina === 'train') {
      if (!r.trainingAt) {
        if (low.some(id => !statuses[ids.indexOf(id)].inCity)) {
          say('Aguardando personagem chegar à cidade para treinar'); return true;
        }
        for (const id of low) {
          const result = await inGame(id, { type: 'start-training',
            character: r.names.get(id), skill: r.trainingSkill });
          if (!result.ok) { stop(`Pausado: ${result.reason}`); return true; }
          r.report.event(id, `${r.names.get(id)}: treino online solicitado (${result.skill || r.trainingSkill})`, 'training');
        }
        r.trainingAt = Date.now(); r.trainingIds = low; say('Aguardando confirmação do treino online'); return true;
      }
      if (r.trainingIds.every(id => statuses[ids.indexOf(id)].training)) {
        stop('Treino online iniciado; Auto Hunt encerrado'); return true;
      }
      if (Date.now() - r.trainingAt > 30000) stop('Pausado: treino online não confirmado');
      else say('Aguardando confirmação do treino online');
      return true;
    }
    if (r.afterStamina === 'switch') {
      if (r.followers.length) { stop('Pausado: troca automática de conta exige caçada solo'); return true; }
      const nextId = r.nextAccountId, next = snapshot(nextId);
      if (!nextId || nextId === r.leaderId || !next?.logged || next.dead || next.health === 0 ||
          next.hunt || next.staminaDraining || next.name === r.names.get(r.leaderId) ||
          next.staminaMs < r.engine.settings.minimum * 60000) {
        stop('Pausado: próxima conta sem personagem livre e stamina suficiente'); return true;
      }
      const listing = await inGame(nextId, { type: 'catalog' });
      if (!listing.ok || !listing.hunts?.some(h => h.id === r.huntId && h.tiers?.some(t => t.index === r.tier))) {
        stop('Pausado: caçada ou intensidade indisponível na próxima conta'); return true;
      }
      const oldId = r.leaderId, old = r.names.get(oldId);
      r.report.event(r.leaderId, `${old}: stamina insuficiente; troca para ${next.name}`, 'switch');
      r.leaderId = nextId; r.names = new Map([[nextId, next.name]]);
      r.engine.stop('Troca de personagem');
      r.engine = root.createAutoHuntEngine({ huntId: r.huntId, tier: r.tier, partySize: 1 });
      r.engine.start(); r.started = false; r.seenActive = false; r.adopting = false; r.lastStartAt = 0;
      r.trainingAt = 0; r.trainingIds = null; r.report.record(nextId, next);
      r.nextAccountId = oldId;
      const c = config(); c.leaderId = nextId; c.followers = []; c.nextAccountId = oldId;
      catalog = listing.hunts.filter(h => h.id && h.name && Array.isArray(h.tiers) && h.tiers.length);
      catalogLeader = nextId; fillAccounts(); fillCatalog(); save();
      say(`Troca para ${next.name}; preparando caçada`);
      return true;
    }
    return false;
  }
  async function run() {
    if (!runtime || busy) return;
    busy = true; const r = runtime;
    try {
      if (!Lic.pro) { stop('Pausado: plano premium indisponível'); return; }
      const ids = [r.leaderId, ...r.followers];
      if (ids.some(id => !cfg.accounts.some(a => a.id === id))) { stop('Pausado: conta removida'); return; }
      const snaps = ids.map(snapshot);
      if (snaps.some(s => !s)) { say('Aguardando leitura das contas…'); return; }
      for (let i = 0; i < ids.length; i++) {
        const s = snaps[i];
        if (!s.logged) { stop('Pausado: conta desconectada'); return; }
        if (s.dead || s.health === 0) { stop('Pausado: morte'); return; }
        if (s.name !== r.names.get(ids[i])) { stop('Pausado: personagem alterado'); return; }
        if (s.hunt && s.hunt.id !== r.huntId) { stop('Pausado: outra caçada ativa'); return; }
      }
      const statuses = await Promise.all(ids.map(id => inGame(id, { type: 'status' })));
      if (runtime !== r) return;
      for (let i = 0; i < ids.length; i++) {
        if (!statuses[i].ok || statuses[i].character !== r.names.get(ids[i])) {
          stop(`Pausado: ${statuses[i].reason || 'estado da conta mudou'}`); return;
        }
        if (statuses[i].warning || statuses[i].partyConfirm) {
          stop('Pausado: confirmação do jogo requer sua atenção'); return;
        }
        r.report.setRoutes(ids[i], statuses[i].dispatch);
      }
      if (r.adopting) {
        if (!verifyActiveParty(r, statuses)) {
          stop('Pausado: caçada em andamento não corresponde à party escolhida'); return;
        }
        r.adopting = false;
      }
      const leaderSnap = snaps[0];
      const ending = statuses[0].huntReport;
      if (r.seenActive && !leaderSnap.hunt && ending?.huntId === r.huntId &&
          ending.endedAt != null && ending.endedAt !== r.lastReportAt) {
        r.lastReportAt = ending.endedAt;
        r.report.finish(r.leaderId, ending);
        const reasons = { session: 'fim da sessão', stamina: 'stamina esgotada', left: 'saída manual',
          died: 'morte', gold: 'ouro insuficiente', capacity: 'capacidade esgotada',
          party: 'party voltou à cidade', loggedOut: 'desconexão', changed: 'troca de caçada' };
        r.report.event(r.leaderId, `${r.names.get(r.leaderId)}: caçada encerrada (${reasons[ending.reason] || ending.reason || 'motivo desconhecido'})`, 'end');
      }
      if (r.started) {
        const state = r.engine.tick({ ...leaderSnap, huntReport: statuses[0].huntReport });
        if (!r.engine.enabled) { stop(state); return; }
        if (state === 'Descansando' && await handleStamina(r, ids, snaps, statuses)) return;
        if (leaderSnap.hunt) r.seenActive = true;
        if (!await acceptHuntInvites(r, statuses, snaps)) return;
        if (runtime !== r) return;
        if (leaderSnap.hunt && r.followers.some((_, i) => !snaps[i + 1].hunt)
            && Date.now() - r.lastStartAt > 90000) {
          stop('Pausado: seguidor não entrou na caçada'); return;
        }
        if (!r.seenActive && Date.now() - r.lastStartAt > 90000) {
          stop('Pausado: início da caçada não confirmado'); return;
        }
        if (!r.engine.restartDue) {
          say(leaderSnap.hunt ? `${r.huntName}: ${state}` : state); return;
        }
      } else if (snaps.some(s => s.hunt || s.staminaDraining)) {
        stop('Pausado: outra caçada começou antes da preparação'); return;
      }
      if (snaps.some(s => s.hunt || s.staminaDraining)) {
        say('Aguardando todos saírem da caçada'); return;
      }
      if (snaps.some(s => s.staminaMs < r.engine.settings.minimum * 60000)) {
        if (await handleStamina(r, ids, snaps, statuses)) return;
        say('Aguardando stamina mínima das contas'); return;
      }
      if (!await ensureParty(r, statuses) || runtime !== r) return;
      if (!await ensureFollowing(r, statuses) || runtime !== r) return;
      const sent = await inGame(r.leaderId, { type: 'start-hunt', huntId: r.huntId,
        tier: r.tier, withTeam: !!r.followers.length,
        memberNames: r.followers.map(id => r.names.get(id)) });
      if (!sent.ok) { stop(`Pausado: ${sent.reason}`); return; }
      if (r.started) r.engine.acknowledgeRestart();
      else r.started = true;
      r.seenActive = false; r.lastStartAt = Date.now();
      r.report.event(r.leaderId, `${r.names.get(r.leaderId)}: início de ${r.huntName} solicitado`, 'hunt');
      say(`${r.huntName}: início solicitado${r.followers.length ? ' com party' : ''}`);
    } catch (error) { stop(`Pausado: ${String(error?.message || error).slice(0, 100)}`); }
    finally { busy = false; }
  }
  root.AutoHuntAlpha = {
    record(id, value) {
      if (id === null && !value) { if (runtime) stop('Pausado: bridge indisponível'); return; }
      latest.set(id, { value, at: Date.now() });
      if (runtime && value?.logged && [runtime.leaderId, ...runtime.followers].includes(id)) {
        runtime.report.record(id, value);
        if (Date.now() - runtime.reportSavedAt > 60000) {
          cfg.autoHuntLastReport = runtime.report.view(); runtime.reportSavedAt = Date.now(); save();
        }
        renderReport();
      }
    },
    stop, get running() { return !!runtime; }, get message() { return message; }
  };
  document.addEventListener('DOMContentLoaded', () => {
    $('autoHuntToggle').onclick = openPanel;
    $('ahClose').onclick = () => { $('autoHuntPanel').hidden = true; };
    $('ahRefresh').onclick = loadCatalog;
    $('ahStart').onclick = begin;
    $('ahStop').onclick = () => stop('Parado pelo usuário');
    $('ahAfterStamina').onchange = event => { config().afterStamina = event.target.value; renderAfterStamina(); save(); };
    $('ahTrainingSkill').onchange = event => { config().trainingSkill = event.target.value; save(); };
    $('ahNextAccount').onchange = event => { config().nextAccountId = event.target.value; save(); };
    $('ahExport').onclick = () => {
      const report = runtime?.report.view() || cfg.autoHuntLastReport;
      if (!report) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'multihunt-autohunt-resumo.json';
      a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    $('ahLeader').onchange = event => {
      const c = config(); c.leaderId = event.target.value;
      c.followers = c.followers.filter(id => id !== c.leaderId);
      save(); fillAccounts(); loadCatalog();
    };
    $('ahHunt').onchange = event => { config().huntId = event.target.value; save(); fillTiers(); };
    $('ahTier').onchange = event => { config().tier = Number(event.target.value); save(); };
    $('ahFollowers').onchange = () => {
      config().followers = [...$('ahFollowers').querySelectorAll('input:checked')].map(input => input.value);
      save();
    };
    setInterval(run, 2500);
    setInterval(renderStatus, 1000);
    renderStatus();
  });
})(typeof window !== 'undefined' ? window : globalThis);
