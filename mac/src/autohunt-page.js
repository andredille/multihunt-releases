'use strict';
// Esta função é serializada e executada dentro da webview do Huntera.
// Cada ação confere novamente o estado do jogo antes de enviar um comando.
function autoHuntPage(command, root = globalThis) {
  if (command?.type === 'daily-reward') {
    const visible = el => el && !el.hidden && el.getAttribute?.('aria-hidden') !== 'true' &&
      (!root.getComputedStyle || (root.getComputedStyle(el).display !== 'none' && root.getComputedStyle(el).visibility !== 'hidden'));
    const containers = [...(root.document?.querySelectorAll('[role="dialog"], dialog, .modal, [data-state="open"]') || [])];
    if (/reward|recompensa/i.test(root.location?.pathname || ''))
      containers.push(...(root.document?.querySelectorAll('main, [role="main"]') || []));
    const candidates = containers
      .filter(el => visible(el) && /(?:daily\s+reward|recompensa\s+di[aá]ria)/i.test(el.textContent || ''));
    const dialogs = candidates.filter(el => !candidates.some(other => other !== el && el.contains?.(other)));
    if (!dialogs.length) {
      const headings = [...(root.document?.querySelectorAll('h1, h2, h3, [role="heading"]') || [])]
        .filter(el => visible(el) && /^(?:daily\s+reward|recompensa\s+di[aá]ria)$/i.test((el.textContent || '').trim()));
      for (const heading of headings) {
        let parent = heading.parentElement;
        for (let depth = 0; parent && depth < 6; depth++, parent = parent.parentElement) {
          if (/training\s+(?:rod|wand|sword|axe|club|bow|shield)/i.test(parent.textContent || '') &&
              [...(parent.querySelectorAll?.('button') || [])].some(el => /pegar\s+(?:a\s+)?recompensa/i.test(el.textContent || ''))) {
            dialogs.push(parent); break;
          }
        }
      }
    }
    if (dialogs.length !== 1) return { ok: true, present: dialogs.length > 1 || /reward|recompensa/i.test(root.location?.pathname || ''),
      reason: dialogs.length > 1 ? 'Mais de uma janela de recompensa visível' : 'Tela de recompensa diária ainda não identificada' };
    const dialog = dialogs[0], controls = [...dialog.querySelectorAll('button, [role="button"], label, input[type="radio"], [role="radio"]')];
    let inventory = null, stats = null;
    try { inventory = root.__huntera?.state?.inventory?.(); } catch {}
    try { stats = root.__huntera?.state?.playerStats?.(); } catch {}
    const weapon = inventory?.equipment?.weapon;
    const weaponText = `${weapon?.kind || ''} ${weapon?.weaponType || ''} ${weapon?.category || ''} ${weapon?.name || ''}`.toLowerCase();
    const weaponTypes = [
      ['rod', /\brod\b/], ['wand', /\bwand\b/], ['sword', /\bsword\b|\bblade\b|\bsabre\b/],
      ['axe', /\baxe\b|\bhatchet\b/], ['club', /\bclub\b|\bmace\b|\bhammer\b/],
      ['bow', /\bbow\b|\bcrossbow\b|\bdistance\b/]
    ].filter(([, pattern]) => pattern.test(weaponText));
    const equippedType = weaponTypes.length === 1 ? weaponTypes[0][0] : null;
    const vocation = String(stats?.vocation || '').toLowerCase();
    const vocationType = /sorcerer|feiticeir/.test(vocation) ? 'wand' :
      /druid|druida/.test(vocation) ? 'rod' : /paladin|paladino/.test(vocation) ? 'bow' : null;
    const knight = /knight|cavaleir/.test(vocation);
    const weaponType = vocationType || (knight && !['axe', 'sword', 'club'].includes(equippedType) ? null : equippedType);
    const rewardName = weaponType ? `training ${weaponType}` : null;
    const gameCards = [...dialog.querySelectorAll('.daily-reward-card')].filter(visible);
    const choiceRows = gameCards.length ? gameCards : [...new Set(controls.map(el => {
      let row = el;
      for (let depth = 0; row && depth < 5 && row !== dialog; depth++, row = row.parentElement) {
        const names = [...(row.textContent || '').matchAll(/training\s+(rod|wand|sword|axe|club|bow|shield)/gi)];
        if (names.length === 1) return row;
      }
      return null;
    }).filter(el => el && visible(el)))];
    const options = rewardName ? choiceRows.filter(el => new RegExp(`\\b${rewardName}\\b`, 'i').test(el.textContent || el.getAttribute?.('aria-label') || '')) : [];
    // Alguns layouts usam divs clicáveis sem label/radio. O clique no texto do item
    // sobe até o cartão; só fazemos isso quando há uma única opção com nome exato.
    const exact = rewardName ? new RegExp(`^\\s*${rewardName}\\s*$`, 'i') : null;
    const named = exact ? [...dialog.querySelectorAll('*')].filter(el => visible(el) && exact.test(el.textContent || '')) : [];
    const leaves = named.filter(el => !named.some(other => other !== el && el.contains?.(other)));
    const claim = controls.filter(el => visible(el) && !el.disabled && /^(?:pegar\s+(?:a\s+)?recompensa|coletar|receber|resgatar|claim|collect|receive)(?:\s+(?:a\s+)?(?:recompensa|reward))?$/i.test((el.textContent || '').trim().replace(/^[^a-zà-ÿ]+/i, '')));
    const choice = options.length === 1 ? options[0] : leaves.length === 1 ? leaves[0] : null;
    const radio = choice?.matches?.('input[type="radio"], [role="radio"]') ? choice : choice?.querySelector?.('input[type="radio"], [role="radio"]');
    const selected = choice && (radio?.checked === true || radio?.getAttribute?.('aria-checked') === 'true' ||
      choice.getAttribute?.('aria-pressed') === 'true' || choice.getAttribute?.('aria-selected') === 'true' ||
      (root.__mhRewardChoice?.name === rewardName &&
        Date.now()-root.__mhRewardChoice.at < 30000));
    if (choice && !selected) {
      (radio || choice).click(); root.__mhRewardChoice={dialog,name:rewardName,at:Date.now()};
      return { ok: true, present: true, sent: 'recommended', item: rewardName };
    }
    if (claim.length === 1 && selected) {
      if (root.__mhRewardClaim?.dialog === dialog && Date.now()-root.__mhRewardClaim.at < 30000)
        return { ok: true, present: true, reason: 'Aguardando confirmação da recompensa diária' };
      root.__mhRewardClaim={dialog,at:Date.now()};
      claim[0].click(); return { ok: true, present: true, sent: 'claim', item: rewardName };
    }
    return { ok: true, present: true, reason: !weaponType ? 'Arma equipada não identificada para a recompensa diária' :
      !choice ? `${rewardName}: opção não identificada de forma única` : 'Escolha da recompensa diária precisa de confirmação na tela' };
  }
  if (command?.type === 'roster') {
    const fallback = reason => {
      if (root.location?.pathname === '/characters') {
        const cards=[...(root.document?.querySelectorAll('li > button')||[])];
        const characters=cards.map((button,index)=>{
          const name=[...(button.querySelectorAll?.('strong')||[])].map(el=>el.textContent.trim()).find(Boolean);
          const level=Number((button.textContent||'').match(/(?:level|nível|lv)\s*(\d+)/i)?.[1])||null;
          return name ? {id:`screen-${index}-${name}`,name,level,online:false} : null;
        }).filter(Boolean);
        if (characters.length) return {ok:true,partial:false,source:'character-screen',characters};
      }
      const state = root.__huntera?.state;
      const id = state?.myPlayerId?.();
      const me = id == null ? null : state?.creature?.(id);
      const stats = state?.playerStats?.();
      if (me?.name) return { ok: true, partial: true, reason,
        characters: [{ id: String(id), name: me.name, level: stats?.level || me.level || null,
          vocation: stats?.vocation || null, online: true }] };
      return { ok: false, reason };
    };
    const controller=typeof root.AbortController==='function'?new root.AbortController():null;
    let timer;
    const timeout=new Promise((_,reject)=>{ timer=setTimeout(()=>{ controller?.abort(); reject(new Error('tempo esgotado')); },10000); });
    return Promise.race([root.fetch('/api/characters', { credentials: 'include', ...(controller?{signal:controller.signal}:{}) }),timeout]).then(async response => {
      if (!response.ok) return fallback(`Lista de personagens: HTTP ${response.status}`);
      const data = await response.json();
      const characters = (Array.isArray(data.characters) ? data.characters : []).map(c => ({
        id: c.id, name: c.name, level: c.level, vocation: c.vocation, online: !!c.online
      })).filter(c => c.id && c.name);
      return characters.length ? { ok: true, characters } : fallback('Lista de personagens vazia');
    }).catch(() => fallback('Lista de personagens indisponível')).finally(()=>clearTimeout(timer));
  }
  if (command?.type === 'character-select' || command?.type === 'character-play' || command?.type === 'character-confirm') {
    if (root.location?.pathname !== '/characters') return { ok: false, reason: 'Tela de personagens não aberta' };
    const target = String(command.name || '').trim();
    if (!target) return { ok: false, reason: 'Personagem não escolhido' };
    if (command.type === 'character-confirm') {
      const buttons = [...root.document.querySelectorAll('button')].filter(button =>
        !button.disabled && (button.textContent.trim() === `Enter with ${target}` || button.textContent.trim() === `Entrar com ${target}`));
      if (buttons.length !== 1) return { ok: true, pending: false };
      buttons[0].click(); return { ok: true, sent: true, pending: true };
    }
    if (command.type === 'character-select') {
      const matches = [...root.document.querySelectorAll('li > button')].filter(button =>
        [...button.querySelectorAll('strong')].some(strong => strong.textContent.trim() === target));
      if (matches.length !== 1) return { ok: false, reason: 'Personagem não encontrado de forma única na lista' };
      matches[0].click(); return { ok: true, sent: true };
    }
    const heading = [...root.document.querySelectorAll('h1')].find(h => h.textContent.trim() === target);
    const button = heading?.parentElement?.parentElement?.querySelector('button');
    if (!button || button.disabled || !/^(play|jogar)$/i.test(button.textContent.trim()))
      return { ok: false, reason: 'Botão de entrada do personagem não confirmado' };
    button.click(); return { ok: true, sent: true };
  }
  const g = root.__huntera?.state;
  const call = (name, ...args) => typeof g?.[name] === 'function' ? g[name](...args) : null;
  const norm = value => String(value || '').trim().toLocaleLowerCase();
  if (!g || !root.__huntera?.ready) return { ok: false, reason: 'Bridge indisponível' };
  const playerId = call('myPlayerId');
  const me = playerId != null ? call('creature', playerId) : null;
  const stats = call('playerStats');
  if (!me || !stats) return { ok: false, reason: 'Personagem desconectado' };
  const party = call('party');
  const members = Array.isArray(party?.members) ? party.members : [];
  const instance = call('instance');
  const inHunt = call('inHunt') === true;
  const catalog = call('huntCatalog') || [];
  const bestiary = call('bestiaryProgress');
  const cyclopedia = call('cyclopediaCatalog');
  const required = new Map((cyclopedia?.monsters || []).map(m => [m.id, m.killsRequired]));
  const partyInvite = call('partyInvite');
  const partyCostsOffer = call('partyCostsOffer');
  const partyInviteConfirm = call('partyInviteConfirm');
  const teamInvite = call('huntTeamInvite');
  const leaderInvite = call('leaderHuntInvite');
  const huntReport = call('huntReport')?.report || null;
  const inventory = call('inventory');
  const weapon = inventory?.equipment?.weapon || null;
  // O jogo usa centésimos de oz tanto para o peso dos itens quanto para stats.capacity.
  const capacity = inventory && Number(stats.capacity) > 0 ? (() => {
    const seen = new Set(), all = [
      ...(Array.isArray(inventory.slots) ? inventory.slots : []),
      ...(Array.isArray(inventory.satchel) ? inventory.satchel : []),
      ...Object.values(inventory.equipment || {})
    ];
    let used = 0;
    for (const item of all) {
      if (!item || item.itemId == null) continue;
      if (item.uid != null) {
        const uid = String(item.uid);
        if (seen.has(uid)) continue;
        seen.add(uid);
      }
      const weight = Number(item.weight), count = Number(item.count ?? 1);
      if (!Number.isFinite(weight) || !Number.isFinite(count) || weight < 0 || count < 0)
        return null;
      used += weight * count;
    }
    return { used, max: Number(stats.capacity), ratio: used / Number(stats.capacity) };
  })() : null;
  const carried = inventory && Array.isArray(inventory.slots) && Array.isArray(inventory.satchel) ? (() => {
    const items = new Map(), seen = new Set();
    const all = [...inventory.slots, ...inventory.satchel, ...Object.values(inventory.equipment || {})];
    for (const item of all) {
      if (!item || item.itemId == null) continue;
      if (item.uid != null) {
        const uid = String(item.uid);
        if (seen.has(uid)) continue;
        seen.add(uid);
      }
      const count = Number(item.count ?? 1);
      if (!Number.isFinite(count) || count <= 0) continue;
      const key = String(item.itemId), row = items.get(key) || { id: item.itemId, name: item.name || key, count: 0 };
      row.count += count;
      items.set(key, row);
    }
    return { items: [...items.values()] };
  })() : null;
  const ownedRunes = () => {
    const found = new Set(), seen = new WeakSet();
    const visit = (value, depth) => {
      if (!value || typeof value !== 'object' || depth > 7 || seen.has(value)) return;
      seen.add(value);
      const name = String(value.name || '');
      if (/ rune$/i.test(name) && Number(value.count ?? value.quantity ?? value.charges ?? 1) > 0)
        found.add(name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
      if (value instanceof Map) { for (const child of value.values()) visit(child, depth + 1); return; }
      for (const child of Object.values(value)) if (child && typeof child === 'object') visit(child, depth + 1);
    };
    visit(inventory, 0);
    return found;
  };
  const dispatchMarked = call('quickSellItemIds');
  const dispatchRoutes = call('dispatchRoutes');
  const dispatchCooldown = call('huntQuickSellCooldown');
  const dispatchPreview = call('huntSellPreview');
  const membership = call('premium');
  const status = {
    ok: true, character: me.name, playerId, inHunt,
    premium: typeof membership === 'boolean' ? membership : null,
    huntId: inHunt ? instance?.scenarioId || null : null,
    party: party ? { leaderId: party.leaderId,
      sharedCosts: party.sharedCosts?.active === true,
      costsOfferPending: party.sharedCosts?.offerPending === true,
      members: members.map(m => ({ id: m.id, name: m.name,
        followsLeader: typeof m.followsLeader === 'boolean' ? m.followsLeader : null })) } : null,
    partyInvite: partyInvite ? { fromName: partyInvite.fromName || null } : null,
    partyCostsOffer: partyCostsOffer ? { kind: partyCostsOffer.kind || null,
      fromName: partyCostsOffer.fromName || null } : null,
    teamInvite: teamInvite ? { leaderName: teamInvite.leaderName || null,
      huntId: teamInvite.huntId || null, canAnswer: !!teamInvite.canAnswer } : null,
    leaderInvite: leaderInvite ? { leaderName: leaderInvite.leaderName || null,
      huntId: leaderInvite.huntId || null } : null,
    huntReport: huntReport ? { huntId: huntReport.huntId || null,
      reason: huntReport.reason || null, endedAt: huntReport.endedAt ?? null,
      durationMs: huntReport.durationMs ?? null, experience: huntReport.experience ?? null,
      kills: huntReport.kills ?? null, lootValue: huntReport.lootValue ?? null,
      waste: huntReport.waste ?? null,
      loot: (huntReport.loot || []).map(x => ({ id: x.itemId, n: x.name, c: x.count })) } : null,
    training: !!call('inTraining'),
    inCity: !!call('inCity'),
    weapon: weapon ? { name: weapon.name || null, kind: weapon.kind || null } : null,
    capacity,
    carried,
    dispatch: dispatchMarked instanceof Set ? [...dispatchMarked].map(id => ({
      id, route: dispatchRoutes instanceof Map ? dispatchRoutes.get(id) || 'sell' : 'sell'
    })) : [],
    dispatchControl: {
      premium: typeof membership === 'boolean' ? membership : null,
      reachable: call('dispatchReachable') === true,
      cooldownEndsAt: Number(dispatchCooldown?.endsAt) || null,
      previewEndsAt: Number(dispatchPreview?.endsAt) || null,
      promptOpen: call('quickSellPromptOpen') === true
    },
    warning: !!call('huntStartWarning'),
    partyConfirm: partyInviteConfirm ? { targetName: partyInviteConfirm.targetName || null } : null
  };
  if (command?.type === 'status') return status;
  if (command?.type === 'bestiary') return bestiary?.kills
    ? { ok: true, character: me.name, kills: bestiary.kills, stages: bestiary.stages || {} }
    : { ok: false, reason: 'Progresso do bestiário indisponível' };
  if (command?.type === 'bestiary-leave') {
    if (command.character !== me.name || !inHunt || instance?.scenarioId !== command.huntId)
      return { ok: false, reason: 'Personagem ou caçada mudou antes da saída' };
    if (party && members.length > 1 && party.leaderId !== playerId)
      return { ok: false, reason: 'Somente o líder pode encerrar a caçada da party' };
    if (typeof g.leaveHunt !== 'function') return { ok: false, reason: 'Saída da caçada indisponível' };
    g.leaveHunt();
    return { ok: true, sent: true };
  }
  if (command?.type === 'attack-snapshot') {
    const slots = call('actionSlots');
    if (!Array.isArray(slots)) return { ok: false, reason: 'Barra de ações indisponível' };
    const runes = ownedRunes();
    for (const slot of slots) if (slot?.runeId) runes.add(slot.runeId);
    return { ok: true, character: me.name, slots, level: stats.level || 0,
      vocation: stats.vocation || me.vocation || null, magicLevel: stats.magicLevel || 0,
      knownSpells: Object.keys(stats.cooldowns?.spells || {}), availableRunes: [...runes], managed: !!call('actionBarManaged') };
  }
  if (command?.type === 'attack-tune') {
    const slots = call('actionSlots'), changes = command.changes;
    if (inHunt || !call('inCity') || call('inArena') || call('inDailyBoss') || call('inRaid'))
      return { ok: false, reason: 'Ataques só podem ser ajustados com o personagem livre na cidade' };
    if (!Array.isArray(slots) || !Array.isArray(changes) || changes.length > slots.length - 6 ||
        typeof g.setActionSlot !== 'function' || command.character !== me.name)
      return { ok: false, reason: 'Alteração da barra não validada' };
    const known = new Set(Object.keys(stats.cooldowns?.spells || {}));
    const runes = ownedRunes();
    for (const slot of slots) if (slot?.runeId) runes.add(slot.runeId);
    const used = new Set();
    for (const x of changes) {
      if (!Number.isInteger(x.slot) || x.slot < 6 || x.slot >= slots.length || used.has(x.slot) ||
          !['spell', 'rune'].includes(x.kind) || typeof x.from !== 'string' || typeof x.to !== 'string')
        return { ok: false, reason: 'Slot de ataque inválido' };
      used.add(x.slot);
      const rule = slots[x.slot], key = x.kind === 'spell' ? 'spellId' : 'runeId';
      if (!rule || rule.enabled === false || rule[key] !== x.from ||
          (x.kind === 'spell' ? !known.has(x.to) : !runes.has(x.to)))
        return { ok: false, reason: 'Barra de ações mudou ou ataque não está disponível' };
    }
    for (const x of changes) {
      const key = x.kind === 'spell' ? 'spellId' : 'runeId';
      g.setActionSlot(x.slot, { ...slots[x.slot], [key]: x.to });
    }
    return { ok: true, sent: changes.length };
  }
  if (command?.type === 'dispatch-select') {
    const city = command.city === true;
    if ((city ? (!call('inCity') || inHunt || call('inTraining')) : (!inHunt || call('dispatchReachable') !== true)) || command.character !== me.name)
      return { ok: false, reason: 'Despacho indisponível nesta caçada' };
    if ((!city && (Number(dispatchCooldown?.endsAt) > Date.now() || Number(dispatchPreview?.endsAt) > Date.now())) || call('quickSellPromptOpen') === true)
      return { ok: false, reason: 'Despacho em recarga ou confirmação já aberta' };
    const rows = call('quickSellRows');
    if (!Array.isArray(rows) || !(dispatchMarked instanceof Set) || !(dispatchRoutes instanceof Map))
      return { ok: false, reason: 'Lista de despacho indisponível' };
    const selected = [];
    const hasMarkedRow = rows.some(row => dispatchMarked.has(row?.item?.itemId));
    if (!hasMarkedRow) {
      if (typeof g.configureQuickSellItem !== 'function')
        return { ok: false, reason: 'Configuração do despacho indisponível' };
      for (const row of rows) {
        const id = row?.item?.itemId, route = dispatchRoutes.get(id);
        if (id == null) continue;
        const preferred = (route === 'depot' || route === 'guild' && !!call('guild')) && Number(row.counts?.[route]) > 0
          ? route : Number(row.counts?.sell) > 0 && row.unitPrice != null ? 'sell' : null;
        if (preferred) { g.configureQuickSellItem(id, true, preferred); selected.push({ id, route: preferred }); }
      }
    } else {
      for (const row of rows) {
        const id = row?.item?.itemId, route = dispatchRoutes.get(id) || 'sell';
        if (dispatchMarked.has(id) && Number(row.counts?.[route]) > 0 && (route !== 'guild' || !!call('guild')) &&
            (route !== 'sell' || row.unitPrice != null)) selected.push({ id, route });
      }
    }
    return { ok: true, selected, empty: selected.length === 0 };
  }
  if (command?.type === 'dispatch-cancel') {
    if (command.character !== me.name || typeof g.closeQuickSellPrompt !== 'function')
      return { ok: false, reason: 'Janela de despacho não confirmada' };
    if (call('quickSellPromptOpen') === true) g.closeQuickSellPrompt();
    return { ok: true };
  }
  if (command?.type === 'city-depot-transfer') {
    if (command.character !== me.name || !call('inCity') || inHunt || call('inTraining'))
      return { ok: false, reason: 'Depot disponível somente com o personagem livre na cidade' };
    if (!inventory || !Array.isArray(inventory.slots) || !Array.isArray(inventory.satchel) ||
        !(dispatchMarked instanceof Set) || !dispatchMarked.size)
      return { ok: false, reason: 'Itens marcados ou mochila indisponíveis para depósito' };
    const depot = call('depot');
    if (!Array.isArray(depot)) {
      if (typeof g.openDepot !== 'function') return { ok: false, reason: 'Depot indisponível' };
      g.openDepot();
      return { ok: true, pending: 'opening' };
    }
    // A lista de despacho pode estar indisponível justamente quando precisamos do fallback.
    // Somente os IDs que o usuário marcou para despacho podem ser transferidos.
    const allowed = dispatchMarked;
    const equipped = new Set(Object.values(inventory.equipment || {}).filter(x => x?.uid != null).map(x => String(x.uid)));
    for (const [container, cells] of [['backpack', inventory.slots], ['satchel', inventory.satchel]]) {
      for (let index = 0; index < cells.length; index++) {
        const item = cells[index];
        if (!item || !allowed.has(item.itemId) || item.uid != null && equipped.has(String(item.uid))) continue;
        const target = item.cumulative === true ? depot.findIndex(x => x?.itemId === item.itemId) : -1;
        const destination = target >= 0 ? target : depot.findIndex(x => x == null);
        if (destination < 0) return { ok: false, reason: 'Depot cheio' };
        if (typeof g.moveItem !== 'function') return { ok: false, reason: 'Transferência para o depot indisponível' };
        g.moveItem({ container, index }, { container: 'depot', index: destination });
        return { ok: true, sent: true, itemId: item.itemId,
          route: dispatchRoutes instanceof Map ? dispatchRoutes.get(item.itemId) || 'sell' : 'sell' };
      }
    }
    return { ok: true, empty: true };
  }
  if (command?.type === 'dispatch-open' || command?.type === 'dispatch-confirm') {
    const city = command.city === true;
    if ((city ? (!call('inCity') || inHunt || call('inTraining')) : (!inHunt || call('dispatchReachable') !== true)) ||
        command.character !== me.name ||
        (!city && (Number(dispatchCooldown?.endsAt) > Date.now() || Number(dispatchPreview?.endsAt) > Date.now())))
      return { ok: false, reason: 'Despacho não está disponível agora' };
    const selected = Array.isArray(command.selected) ? command.selected : [];
    const marked = call('quickSellItemIds'), routes = call('dispatchRoutes'), rows = call('quickSellRows');
    if (!selected.length || !(marked instanceof Set) || !(routes instanceof Map) || !Array.isArray(rows))
      return { ok: false, reason: 'Itens ou destinos do despacho mudaram' };
    const active = rows.filter(row => {
      const id = row?.item?.itemId, route = routes.get(id) || 'sell';
      return marked.has(id) && Number(row.counts?.[route]) > 0 && (route !== 'sell' || row.unitPrice != null) &&
        (route !== 'guild' || !!call('guild'));
    });
    if (active.length !== selected.length ||
        selected.some(x => !marked.has(x.id) || (routes.get(x.id) || 'sell') !== x.route ||
          !rows.some(row => row?.item?.itemId === x.id && Number(row.counts?.[x.route]) > 0 &&
            (x.route !== 'sell' || row.unitPrice != null) && (x.route !== 'guild' || !!call('guild')))))
      return { ok: false, reason: 'Itens ou destinos do despacho mudaram' };
    if (command.type === 'dispatch-open') {
      if (call('quickSellPromptOpen') === true || typeof g.openQuickSellPrompt !== 'function')
        return { ok: false, reason: 'Janela de despacho já aberta ou indisponível' };
      g.openQuickSellPrompt();
      return { ok: true, sent: true };
    }
    if (call('quickSellPromptOpen') !== true || typeof g.confirmQuickSell !== 'function')
      return { ok: false, reason: 'Confirmação do despacho não apareceu' };
    g.confirmQuickSell();
    return { ok: true, sent: true };
  }
  if (command?.type === 'catalog') {
    if (!cyclopedia && typeof g.requestCyclopedia === 'function') g.requestCyclopedia();
    return { ok: true, hunts: catalog.map(h => ({
    id: h.id, name: h.name, minimumLevel: h.minLevel ?? h.requiredLevel ?? null,
    monsters: (h.monsters || []).map(m => ({ id: m.bestiaryId || null, name: m.name,
      req: required.get(m.bestiaryId) ?? null,
      elements: m.elements || {} })),
    tiers: (h.tiers || []).map((t, i) => ({
      index: i, name: t.name, monsterCount: t.monsterCount,
      minimumLevel: t.minLevel ?? t.requiredLevel ?? null
    }))
  })) };
  }
  if (command?.type === 'party-invite') {
    const name = String(command.name || '').trim();
    if (!name || norm(name) === norm(me.name)) return { ok: false, reason: 'Seguidor inválido' };
    if (party && party.leaderId !== playerId) return { ok: false, reason: 'Conta não é líder da party' };
    if (members.some(m => norm(m.name) === norm(name))) return { ok: true, already: true };
    if (status.partyConfirm) return { ok: false, reason: 'Confirmação de party pendente' };
    if (typeof g.partyInviteByName !== 'function') return { ok: false, reason: 'Convite indisponível' };
    g.partyInviteByName(name);
    return { ok: true, sent: true };
  }
  if (command?.type === 'party-invite-confirm') {
    if (!partyInviteConfirm || norm(partyInviteConfirm.targetName) !== norm(command.name))
      return { ok: false, reason: 'Confirmação do convite não encontrada' };
    if (typeof g.resolvePartyInviteConfirm !== 'function')
      return { ok: false, reason: 'Confirmação de party indisponível' };
    g.resolvePartyInviteConfirm(true);
    return { ok: true, sent: true };
  }
  if (command?.type === 'party-accept') {
    if (party) return { ok: false, reason: 'Seguidor já está em outra party' };
    if (!partyInvite || norm(partyInvite.fromName) !== norm(command.leaderName))
      return { ok: false, reason: 'Convite do líder não encontrado' };
    if (typeof g.respondToPartyInvite !== 'function') return { ok: false, reason: 'Resposta indisponível' };
    g.respondToPartyInvite(true, true);
    return { ok: true, sent: true };
  }
  if (command?.type === 'party-follow-leader') {
    if (!party || party.leaderId === playerId || party.leaderId !== command.leaderId
        || !members.some(m => m.id === command.leaderId && norm(m.name) === norm(command.leaderName)))
      return { ok: false, reason: 'Líder escolhido não confere com a party' };
    if (typeof g.setPartyFollowLeader !== 'function')
      return { ok: false, reason: 'Acompanhamento do líder indisponível' };
    g.setPartyFollowLeader(true);
    return { ok: true, sent: true };
  }
  if (command?.type === 'party-costs-offer') {
    if (!party || party.leaderId !== playerId || members.length < 2)
      return { ok: false, reason: 'Party do líder ainda incompleta' };
    if (party.sharedCosts?.active === true) return { ok: true, already: true };
    if (party.sharedCosts?.offerPending === true) return { ok: true, pending: true };
    if (typeof g.offerPartyCosts !== 'function')
      return { ok: false, reason: 'Rateio indisponível' };
    g.offerPartyCosts();
    return { ok: true, sent: true };
  }
  if (command?.type === 'party-costs-accept') {
    if (!party || party.leaderId === playerId ||
        !members.some(m => m.id === party.leaderId && norm(m.name) === norm(command.leaderName)))
      return { ok: false, reason: 'Líder do rateio não confere com a party' };
    if (!partyCostsOffer || partyCostsOffer.kind !== 'on' ||
        norm(partyCostsOffer.fromName) !== norm(command.leaderName))
      return { ok: false, reason: 'Proposta de rateio do líder não encontrada' };
    if (typeof g.respondToPartyCosts !== 'function')
      return { ok: false, reason: 'Aceite do rateio indisponível' };
    g.respondToPartyCosts(true);
    return { ok: true, sent: true };
  }
  if (command?.type === 'hunt-accept') {
    if (!party || !members.some(m => norm(m.name) === norm(command.leaderName)))
      return { ok: false, reason: 'Líder não está na party' };
    if (teamInvite && teamInvite.canAnswer && norm(teamInvite.leaderName) === norm(command.leaderName)
        && teamInvite.huntId === command.huntId) {
      if (typeof g.respondToHuntTeamInvite !== 'function') return { ok: false, reason: 'Resposta indisponível' };
      g.respondToHuntTeamInvite(true); return { ok: true, sent: true, kind: 'team' };
    }
    if (leaderInvite && norm(leaderInvite.leaderName) === norm(command.leaderName)
        && leaderInvite.huntId === command.huntId) {
      if (typeof g.respondToLeaderHuntInvite !== 'function') return { ok: false, reason: 'Resposta indisponível' };
      g.respondToLeaderHuntInvite(true); return { ok: true, sent: true, kind: 'leader' };
    }
    return { ok: false, reason: 'Convite da caçada escolhida não encontrado' };
  }
  if (command?.type === 'stop-training') {
    if (command.character !== me.name) return { ok: false, reason: 'Personagem escolhido não confere' };
    if (!call('inTraining')) return { ok: true, already: true };
    const stop = ['stopTraining', 'endTraining', 'cancelTraining'].find(name => typeof g[name] === 'function');
    if (stop) { g[stop](); return { ok: true, sent: true }; }
    const buttons = [...(root.document?.querySelectorAll('button, [role="button"]') || [])]
      .filter(el => !el.disabled && !el.hidden &&
        (!root.getComputedStyle || root.getComputedStyle(el).display !== 'none') &&
        /^(?:parar|encerrar|cancelar)\s+(?:o\s+)?treino(?:\s+online)?$|^(?:stop|end|leave)\s+(?:online\s+)?training$/i.test((el.textContent || '').trim()));
    if (buttons.length !== 1) return { ok: false, reason: 'Controle para encerrar treino não identificado' };
    buttons[0].click(); return { ok: true, sent: true };
  }
  if (command?.type === 'start-training') {
    if (command.character !== me.name) return { ok: false, reason: 'Personagem escolhido não confere' };
    if (call('inTraining')) return { ok: true, already: true };
    if (!call('inCity') || inHunt || call('inArena') || call('inDailyBoss') || call('inRaid'))
      return { ok: false, reason: 'Personagem não está livre na cidade' };
    const allowed = ['axe', 'sword', 'club', 'distance', 'magic', 'shielding', 'fist'];
    let skill = command.skill;
    if (skill === 'auto') {
      const value = norm(`${weapon?.kind || ''} ${weapon?.name || ''}`);
      if (/\baxe\b|\bhatchet\b/.test(value)) skill = 'axe';
      else if (/\bsword\b|\bblade\b|\bsabre\b/.test(value)) skill = 'sword';
      else if (/\bclub\b|\bmace\b|\bhammer\b/.test(value)) skill = 'club';
      else if (/\bbow\b|\bcrossbow\b|\bspear\b|\bdistance\b/.test(value)) skill = 'distance';
      else if (/\bwand\b|\brod\b|\bstaff\b|\bmagic\b/.test(value)) skill = 'magic';
      else if (/sorcerer|druid/.test(norm(stats.vocation))) skill = 'magic';
      else if (/paladin/.test(norm(stats.vocation))) skill = 'distance';
    }
    if (!allowed.includes(skill)) return { ok: false, reason: 'Skill da arma não identificada; escolha a skill no Auto Hunt' };
    if (typeof g.startTraining !== 'function') return { ok: false, reason: 'Treino online indisponível' };
    g.startTraining('online', skill, false);
    return { ok: true, sent: true, skill };
  }
  if (command?.type === 'start-hunt') {
    const selected = catalog.find(h => h.id === command.huntId);
    if (!selected || !Number.isInteger(command.tier) || !selected.tiers?.[command.tier])
      return { ok: false, reason: 'Caçada ou tier não encontrado no catálogo' };
    if (inHunt) return { ok: false, reason: 'Personagem já está em caçada' };
    if (call('inArena') || call('inDailyBoss') || call('inRaid'))
      return { ok: false, reason: 'Personagem está em outra aventura' };
    if (call('huntPending')) return { ok: false, reason: 'Entrada de caçada pendente' };
    if (status.warning) return { ok: false, reason: 'Aviso do jogo pendente' };
    const expected = Array.isArray(command.memberNames) ? command.memberNames.map(norm) : [];
    if (command.withTeam) {
      const actual = members.map(m => norm(m.name)).sort();
      const wanted = [norm(me.name), ...expected].sort();
      if (!party || party.leaderId !== playerId || actual.length !== wanted.length
          || actual.some((name, i) => name !== wanted[i]))
        return { ok: false, reason: 'Membros ou líder da party não conferem' };
    } else if (party && members.length > 1) {
      return { ok: false, reason: 'Conta está em party; início solo bloqueado' };
    }
    if (typeof g.startHunt !== 'function') return { ok: false, reason: 'Início indisponível' };
    g.startHunt(selected.id, command.tier, !!command.withTeam);
    return { ok: true, sent: true };
  }
  return { ok: false, reason: 'Comando desconhecido' };
}
if (typeof module !== 'undefined' && module.exports) module.exports = autoHuntPage;
else globalThis.AutoHuntPageCommand = autoHuntPage;
