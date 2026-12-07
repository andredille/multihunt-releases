// Fase 2: assistente de caçada (fraquezas, set, grupo) e monitor de leilão.
// Tudo aqui é SOMENTE LEITURA: o app lê o que o jogo mostra e sugere.
// Ele nunca clica, nunca usa magias e nunca compra/vende por você.
'use strict';

const Tools = (() => {
  const EL = ['fisico', 'fogo', 'terra', 'energia', 'gelo', 'sagrado', 'morte'];
  const EL_NAME = { fisico: 'Físico', fogo: 'Fogo', terra: 'Terra', energia: 'Energia', gelo: 'Gelo', sagrado: 'Sagrado', morte: 'Morte', lifedrain: 'Life Drain', manadrain: 'Mana Drain', afogamento: 'Afogamento' };
  const EL_ICON = { fisico: '🛡️', fogo: '🔥', terra: '🌿', energia: '⚡', gelo: '❄️', sagrado: '✨', morte: '💀', lifedrain: '🩸', manadrain: '💧', afogamento: '🌊' };
  const LABEL_TO_EL = { 'físico': 'fisico', 'fisico': 'fisico', 'fogo': 'fogo', 'terra': 'terra', 'energia': 'energia', 'gelo': 'gelo', 'sagrado': 'sagrado', 'morte': 'morte', 'life drain': 'lifedrain', 'lifedrain': 'lifedrain' };
  const VOC = { K: 'Knight', P: 'Paladin', S: 'Sorcerer', D: 'Druid' };
  const MAX_ITEMS = 10;
  // Caçadas vistas no catálogo do Huntera (o app aprende as outras sozinho ao abrir o catálogo).
  const SEED_HUNTS = {
    'Rat Cellars': ['Rat'], 'Spider Nest': ['Spider'], 'Troll Hills': ['Troll'], 'Swamp Troll Cave': ['Swamp Troll'],
    'Orc Camp': ['Orc'], 'Folda Icefields': ['Frost Troll', 'Winter Wolf', 'Polar Bear']
  };

  let DB = null;
  let tab = null; // 'hunt' | 'auction' | null
  let lastAuctionSeen = null; // { name, dom, accId, at }
  const fmt = (n) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('pt-BR'));
  const num = (v) => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && /^\s*-?[\d.,]+\s*$/.test(v)) return Number(v.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
    return NaN;
  };

  // ------------------------------------------------------------------ estado
  function T() {
    if (!cfg.tools || typeof cfg.tools !== 'object' || Array.isArray(cfg.tools)) cfg.tools = {};
    const t = cfg.tools;
    if (!Array.isArray(t.party)) t.party = [];
    t.hunts = Object.assign({}, SEED_HUNTS,
      t.hunts && typeof t.hunts === 'object' && !Array.isArray(t.hunts) ? t.hunts : {});
    if (!t.bestiary || typeof t.bestiary !== 'object' || Array.isArray(t.bestiary)) t.bestiary = {};
    if (!t.hunt || typeof t.hunt !== 'object' || Array.isArray(t.hunt))
      t.hunt = { name: 'Folda Icefields', monsters: SEED_HUNTS['Folda Icefields'].slice() };
    if (t.weightHp === undefined) t.weightHp = true;
    if (t.autoHunt === undefined) t.autoHunt = true;
    if (!t.auction || typeof t.auction !== 'object' || Array.isArray(t.auction))
      t.auction = { items: [], intervalMin: 5 };
    if (!Array.isArray(t.auction.items)) t.auction.items = [];
    // versões antigas guardavam um "molde" da requisição de preços: apagado (não usamos mais a rede das abas)
    if (!t.netPurged) { for (const it of t.auction.items) { delete it.tpl; delete it.accountId; } t.netPurged = true; }
    return t;
  }

  function mon(name) {
    if (!name || !DB) return null;
    const k = name.trim().toLowerCase();
    const base = DB.monsters[k];
    const game = T().bestiary[k];
    if (!base && !game) return null;
    return {
      name: base?.name || name,
      hp: base?.hp ?? null,
      xp: base?.xp ?? null,
      recebe: Object.assign({}, base?.recebe || {}, game?.recebe || {}),
      ataca: base?.ataca || {},
      fromGame: !!game
    };
  }

  // ------------------------------------------------------------------ leitura da tela (scanner)
  function parsePage(text) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const out = {};
    const isMon = (l) => !!(DB && l.length <= 40 && DB.monsters[l.toLowerCase()]);

    // Bestiary / tooltip "DANO RECEBIDO"
    const best = [];
    lines.forEach((l, i) => {
      if (!/RESIST[ÊE]NCIAS|DANO RECEBIDO/i.test(l)) return;
      const block = lines.slice(i + 1, i + 40).join('\n');
      const re = /(F[ií]sico|Fogo|Terra|Energia|Gelo|Sagrado|Morte|Life ?Drain)\s*(?:\n\s*)?(\d{1,3})\s*%/gi;
      const recebe = {}; let m;
      while ((m = re.exec(block))) {
        const k = LABEL_TO_EL[m[1].toLowerCase().replace(/\s+/, ' ')];
        if (k && recebe[k] === undefined) recebe[k] = Number(m[2]);
      }
      if (Object.keys(recebe).length < 6) return;
      let name = null;
      for (let j = i - 1; j >= Math.max(0, i - 80); j--) if (isMon(lines[j])) { name = lines[j]; break; }
      if (name) best.push({ name, recebe });
    });
    if (best.length) out.bestiary = best;

    // Leilão
    const iBuy = lines.findIndex((l) => /^ORDENS DE COMPRA$/i.test(l));
    const iSell = lines.findIndex((l) => /^OFERTAS DE VENDA$/i.test(l));
    if (iBuy >= 0 && iSell > iBuy) {
      let item = null;
      for (let i = 0; i < iBuy; i++) {
        const m = lines[i].match(/^(.*?)\s*Você tem\s*\d+/i);
        if (m) { item = m[1].trim() || lines[i - 1]; break; }
      }
      if (item) {
        const buy = parseOrders(lines.slice(iBuy + 1, iSell)).sort((a, b) => b.price - a.price);
        const sell = parseOrders(lines.slice(iSell + 1, iSell + 400)).sort((a, b) => a.price - b.price);
        out.auction = { item, buy, sell };
      }
    }

    // Catálogo de caçadas: "Nome da caçada" seguido de "Monstro, Monstro"
    if (/caçadas disponíveis|Buscar caçadas/i.test(text)) {
      const hunts = {};
      lines.forEach((l, i) => {
        if (i === 0) return;
        const parts = l.split(/\s*,\s*/).filter(Boolean);
        if (!parts.length || !parts.every(isMon)) return;
        const prev = lines[i - 1];
        if (isMon(prev) || prev.length > 40 || /\d/.test(prev)) return;
        hunts[prev] = parts.map((p) => mon(p).name);
      });
      if (Object.keys(hunts).length) out.hunts = hunts;
    } else if (!out.auction && !out.bestiary) {
      // Dentro de uma caçada (ou outra tela): monstros com nome visível
      const seen = [...new Set(lines.filter(isMon).map((l) => mon(l).name))];
      if (seen.length) out.screenMonsters = seen;
    }
    return out;
  }

  function parseOrders(blockLines) {
    const isNum = (s) => /^\d{1,3}(\.\d{3})+$|^\d+$/.test(s);
    const toks = blockLines.flatMap((l) => l.split('\t')).map((s) => s.trim()).filter(Boolean)
      .filter((s) => !/^(COMPRADOR|VENDEDOR|QTD|PREÇO|PRECO|TOTAL)$/i.test(s));
    const rows = [];
    for (let i = 0; i + 3 < toks.length + 0; i++) {
      if (!isNum(toks[i]) && isNum(toks[i + 1]) && isNum(toks[i + 2]) && isNum(toks[i + 3])) {
        rows.push({ who: toks[i], qty: num(toks[i + 1]), price: num(toks[i + 2]) });
        i += 3;
      }
    }
    return rows;
  }

  async function scanTick() {
    if (!DB || !cfg) return;
    const ids = cfg.ui.mode === 'grid' ? gridAccounts().map((a) => a.id) : [cfg.ui.activeId];
    for (const id of ids) {
      const wv = panes.get(id)?.wv;
      if (!wv) continue;
      let text;
      try { text = await wv.executeJavaScript('document.body ? document.body.innerText.slice(0, 300000) : ""'); } catch { continue; }
      if (!text) continue;
      handleScan(id, wv, parsePage(text));
      if (typeof Chars !== 'undefined') await Chars.scan(id, wv, text);
    }
  }

  function handleScan(accId, wv, r) {
    const t = T();
    let changed = false;
    if (r.bestiary) {
      for (const b of r.bestiary) {
        const k = b.name.toLowerCase();
        if (JSON.stringify(t.bestiary[k]?.recebe) !== JSON.stringify(b.recebe)) {
          t.bestiary[k] = { recebe: b.recebe, t: Date.now() };
          changed = true;
        }
      }
    }
    if (r.hunts) {
      for (const [name, ms] of Object.entries(r.hunts)) {
        if (JSON.stringify(t.hunts[name]) !== JSON.stringify(ms)) { t.hunts[name] = ms; changed = true; }
      }
    }
    if (r.screenMonsters && t.autoHunt && !bridgeReady.get(accId)) {
      const same = JSON.stringify([...r.screenMonsters].sort()) === JSON.stringify([...t.hunt.monsters].sort());
      if (!same) {
        const known = Object.entries(t.hunts).find(([, ms]) => JSON.stringify([...ms].sort()) === JSON.stringify([...r.screenMonsters].sort()));
        t.hunt = { name: known ? known[0] : 'Detectada na tela', monsters: r.screenMonsters, auto: true };
        changed = true;
      }
    }
    if (r.auction) onAuctionSeen(accId, wv, r.auction);
    if (changed) { save(); if (tab) render(); }
  }

  // ------------------------------------------------------------------ análise da caçada
  function huntAnalysis(names) {
    const t = T();
    const ms = (names || t.hunt.monsters).map(mon).filter(Boolean);
    const weights = ms.map((m) => (t.weightHp ? Math.max(1, m.hp || 1) : 1));
    const W = weights.reduce((a, b) => a + b, 0) || 1;
    const score = {};
    for (const e of EL) score[e] = ms.reduce((acc, m, i) => acc + (m.recebe[e] ?? 100) * weights[i], 0) / W;
    const ranking = EL.slice().sort((a, b) => score[b] - score[a]);
    const danger = {};
    for (const m of ms) for (const [e, d] of Object.entries(m.ataca)) danger[e] = Math.max(danger[e] || 0, d);
    const dangerList = Object.entries(danger).sort((a, b) => b[1] - a[1]);
    return { ms, score, ranking, dangerList };
  }

  // nome do jogo (ex.: "stone-shower-rune") para comparar com as magias que o personagem já usa
  const slug = (s, isRune) => s.nome.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + (isRune ? '-rune' : '');
  let KNOWN = null;
  function bestFor(list, voc, level, ml, alvo, score) {
    const isRune = list === DB.spells.runas;
    return list
      .filter((s) => s.voc.includes(voc) && s.nivel <= level && (!s.ml || !ml || s.ml <= ml) && (!alvo || s.alvo === alvo))
      .map((s) => ({ ...s, mult: score[s.el] ?? 100, known: !!(KNOWN && KNOWN.includes(slug(s, isRune))) }))
      .sort((a, b) => (b.mult + (b.known ? 3 : 0)) - (a.mult + (a.known ? 3 : 0)) || b.nivel - a.nivel)[0] || null;
  }

  function recommend(member, an, party) {
    const S = DB.spells;
    KNOWN = member.known || null;
    const v = member.voc, lvl = Number(member.level) || 1, ml = Number(member.ml) || 0;
    const area = an.ms.length > 1 || party.length > 1;
    const r = {
      unico: bestFor(S.ataque, v, lvl, ml, 'unico', an.score),
      area: bestFor(S.ataque, v, lvl, ml, 'area', an.score),
      runa: bestFor(S.runas, v, lvl, ml, area ? 'area' : null, an.score) || bestFor(S.runas, v, lvl, ml, null, an.score),
      runaUnico: bestFor(S.runas, v, lvl, ml, 'unico', an.score),
      def: []
    };
    const pick = (tipo) => S.defesa.filter((d) => d.tipo === tipo && d.voc.includes(v) && d.nivel <= lvl).sort((a, b) => b.nivel - a.nivel)[0];
    const escudo = pick('escudo'); if (escudo) r.def.push(escudo);
    const cura = pick('cura'); if (cura) r.def.push(cura);
    const top = an.dangerList[0];
    if (top && S.curas_condicao[top[0]] && S.curas_condicao[top[0]].nivel <= lvl) r.cond = S.curas_condicao[top[0]];
    if (party.length > 1) {
      const g = pick('grupo'); if (g) r.def.push(g);
      if (v === 'D') { const cg = pick('cura_grupo'); if (cg) r.def.push(cg); }
      if (v === 'K') { const b = pick('bloqueio'); if (b) r.def.push(b); }
    }
    const uh = S.defesa.find((d) => d.tipo === 'cura_runa' && d.nivel <= lvl);
    const hasHealer = party.some((p) => p.voc === 'D' && p !== member);
    if (uh && (party.length === 1 || !hasHealer) && v !== 'D') r.def.push(uh);
    return r;
  }

  // Set recomendado automático para a conta: usa vocação/nível/ML lidos do jogo e a caçada atual da conta.
  function autoSet(accountId) {
    if (!DB || typeof Chars === 'undefined') return null;
    const c = Chars.record(accountId);
    const voc = c && Chars.vocCode(c.voc || '');
    if (!voc || voc === 'M' || !c.level) return null;
    const names = c.huntMonsters && c.huntMonsters.length ? c.huntMonsters : null;
    const an = huntAnalysis(names);
    if (!an.ms.length) return null;
    const party = T().party.filter((p) => p.accountId === accountId);
    const member = { voc, level: c.level, ml: c.skills?.['Magic Level']?.lv || 0, known: c.knownSpells || null };
    return { r: recommend(member, an, party.length ? party : [member]), an, hunt: c.huntName || T().hunt.name };
  }

  function setLabel(accountId) {
    const m = T().party.find((p) => p.accountId === accountId && p.useSet && p.set);
    if (m) return m.set;
    const a = autoSet(accountId);
    if (!a) return '';
    return [a.r.unico, a.r.area, a.r.runa].filter(Boolean).map((s) => s.palavras || s.nome).join(' · ');
  }

  // ------------------------------------------------------------------ leilão
  // Os preços vêm só da leitura do próprio jogo (consulta somente leitura pela ponte, ou a tela do
  // leilão aberta). O app NÃO observa o tráfego de rede das abas: logins, senhas, cookies e tokens
  // das contas nunca passam pelo MultiHunt.
  function findItem(name) {
    return T().auction.items.find((i) => i.name.toLowerCase() === String(name).toLowerCase());
  }

  // ------------------------------------------------------------------ histórico do leilão compartilhado
  // Envia os preços que o app já lê (e, 1× por hora, o valor de referência do leilão de todos os itens).
  // Quem começa a monitorar um item recebe na hora o histórico de 24 h, 7 e 30 dias de toda a comunidade.
  const Shared = (() => {
    const q = new Map(); // id -> {id, name, sell, buy}
    let lastPing = 0, refsBusy = false;
    function queue(id, name, data) {
      if (!id || !data) return;
      const sell = (data.sell || [])[0]?.price ?? null, buy = (data.buy || [])[0]?.price ?? null;
      if (sell == null && buy == null) return;
      q.set(id, { id, name, sell, buy });
    }
    async function flush() {
      if (!Lic.pro || (!q.size && Date.now() - lastPing < 10 * 60000)) return;
      const offers = [...q.values()].slice(0, 60);
      for (const o of offers) q.delete(o.id);
      lastPing = Date.now();
      const r = await window.api.lic.auction('ingest', { offers });
      if (r && r.error) { for (const o of offers) if (!q.has(o.id)) q.set(o.id, o); return; }
      if (r && r.refsNeeded && !refsBusy) {
        const acc = bridgeAccount();
        const wv = acc && panes.get(acc.id)?.wv;
        if (!wv) return;
        refsBusy = true;
        try {
          const refs = await wv.executeJavaScript('window.__huntera && window.__huntera.auctionRefs ? window.__huntera.auctionRefs() : null');
          if (Array.isArray(refs) && refs.length) await window.api.lic.auction('refs', { refs });
        } catch {} finally { refsBusy = false; }
      }
    }
    // busca o histórico da comunidade dos itens monitorados (no máximo a cada 20 min por faixa)
    async function load(range, force) {
      if (!Lic.pro) return;
      const items = T().auction.items.filter((it) => force || !it.shared || !it.shared[range] || Date.now() - it.shared[range].at > 20 * 60000);
      if (!items.length) return;
      const r = await window.api.lic.auction('history', { range, ids: items.map((i) => i.itemId).filter(Boolean), names: items.map((i) => i.name) });
      if (!r || !Array.isArray(r.items)) return;
      for (const it of items) {
        const x = r.items.find((y) => (it.itemId && y.id === it.itemId) || String(y.name).toLowerCase() === it.name.toLowerCase());
        it.shared = it.shared || {};
        it.shared[range] = { at: Date.now(), points: x ? x.points : [] };
        if (x && !it.itemId) it.itemId = x.id;
      }
      save();
      if (tab === 'auction') render();
    }
    return { queue, flush, load };
  })();

  function recordPrices(item, data, source) {
    const b = data.buy[0]?.price ?? null;
    const s = data.sell[0]?.price ?? null;
    const h = item.history || (item.history = []);
    const last = h[h.length - 1];
    if (!last || last.b !== b || last.s !== s || Date.now() - last.t > 10 * 60000) {
      h.push({ t: Date.now(), b, s });
      const cut = Date.now() - 3 * 86400000; // detalhado: últimos 3 dias
      while (h.length > 50 && h[0].t < cut) h.shift();
      if (h.length > 800) h.splice(0, h.length - 800);
    }
    // resumo diário (até 90 dias) para os gráficos de 7 e 30 dias
    const day = new Date().toISOString().slice(0, 10);
    const d = item.daily || (item.daily = []);
    let cur = d[d.length - 1];
    if (!cur || cur.d !== day) { cur = { d: day, n: 0, bSum: 0, bN: 0, sSum: 0, sN: 0, bMin: null, bMax: null, sMin: null, sMax: null }; d.push(cur); if (d.length > 90) d.shift(); }
    cur.n++;
    if (b != null) { cur.bSum += b; cur.bN++; cur.bMin = cur.bMin == null ? b : Math.min(cur.bMin, b); cur.bMax = Math.max(cur.bMax ?? b, b); }
    if (s != null) { cur.sSum += s; cur.sN++; cur.sMin = cur.sMin == null ? s : Math.min(cur.sMin, s); cur.sMax = Math.max(cur.sMax ?? s, s); }
    if (source !== 'tela') Shared.queue(item.itemId, item.name, data);
    Object.assign(item, { buy: b, sell: s, buyQty: data.buy[0]?.qty ?? null, sellQty: data.sell[0]?.qty ?? null, nBuy: data.buy.length, nSell: data.sell.length, updated: Date.now(), source, error: null });
    checkAlerts(item);
  }

  // média do menor preço de venda nos últimos 7 dias (sem contar hoje, para não comparar com o próprio preço)
  function avgSell7(item) {
    const today = new Date().toISOString().slice(0, 10);
    const d = (item.daily || []).filter((x) => x.d !== today && x.sN).slice(-7);
    if (d.length < 2) return null;
    return d.reduce((a, x) => a + x.sSum / x.sN, 0) / d.length;
  }

  function checkAlerts(item) {
    const hit = [];
    if (item.alertSellBelow && item.sell != null && item.sell <= item.alertSellBelow) hit.push(`venda a ${fmt(item.sell)} (≤ ${fmt(item.alertSellBelow)})`);
    if (item.alertBuyAbove && item.buy != null && item.buy >= item.alertBuyAbove) hit.push(`compra a ${fmt(item.buy)} (≥ ${fmt(item.alertBuyAbove)})`);
    if (item.alertDropPct && item.sell != null) {
      const avg = avgSell7(item);
      if (avg && item.sell <= avg * (1 - item.alertDropPct / 100)) hit.push(`venda a ${fmt(item.sell)}, ${Math.round((1 - item.sell / avg) * 100)}% abaixo da média de 7 dias (${fmt(Math.round(avg))})`);
    }
    const key = hit.join('|');
    if (hit.length && item.alertKey !== key) {
      if (typeof Chars !== 'undefined') Chars.pushAlert(null, 'leilao', `Leilão: ${item.name} — ${hit.join(' · ')}`, true);
      else { try { new Notification('Leilão: ' + item.name, { body: hit.join(' · ') }); } catch {} }
    }
    item.alertKey = key;
    item.alerting = hit.length > 0;
  }

  async function onAuctionSeen(accId, wv, dom) {
    lastAuctionSeen = { name: dom.item, dom, accId, at: Date.now() };
    const item = findItem(dom.item);
    if (item) {
      recordPrices(item, dom, 'tela');
      save();
    }
    if (tab === 'auction') render();
  }

  async function auctionTick() {
    if (!DB || !cfg) return;
    const a = T().auction;
    if (!a.items.length) return;
    // consulta direta pelo jogo (somente leitura)
    const acc = bridgeAccount();
    if (acc && Date.now() - (a.lastRun || 0) >= a.intervalMin * 60000) await bridgeMarket(acc);
  }

  function bridgeAccount() {
    // 90 s: no celular em segundo plano as contas são lidas 1x por minuto (antes o leilão parava)
    return cfg.accounts.find((x) => panes.get(x.id)?.wv && bridgeReady.get(x.id) && Date.now() - bridgeReady.get(x.id) < 90000) || null;
  }

  let marketRunning = false;
  async function bridgeMarket(acc) {
    if (marketRunning) return;
    marketRunning = true;
    const a = T().auction;
    a.lastRun = Date.now();
    const wv = panes.get(acc.id).wv;
    let r;
    try { r = await wv.executeJavaScript(`window.__huntera.market(${JSON.stringify(a.items.map((i) => i.name))})`); } catch (e) { r = { error: String(e.message || e) }; }
    if (r && r.busy) {
      a.lastRun = Date.now() - a.intervalMin * 60000 + 60000; // leilão aberto na tela: tenta de novo em 1 min
      a.note = 'Leilão aberto no jogo; os preços da tela são usados e a consulta automática volta em 1 min.';
    } else if (r && r.ok) {
      a.note = null;
      if (r.catalog && r.catalog.length) a.catalog = r.catalog;
      for (const it of a.items) {
        const x = r.items[it.name];
        if (!x) continue;
        if (x.error) { it.error = x.error; continue; }
        if (x.name && x.name !== it.name && x.name.toLowerCase() === it.name.toLowerCase()) it.name = x.name;
        if (x.icon) it.icon = x.icon;
        if (x.info) it.info = x.info;
        if (x.itemId) it.itemId = x.itemId;
        recordPrices(it, x, 'auto');
        it.lastAuto = Date.now();
      }
    } else {
      for (const it of a.items) it.error = (r && r.error) || 'falha na consulta';
    }
    marketRunning = false;
    save();
    if (tab === 'auction') render();
  }

  // ------------------------------------------------------------------ ponte com o jogo (estado direto, somente leitura)
  const EL_GAME = { physical: 'fisico', fire: 'fogo', earth: 'terra', energy: 'energia', ice: 'gelo', holy: 'sagrado', death: 'morte', lifedrain: 'lifedrain' };
  function recebeFrom(elements) {
    const r = {};
    for (const [k, v] of Object.entries(elements || {})) { const e = EL_GAME[k.toLowerCase()]; if (e) r[e] = 100 - Number(v); }
    for (const e of EL) if (r[e] === undefined) r[e] = 100;
    return r;
  }
  const bridgeReady = new Map(); // accId -> hora do último resumo
  const bossAsked = new Map();
  let bridgeTicks = 0;
  let bridgeRequest = null;

  function ensureBridge() {
    if (DB?.bridge) return Promise.resolve(true);
    if (!DB || !Lic.pro) return Promise.resolve(false);
    if (bridgeRequest) return bridgeRequest;
    let timer;
    const request = Promise.resolve().then(() => window.api.lic.premium()).then(code => {
      if (typeof code === 'string' && code) DB.bridge = code;
      return !!DB.bridge;
    }).catch(() => false);
    bridgeRequest = Promise.race([request, new Promise(resolve => {
      timer = setTimeout(() => resolve(false), 12000);
    })]).finally(() => { clearTimeout(timer); bridgeRequest = null; });
    return bridgeRequest;
  }

  async function bridgeTick() {
    if (!DB || !DB.bridge || !cfg) { window.AutoHuntAlpha?.record(null,null); window.HuntDiagnostics?.record(null, null, "bridge-unavailable"); return; }
    const t = T();
    let changed = false;
    // no celular: catálogo a cada 5 min e contas fora de foco a cada 45 s (menos processamento e memória)
    const mobile = !!window.__mhMobile;
    const withCatalog = bridgeTicks++ % (mobile ? 60 : 12) === 0;
    const every = mobile ? 9 : 3;
    for (const a of cfg.accounts) {
      const wv = panes.get(a.id)?.wv;
      if (!wv) { window.AutoHuntAlpha?.record(a.id,null); continue; }
      // modo leve: contas fora de foco são lidas a cada 15 s (em vez de 5 s)
      // com mais de 4 contas também: ler todas a cada 5 s pesa demais
      if ((cfg.ui.lite || cfg.accounts.length > 4 || mobile) && a.id !== cfg.ui.activeId &&
          !window.AutoHuntAlpha?.wantsAccount?.(a.id) && bridgeTicks % every !== 1 && !withCatalog) continue;
      let snap;
      const opts = { catalog: withCatalog, want: typeof Chars !== 'undefined' ? Chars.wantIcons(a.id) : [], diff: mobile };
      try {
        const readInventory = window.AutoHuntInventory.toString();
        snap = await wv.executeJavaScript(DB.bridge + `\n;(() => {
          const bridge = window.__huntera, state = bridge?.state;
          const value = bridge?.snapshot(${JSON.stringify(opts)});
          if (!value?.logged) return value;
          let carried;
          try { carried = (${readInventory})(typeof state?.inventory === 'function' ? state.inventory() : null); }
          catch { carried = { ok: false, reason: 'Erro ao ler mochila' }; }
          let training = null;
          try { training = typeof state?.inTraining === 'function' ? !!state.inTraining() : null; } catch {}
          return { ...value, carried, training };
        })()`);
      } catch { window.AutoHuntAlpha?.record(a.id,null); window.HuntDiagnostics?.record(a.id, null, "snapshot-error"); continue; }
      window.AutoHuntAlpha?.record(a.id,snap);
      window.MultiHuntSync?.record?.(a.id,snap);
      window.HuntDiagnostics?.record(a.id, snap, snap?.logged ? "ok" : "not-logged");
      if (!snap || !snap.logged) continue;
      bridgeReady.set(a.id, Date.now());
      if (snap.huntCatalog) {
        for (const h of snap.huntCatalog) {
          const names = h.monsters.map((m) => m.name);
          if (JSON.stringify(t.hunts[h.name]) !== JSON.stringify(names)) { t.hunts[h.name] = names; changed = true; }
          for (const m of h.monsters) {
            const k = m.name.toLowerCase(), rc = recebeFrom(m.elements);
            if (JSON.stringify(t.bestiary[k]?.recebe) !== JSON.stringify(rc)) { t.bestiary[k] = { recebe: rc, t: Date.now(), src: 'jogo' }; changed = true; }
          }
        }
      }
      if (snap.hunt) {
        for (const m of snap.hunt.monsters) {
          const k = m.name.toLowerCase(), rc = recebeFrom(m.elements);
          if (JSON.stringify(t.bestiary[k]?.recebe) !== JSON.stringify(rc)) { t.bestiary[k] = { recebe: rc, t: Date.now(), src: 'jogo' }; changed = true; }
        }
      }
      // caçada atual (dentro da caçada) ou a que está aberta na janela de caçadas do jogo
      // o que está aberto na tela (caçada, arena) tem prioridade sobre a caçada em andamento
      const sh = snap.screenHunt || snap.hunt;
      if (sh && a.id === cfg.ui.activeId && t.autoHunt) {
        if (snap.screenHunt) for (const m of snap.screenHunt.monsters) {
          const k = m.name.toLowerCase(), rc = recebeFrom(m.elements);
          const from = snap.screenHunt.wiki ? 'tibiawiki' : 'jogo';
          if (!t.bestiary[k] || t.bestiary[k].src !== from || JSON.stringify(t.bestiary[k].recebe) !== JSON.stringify(rc)) { t.bestiary[k] = { recebe: rc, t: Date.now(), src: from }; changed = true; }
        }
        const names = sh.pull && sh.pull.length ? sh.pull : sh.monsters.map((m) => m.name);
        const onScreen = sh === snap.screenHunt;
        const tierName = onScreen ? sh.tierName : (snap.huntInfo && snap.huntInfo.tierName);
        const label = sh.name + (tierName ? ` · ${tierName}` : '');
        const src = onScreen ? (sh.boss ? 'boss' : sh.arena ? 'arena na tela' : 'selecionada na tela') : 'caçando';
        if (t.hunt.name !== label || t.hunt.src !== src || JSON.stringify(t.hunt.monsters) !== JSON.stringify(names)) {
          t.hunt = { name: label, base: sh.name, monsters: names, auto: true, src, wiki: sh.wiki || null };
          changed = true;
        }
      }
      if (snap.marketBrowse && snap.marketBrowse.name) {
        Shared.queue(snap.marketBrowse.itemId, snap.marketBrowse.name, snap.marketBrowse);
        const it = findItem(snap.marketBrowse.name);
        if (it) { recordPrices(it, snap.marketBrowse, 'tela'); changed = true; }
      }
      const asked = bossAsked.get(a.id) || 0;
      if (!snap.inBossFight && snap.bosses && (!snap.bosses.length || !snap.bossesAt || Date.now() - snap.bossesAt > 30 * 60000) && Date.now() - asked > 30 * 60000) {
        bossAsked.set(a.id, Date.now());
        wv.executeJavaScript('window.__huntera && window.__huntera.refreshBosses()').catch(() => {});
      }
      if (typeof Chars !== 'undefined') Chars.applySnapshot(a.id, snap);
      collectHunt(snap);
    }
    if (changed) { save(); if (tab) render(); refreshHeads(); }
    // O Chromium pode agrupar timers quando a janela RDP fica minimizada.
    // Decide logo após as leituras, antes que o snapshot expire.
    window.AutoHuntAlpha?.tick().catch(() => {});
  }

  // ------------------------------------------------------------------ interface
  function open(which) {
    tab = tab === which ? null : which;
    document.getElementById('tools').hidden = !tab;
    document.body.classList.toggle('tools-open', !!tab);
    document.getElementById('btnToolHunt').classList.toggle('on', tab === 'hunt');
    document.getElementById('btnToolAuction').classList.toggle('on', tab === 'auction');
    document.getElementById('btnToolLibrary').classList.toggle('on', tab === 'library');
    document.getElementById('btnToolChars').classList.toggle('on', tab === 'accounts');
    document.getElementById('btnToolAlerts').classList.toggle('on', tab === 'alerts');
    if (tab === 'auction') { const rs = new Set(T().auction.items.map((x) => x.range || '24h')); for (const r of rs) Shared.load(r); }
    if (tab === 'library') Library.open();
    render();
  }

  function render() {
    if (!tab || !DB) return;
    const body = document.getElementById('toolsBody');
    const scroll = body.scrollTop;
    document.getElementById('toolsTitle').textContent = tab === 'hunt' ? '⚔ Caçada' : tab === 'auction' ? '💰 Monitor de leilão' : tab === 'library' ? '📚 Biblioteca' : tab === 'alerts' ? '🔔 Alertas' : '👤 Contas';
    body.innerHTML = tab === 'hunt' ? huntHtml() : tab === 'auction' ? auctionHtml() : tab === 'library' ? Library.html() : tab === 'alerts' ? Chars.alertsHtml() : Chars.html();
    body.scrollTop = scroll;
  }

  function elBars(score, ranking) {
    const best = ranking[0];
    return ranking.map((e) => {
      const v = Math.round(score[e] * 10) / 10;
      return `<div class="elbar ${v > 100 ? 'weak' : ''} ${e === best ? 'best' : ''}"><span>${EL_ICON[e]}</span><span>${EL_NAME[e]}</span>
        <span class="bar"><i style="width:${Math.min(100, v / 1.2)}%"></i></span><span>${v}%</span></div>`;
    }).join('');
  }

  function huntHtml() {
    const t = T();
    const an = huntAnalysis();
    const huntOpts = Object.keys(t.hunts).sort().map((h) => `<option ${h === t.hunt.name ? 'selected' : ''}>${esc(h)}</option>`).join('');
    const isCustom = !t.hunts[t.hunt.name];
    const monChips = t.hunt.monsters.map((m, i) => {
      const d = mon(m);
      return `<span class="chip ${d?.fromGame ? 'game' : ''}" title="${d?.fromGame ? 'Valores lidos do Bestiary do jogo' : 'Valores do TibiaWiki'}">${esc(m)}${d ? '' : ' (?)'} <b data-act="rmMon" data-i="${i}">×</b></span>`;
    }).join('');

    const table = an.ms.length ? `<table class="mini"><tr><th>Monstro</th>${EL.map((e) => `<th title="${EL_NAME[e]}">${EL_ICON[e]}</th>`).join('')}</tr>
      ${an.ms.map((m) => `<tr><td>${esc(m.name)}${m.hp ? `<br><span class="hint">${fmt(m.hp)} HP</span>` : ''}</td>${EL.map((e) => {
        const v = m.recebe[e] ?? 100;
        return `<td class="${v > 100 ? 'w' : v < 100 ? 'r' : ''}">${v}</td>`;
      }).join('')}</tr>`).join('')}</table>
      <div class="hint">% de dano que o monstro recebe. Vermelho = fraqueza.</div>` : '<div class="hint">Adicione monstros para ver a análise.</div>';

    const best = an.ranking[0];
    const danger = an.dangerList.slice(0, 4).map(([e, d]) => `<span class="chip">${EL_ICON[e] || ''} ${EL_NAME[e] || e} até ${fmt(d)}</span>`).join('') || '<span class="hint">sem dados</span>';

    const members = t.party.map((p, i) => memberHtml(p, i, an)).join('') ||
      '<div class="hint">Adicione você (e o grupo, se for caçar em party) para receber o set recomendado.</div>';

    let roles = '';
    if (t.party.length > 1) {
      const has = (v) => t.party.some((p) => p.voc === v);
      roles = `<div class="hint" style="margin-top:6px">
        ${has('K') ? '🛡 Knight bloqueia (Protector / Challenge).' : '⚠ Sem knight: o grupo não tem quem bloqueie; prefira distância.'}<br>
        ${has('D') ? '💚 Druid cura o grupo (Heal Friend / Mass Healing).' : '⚠ Sem druid: todos devem levar Ultimate Healing Rune.'}<br>
        Party spells (nível 32+): Knight Train Party · Paladin Protect Party · Sorcerer Enchant Party · Druid Heal Party.</div>`;
    }

    return `
    <div class="card"><h4>Caçada</h4>
      ${t.hunt.auto && t.hunt.src === 'boss' ? `<div class="hint">👑 Boss: <b>${esc(t.hunt.name)}</b>${t.hunt.wiki && !t.hunt.wiki.missing ? ` · fraquezas obtidas da <a href="#" data-act="openWiki" data-url="${esc(t.hunt.wiki.url)}">TibiaWiki</a> (o Huntera não informa as do boss diário)${t.hunt.wiki.unsure ? '; a wiki marca alguns valores como estimados' : ''}` : ' · a TibiaWiki não tem as fraquezas deste boss'}</div>`
        : t.hunt.auto && t.hunt.src ? `<div class="hint">🎯 ${t.hunt.src === 'caçando' ? 'Caçada atual' : t.hunt.src === 'arena na tela' ? 'Arena aberta na janela do jogo' : 'Caçada aberta na janela do jogo'}: <b>${esc(t.hunt.name)}</b> · ${t.hunt.monsters.length} ${t.hunt.src === 'arena na tela' ? 'bosses' : 'monstros'}${t.hunt.src === 'selecionada na tela' ? ' do pull escolhido' : ''}</div>` : ''}
      <div class="row"><select class="grow" data-act="pickHunt">${isCustom ? `<option selected>${esc(t.hunt.name)}</option>` : ''}${huntOpts}</select></div>
      <div>${monChips}</div>
      <div class="row"><input class="grow" list="monList" placeholder="Adicionar monstro…" data-act="addMonInput"><button data-act="addMon">+</button></div>
      <datalist id="monList">${Object.values(DB.monsters).map((m) => `<option value="${esc(m.name)}">`).join('')}</datalist>
      <div class="row hint">
        <label><input type="checkbox" data-act="autoHunt" ${t.autoHunt ? 'checked' : ''}> Detectar monstros na tela do jogo</label>
        <label><input type="checkbox" data-act="weightHp" ${t.weightHp ? 'checked' : ''}> Pesar pela vida (HP)</label>
      </div>
      <div class="hint">Abra o catálogo de caçadas no jogo uma vez para o app aprender todas as caçadas (${Object.keys(t.hunts).length} conhecidas).</div>
    </div>

    ${communityHtml()}
    ${typeof Drops !== 'undefined' ? Drops.panel() : ''}

    <div class="card"><h4>Melhor elemento <span class="tag good">${best ? EL_ICON[best] + ' ' + EL_NAME[best] : ''}</span></h4>
      ${an.ms.length ? elBars(an.score, an.ranking) : ''}
    </div>

    <div class="card"><h4>Monstros</h4>${table}</div>

    <div class="card"><h4>Dano que você vai levar</h4>${danger}</div>

    <div class="card"><h4>Grupo / set recomendado <span>
        <button data-act="addMember">+ Jogador</button>
        <button data-act="addAccounts" title="Adiciona uma linha para cada conta aberta">+ Minhas contas</button></span></h4>
      ${members}${roles}
      <div class="hint" style="margin-top:6px">O app só <b>indica</b> o set. Ele não usa magias nem runas por você (isso seria bot e pode dar banimento). Marque "Mostrar na aba" para ver o set no topo da conta.</div>
    </div>`;
  }

  // ------------------------------------------------------------------ estatísticas da comunidade (caçadas de todos os usuários)
  const pending = new Map(); // personagem+início -> amostra mais recente
  const charHash = new Map();
  async function hashName(name) {
    if (charHash.has(name)) return charHash.get(name);
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('multihunt:' + name.toLowerCase()));
    const h = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
    charHash.set(name, h);
    return h;
  }
  async function collectHunt(snap) {
    const an = snap.analyzer, hi = snap.huntInfo;
    if (T().shareHunts === false || !an || !hi || !snap.name || !(an.durationMs >= 20 * 60000)) return;
    const startedAt = an.startedAt > 1.7e12 ? an.startedAt : Math.round((Date.now() - an.durationMs) / 600000) * 600000;
    const char = await hashName(snap.name);
    pending.set(char + ':' + startedAt, {
      char, startedAt, huntId: hi.id, huntName: hi.name, tier: hi.tier, tierName: hi.tierName, monsterCount: hi.monsterCount,
      mode: hi.mode, partySize: hi.partySize, partyVocs: hi.partyVocs || null, partyLevel: hi.partyLevel || null, vocation: snap.vocation, level: snap.level,
      durationMs: an.durationMs, experience: an.experience, rawExperience: an.rawExperience, loot: an.lootValue, waste: an.waste, kills: an.kills
    });
  }
  async function flushHunts() {
    if (!pending.size || T().shareHunts === false) return;
    const list = [...pending.values()];
    const r = await window.api.lic.huntSamples(list);
    if (r && r.ok) for (const x of list) { const k = x.char + ':' + x.startedAt; if (pending.get(k) === x) pending.delete(k); }
  }
  async function loadStats() {
    const r = await window.api.lic.huntStats();
    if (r && Array.isArray(r.rows)) { T().huntStats = { at: Date.now(), rows: r.rows, party: Array.isArray(r.party) ? r.party : [] }; save(); if (tab === 'hunt') render(); }
  }

  const kf = (v) => (v == null ? '—' : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)));
  function communityHtml() {
    const t = T();
    const rows = (t.huntStats && t.huntStats.rows) || [];
    const share = t.shareHunts !== false;
    const toggle = `<label class="hint"><input type="checkbox" data-act="shareHunts" ${share ? 'checked' : ''}> Compartilhar os resultados das minhas caçadas (sem o nome do personagem)</label>`;
    if (!rows.length) return `<div class="card"><h4>Médias da comunidade</h4><div class="hint">Ainda não há dados suficientes. Os resultados de caçadas de 20 min ou mais, de todos os usuários do MultiHunt, aparecem aqui.</div>${toggle}</div>`;
    const huntNames = [...new Set(rows.map((r) => r.hunt_name))].sort();
    // segue a caçada do painel; a escolhida na lista vale até a caçada mudar
    if (t.statsHuntFor !== t.hunt.name) { t.statsHunt = null; t.statsHuntFor = t.hunt.name; }
    // sem dados da caçada atual: não mostra outra sozinho (a pessoa pode escolher na lista)
    const cur = t.statsHunt && huntNames.includes(t.statsHunt) ? t.statsHunt : huntNames.includes(t.hunt.base || t.hunt.name) ? (t.hunt.base || t.hunt.name) : null;
    const mine = rows.filter((r) => r.hunt_name === cur).sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99) || a.mode.localeCompare(b.mode));
    const table = `<table class="mini stats"><tr><th>Nível da caçada</th><th>Modo</th><th>XP/h</th><th>Loot/h</th><th>Lucro/h</th><th>Jog.</th><th>Lv</th></tr>
      ${mine.map((r) => `<tr><td>${esc(r.tier_name || (r.tier != null ? 'Tier ' + (r.tier + 1) : '—'))}${r.monster_count ? ` <span class="hint">${r.monster_count} mob</span>` : ''}</td>
        <td>${r.mode === 'party' ? `👥 party <span class="hint">~${r.avg_party}</span>` : '👤 solo'}</td>
        <td title="XP base: ${kf(r.raw_xp_h)}/h">${kf(r.xp_h)}</td><td>${kf(r.loot_h)}</td><td class="${r.profit_h < 0 ? 'w' : 'r'}">${kf(r.profit_h)}</td>
        <td title="${r.samples} caçadas · ${r.hours} h">${r.players}</td><td>${r.min_level === r.max_level ? r.min_level : `${r.min_level}–${r.max_level}`}</td></tr>`).join('')}</table>`;
    // ranking para o nível da conta ativa
    const lvl = (typeof Chars !== 'undefined' && cfg.ui.activeId && (Chars.record(cfg.ui.activeId) || {}).level) || null;
    const near = lvl ? rows.filter((r) => r.min_level <= lvl * 1.25 && r.max_level >= lvl * 0.75) : rows;
    const top = (mode, key) => near.filter((r) => r.mode === mode).sort((a, b) => b[key] - a[key]).slice(0, 5)
      .map((r) => `<div class="eq"><span>${esc(r.hunt_name)} <span class="hint">${esc(r.tier_name || '')}</span></span><b>${kf(r[key])}/h</b></div>`).join('') || '<div class="hint">sem dados</div>';
    return `<div class="card"><h4>Médias da comunidade</h4>
      <div class="row"><select class="grow" data-act="statsHunt">${cur ? '' : `<option selected disabled>${esc(t.hunt.base || t.hunt.name || 'Caçada atual')} — sem dados ainda</option>`}${huntNames.map((h) => `<option ${h === cur ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>
      ${cur ? table : '<div class="hint">Ainda não há médias da comunidade para a caçada atual. Escolha outra caçada na lista para ver as médias dela.</div>'}
      <div class="hint">Mediana por hora das caçadas de 20 min ou mais (últimos 90 dias). XP inclui bônus de cada jogador; passe o mouse para ver a XP base.</div>
      <h5>Melhores caçadas ${lvl ? `para o nível ${lvl}` : ''}</h5>
      <div class="cols2"><div><small class="hint">👤 Solo · XP/h</small>${top('solo', 'xp_h')}</div><div><small class="hint">👤 Solo · lucro/h</small>${top('solo', 'profit_h')}</div>
      <div><small class="hint">👥 Party · XP/h</small>${top('party', 'xp_h')}</div><div><small class="hint">👥 Party · lucro/h</small>${top('party', 'profit_h')}</div></div>
      ${cur ? partyCompHtml(cur) : ''}
      ${toggle}</div>`;
  }

  // Composições de party desta caçada (ex.: DKSS = Druid, Knight, 2 Sorcerers)
  const VOC_NAME = { K: 'Knight', P: 'Paladin', S: 'Sorcerer', D: 'Druid', M: 'Monk' };
  const vocsText = (v) => Object.entries([...v].reduce((a, c) => ((a[c] = (a[c] || 0) + 1), a), {})).map(([k, n]) => `${n > 1 ? n + ' ' : ''}${VOC_NAME[k] || k}`).join(' + ');
  function partyCompHtml(hunt) {
    const rows = ((T().huntStats || {}).party || []).filter((r) => r.hunt_name === hunt).sort((a, b) => b.xp_h - a.xp_h).slice(0, 8);
    if (!rows.length) return '<h5>Composições de party</h5><div class="hint">Ainda sem caçadas em party registradas nesta caçada.</div>';
    return `<h5>Composições de party</h5><table class="mini stats"><tr><th>Grupo</th><th>Nível</th><th>XP/h</th><th>Lucro/h</th><th>Lv médio</th><th>Jog.</th></tr>
      ${rows.map((r) => `<tr><td title="${esc(r.party_vocs)}">${esc(vocsText(r.party_vocs))}</td><td>${esc(r.tier_name || '—')}</td><td>${kf(r.xp_h)}</td><td class="${r.profit_h < 0 ? 'w' : 'r'}">${kf(r.profit_h)}</td><td>${r.avg_party_level ?? '—'}</td><td>${r.players}</td></tr>`).join('')}</table>`;
  }

  function memberHtml(p, i, an) {
    const r = recommend(p, an, T().party);
    const line = (label, s) => s ? `<div>${label}: <b>${esc(s.nome)}</b> ${s.palavras ? `<em>(${esc(s.palavras)})</em>` : ''}
      ${s.mult ? `<span class="tag ${s.mult > 100 ? 'good' : s.mult < 90 ? 'bad' : ''}">${EL_ICON[s.el]} ${Math.round(s.mult)}%</span>` : ''}</div>` : '';
    const accOpts = cfg.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === p.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    const setText = [r.unico, r.area, r.runa].filter(Boolean).map((s) => s.palavras || s.nome).slice(0, 3).join(' · ');
    p.set = setText;
    return `<div class="member">
      <div class="row">
        <input class="grow" value="${esc(p.name)}" data-act="mName" data-i="${i}" placeholder="Nome">
        <select data-act="mVoc" data-i="${i}">${Object.entries(VOC).map(([k, v]) => `<option value="${k}" ${p.voc === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button data-act="rmMember" data-i="${i}" title="Remover">✕</button>
      </div>
      <div class="row">
        <label class="hint">Nível <input type="number" min="1" max="3000" style="width:64px" value="${esc(p.level)}" data-act="mLevel" data-i="${i}"></label>
        <label class="hint">ML <input type="number" min="0" max="200" style="width:48px" value="${esc(p.ml ?? '')}" data-act="mMl" data-i="${i}" placeholder="?"></label>
        <select class="grow" data-act="mAcc" data-i="${i}"><option value="">(sem conta)</option>${accOpts}</select>
      </div>
      <div class="rec">
        ${line('Ataque alvo único', r.unico)}
        ${line('Ataque em área', r.area)}
        ${line('Runa', r.runa)}
        ${r.runaUnico && r.runa && r.runaUnico.nome !== r.runa.nome ? line('Runa alvo único', r.runaUnico) : ''}
        ${r.def.map((d) => line(d.tipo === 'escudo' ? 'Defesa' : d.tipo === 'grupo' ? 'Party' : d.tipo === 'bloqueio' ? 'Bloqueio' : 'Cura', d)).join('')}
        ${r.cond ? line('Levar', r.cond) : ''}
      </div>
      <div class="row hint"><label><input type="checkbox" data-act="mUse" data-i="${i}" ${p.useSet ? 'checked' : ''}> Mostrar este set na aba da conta</label></div>
    </div>`;
  }

  // Gráfico de preços: 24 h (cada leitura) ou 7/30 dias (média diária), com faixa mín–máx e comparação com a média.
  function priceChart(it, i) {
    const range = it.range || '24h';
    const sh = it.shared && it.shared[range] && it.shared[range].points || [];
    let pts;
    if (range === '24h') {
      const cut = Date.now() - 86400000;
      const local = (it.history || []).filter((p) => p.t >= cut).map((p) => ({ t: p.t, b: p.b, s: p.s }));
      // pontos da comunidade (por hora) nas horas em que este app não leu o preço
      const hours = new Set(local.map((p) => Math.floor(p.t / 3600000)));
      pts = [...sh.filter((p) => p.t >= cut && !hours.has(Math.floor(p.t / 3600000))).map((p) => ({ t: p.t + 1800000, b: p.b, s: p.s, r: p.r, shared: true })), ...local].sort((a, b) => a.t - b.t);
    } else if (range === '7d' && sh.length) {
      pts = sh.map((p) => ({ t: p.t + 1800000, b: p.b, s: p.s, r: p.r, sMin: p.sMin, sMax: p.sMax, bMin: p.bMin, bMax: p.bMax, shared: true }));
    } else {
      const n = range === '7d' ? 7 : 30;
      const byDay = new Map();
      for (const p of sh) byDay.set(p.d, { t: Date.parse(p.d + 'T12:00:00'), b: p.b, s: p.s, r: p.r, sMin: p.sMin, sMax: p.sMax, bMin: p.bMin, bMax: p.bMax, shared: true });
      for (const x of (it.daily || []).slice(-n)) if (!byDay.has(x.d) || !byDay.get(x.d).s) byDay.set(x.d, { t: Date.parse(x.d + 'T12:00:00'), b: x.bN ? x.bSum / x.bN : null, s: x.sN ? x.sSum / x.sN : null, sMin: x.sMin, sMax: x.sMax, bMin: x.bMin, bMax: x.bMax });
      pts = [...byDay.values()].sort((a, b) => a.t - b.t).slice(-n);
    }
    const fromShared = pts.some((p) => p.shared);
    const tabs = ['24h', '7d', '30d'].map((r) => `<button class="${r === range ? 'on' : ''}" data-act="range" data-i="${i}" data-r="${r}">${r === '24h' ? '24 h' : r === '7d' ? '7 dias' : '30 dias'}</button>`).join('');
    const vals = pts.flatMap((p) => [p.b, p.s, p.sMin, p.sMax, p.bMin, p.bMax, p.r]).filter((v) => v != null);
    if (pts.length < 2 || !vals.length) return `<div class="pc"><div class="pc-tabs seg">${tabs}</div><div class="hint">${it.shared && it.shared[range] ? 'Ainda não há histórico deste item na comunidade: o gráfico vai sendo montado a partir de agora.' : 'Buscando o histórico da comunidade…'}</div></div>`;
    const W = 300, H = 90, P = 4;
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, tsp = t1 - t0 || 1;
    const X = (t) => P + ((t - t0) / tsp) * (W - 2 * P), Y = (v) => H - P - ((v - lo) / span) * (H - 2 * P);
    const line = (k, color) => { const xs = pts.filter((p) => p[k] != null).map((p) => `${X(p.t).toFixed(1)},${Y(p[k]).toFixed(1)}`); return xs.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="1.6" points="${xs.join(' ')}"/>` : ''; };
    const band = (kMin, kMax, color) => {
      const top = pts.filter((p) => p[kMax] != null), bot = [...top].reverse();
      return top.length > 1 ? `<polygon fill="${color}" points="${[...top.map((p) => `${X(p.t).toFixed(1)},${Y(p[kMax]).toFixed(1)}`), ...bot.map((p) => `${X(p.t).toFixed(1)},${Y(p[kMin]).toFixed(1)}`)].join(' ')}"/>` : '';
    };
    const sells = pts.map((p) => p.s).filter((v) => v != null), buys = pts.map((p) => p.b).filter((v) => v != null);
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const sAvg = avg(sells), bAvg = avg(buys);
    const avgLine = sAvg != null ? `<line x1="${P}" x2="${W - P}" y1="${Y(sAvg).toFixed(1)}" y2="${Y(sAvg).toFixed(1)}" stroke="#ff8a9a" stroke-dasharray="3 3" stroke-opacity=".5"/>` : '';
    const diff = it.sell != null && sAvg ? Math.round(((it.sell - sAvg) / sAvg) * 100) : null;
    const fmtD = (t) => range === '24h' ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return `<div class="pc"><div class="pc-tabs seg">${tabs}</div>
      <svg class="pc-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${band('sMin', 'sMax', '#ff8a9a22')}${band('bMin', 'bMax', '#8cc26522')}${avgLine}${line('r', '#f0c36a88')}${line('b', '#8cc265')}${line('s', '#ff8a9a')}</svg>
      <div class="pc-axis"><span>${fmtD(t0)}</span><span>${fmt(Math.round(lo))} – ${fmt(Math.round(hi))}</span><span>${fmtD(t1)}</span></div>
      <div class="pc-stats"><span>Venda média: <b>${fmt(Math.round(sAvg ?? 0))}</b></span><span>Compra média: <b>${fmt(Math.round(bAvg ?? 0))}</b></span>
        ${pts.some((p) => p.r != null) ? '<span class="hint" style="color:#f0c36a">— valor de referência do jogo</span>' : ''}
        ${fromShared ? '<span class="hint" title="Preços lidos pelos apps MultiHunt de outros jogadores (sem identificar ninguém)">📡 inclui dados da comunidade</span>' : ''}
        ${diff != null ? `<span class="tag ${diff <= -10 ? 'good' : diff >= 10 ? 'bad' : ''}">venda atual ${diff > 0 ? '+' : ''}${diff}% ${diff <= -10 ? '· abaixo da média' : diff >= 10 ? '· acima da média' : 'da média'}</span>` : ''}</div></div>`;
  }

  function sparkline(h) {
    const pts = h.slice(-60);
    const vals = pts.flatMap((p) => [p.b, p.s]).filter((v) => v != null);
    if (pts.length < 2 || !vals.length) return '';
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const line = (key, color) => {
      const xs = pts.map((p, i) => p[key] == null ? null : `${(i / (pts.length - 1)) * 100},${34 - ((p[key] - lo) / span) * 30}`).filter(Boolean);
      return xs.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke" points="${xs.join(' ')}"/>` : '';
    };
    return `<svg viewBox="0 0 100 36" preserveAspectRatio="none">${line('b', '#8cc265')}${line('s', '#ff8a9a')}</svg>`;
  }

  function ago(t) {
    if (!t) return 'nunca';
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `há ${s}s` : s < 3600 ? `há ${Math.round(s / 60)} min` : new Date(t).toLocaleString('pt-BR');
  }

  // Atributos do item, como na descrição do jogo
  const SKILL_PT = { magic: 'ML', sword: 'Sword', axe: 'Axe', club: 'Club', distance: 'Distance', shielding: 'Shielding', fist: 'Fist' };
  const EL_PT = { physical: 'Físico', fire: 'Fogo', ice: 'Gelo', earth: 'Terra', energy: 'Energia', holy: 'Sagrado', death: 'Morte', lifedrain: 'Lifedrain', manadrain: 'Manadrain', drown: 'Afogamento' };
  const SLOT_PT = { helmet: 'Capacete', armor: 'Armadura', legs: 'Calça', boots: 'Bota', weapon: 'Arma', shield: 'Escudo', amulet: 'Colar', ring: 'Anel', ammo: 'Munição', backpack: 'Mochila' };
  function itemInfoHtml(info) {
    if (!info || !Object.keys(info).length) return '';
    const c = [];
    const add = (label, v, cls = '') => c.push(`<span class="ii ${cls}">${label}${v != null ? ` <b>${esc(String(v))}</b>` : ''}</span>`);
    if (info.slot) add(SLOT_PT[info.slot] || info.slot, null, 'slot');
    if (info.twoHanded) add('Duas mãos', null);
    if (info.attack) add('Ataque', info.attack + (info.elementalDamage ? ` + ${info.elementalDamage} ${EL_PT[info.elementalType] || info.elementalType || ''}` : ''));
    else if (info.elementalDamage) add('Dano', `${info.elementalDamage} ${EL_PT[info.elementalType] || info.elementalType || ''}`);
    if (info.range) add('Alcance', info.range);
    if (info.defense) add('Defesa', info.defense);
    if (info.armor) add('Armadura', info.armor);
    if (info.magicLevelBonus) add('ML', '+' + info.magicLevelBonus, 'good');
    for (const [k, v] of Object.entries(info.skillBonuses || {})) if (v) add(SKILL_PT[k] || k, (v > 0 ? '+' : '') + v, 'good');
    for (const [k, v] of Object.entries(info.protection || {})) if (v) add('Prot. ' + (EL_PT[k] || k), v + '%', 'good');
    if (info.criticalChance) add('Crítico', info.criticalChance + '%');
    if (info.criticalExtra) add('Dano crítico', '+' + info.criticalExtra + '%');
    if (info.speedBonus) add('Velocidade', '+' + info.speedBonus);
    if (info.imbuementSlots) add('Imbuements', info.imbuementSlots);
    if (info.classification) add('Classe', info.classification);
    if (info.weight) add('Peso', (info.weight / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' oz');
    return c.length ? `<div class="item-info">${c.join('')}</div>` : '';
  }

  function auctionHtml() {
    const a = T().auction;
    const seen = lastAuctionSeen && Date.now() - lastAuctionSeen.at < 5 * 60000 ? lastAuctionSeen : null;
    const canAddSeen = seen && !findItem(seen.name) && a.items.length < MAX_ITEMS;
    const items = a.items.map((it, i) => {
      const live = !!bridgeAccount();
      const status = it.error ? `<span class="status-dot err"></span>${esc(it.error)}`
        : live ? `<span class="status-dot auto"></span>Automático · atualizado ${ago(it.updated)}`
          : `<span class="status-dot dom"></span>Aguardando uma conta logada no jogo`;
      const spread = it.buy != null && it.sell != null ? it.sell - it.buy : null;
      return `<div class="item ${it.alerting ? 'alert' : ''}">
        <div class="row item-head">${it.icon ? `<span class="item-ic"><img src="${it.icon}" alt=""></span>` : '<span class="item-ic empty">?</span>'}
          <div class="grow"><b>${esc(it.name)}</b>${itemInfoHtml(it.info)}</div>
          <button data-act="refreshItem" data-i="${i}" title="Atualizar agora">⟳</button><button data-act="rmItem" data-i="${i}" title="Remover">✕</button></div>
        <div class="prices">
          <div class="buy"><small>Maior compra (${it.nBuy ?? 0} ordens)</small><b>${fmt(it.buy)}</b>${it.buyQty ? ` <span class="hint">×${it.buyQty}</span>` : ''}</div>
          <div class="sell"><small>Menor venda (${it.nSell ?? 0} ofertas)</small><b>${fmt(it.sell)}</b>${it.sellQty ? ` <span class="hint">×${it.sellQty}</span>` : ''}</div>
        </div>
        ${spread != null ? `<div class="hint">Diferença: ${fmt(spread)}</div>` : ''}
        ${priceChart(it, i)}
        <div class="row hint">Avisar se venda ≤ <input type="number" style="width:110px" value="${it.alertSellBelow || ''}" data-act="aSell" data-i="${i}"></div>
        <div class="row hint">Avisar se compra ≥ <input type="number" style="width:110px" value="${it.alertBuyAbove || ''}" data-act="aBuy" data-i="${i}"></div>
        <div class="row hint">Avisar se venda cair <select data-act="aDrop" data-i="${i}"><option value="">—</option>${[10, 15, 20, 30, 40, 50].map((p) => `<option value="${p}" ${it.alertDropPct === p ? 'selected' : ''}>${p}%</option>`).join('')}</select> abaixo da média de 7 dias</div>
        <div class="hint">${status}</div>
      </div>`;
    }).join('');

    const rules = a.items.flatMap((it) => [
      it.alertSellBelow ? `${esc(it.name)}: venda ≤ ${fmt(it.alertSellBelow)}` : '',
      it.alertBuyAbove ? `${esc(it.name)}: compra ≥ ${fmt(it.alertBuyAbove)}` : '',
      it.alertDropPct ? `${esc(it.name)}: venda ${it.alertDropPct}% abaixo da média` : ''
    ].filter(Boolean).map((r) => `<span class="chip ${it.alerting ? 'game' : ''}">${it.alerting ? '🔔 ' : ''}${r}</span>`));
    return `
    ${rules.length ? `<div class="card"><h4>Alertas de preço ativos</h4><div>${rules.join('')}</div><div class="hint">Quando um preço bate, chega um aviso na central 🔔 e uma notificação do Windows.</div></div>` : ''}
    <div class="card"><h4>Itens monitorados <span class="hint">${a.items.length}/${MAX_ITEMS}</span></h4>
      ${seen ? `<div class="row"><span class="grow">Aberto agora: <b>${esc(seen.name)}</b></span>${canAddSeen ? '<button class="primary" data-act="addSeen">+ Monitorar</button>' : ''}</div>` : ''}
      <div class="row"><input class="grow" list="mktList" placeholder="Nome do item (ex.: naga axe)" data-act="addItemInput"><button data-act="addItem" ${a.items.length >= MAX_ITEMS ? 'disabled' : ''}>+</button></div>
      <datalist id="mktList">${(a.catalog || []).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${a.note ? `<div class="hint">${esc(a.note)}</div>` : ''}
      <div class="row hint">Atualizar a cada
        <select data-act="interval">${[2, 5, 10, 15, 30].map((m) => `<option value="${m}" ${a.intervalMin === m ? 'selected' : ''}>${m} min</option>`).join('')}</select>
        <button data-act="refreshAll">Atualizar todos agora</button></div>
      <div class="hint">O app consulta os preços pelo próprio jogo, usando uma conta logada, só lendo: nunca compra, vende ou cancela nada.</div>
    </div>
    ${items || '<div class="hint">Nenhum item ainda.</div>'}`;
  }

  // ------------------------------------------------------------------ eventos do painel
  function onClick(e) {
    if (tab === 'library') { const lib = e.target.closest('[data-lib]'); if (lib) Library.click(lib); return; }
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT' && el.type !== 'checkbox') return;
    const t = T(), i = Number(el.dataset.i), act = el.dataset.act;
    switch (act) {
      case 'rmMon': t.hunt.monsters.splice(i, 1); t.hunt.auto = false; break;
      case 'addMon': {
        const inp = document.querySelector('[data-act=addMonInput]');
        const m = mon(inp.value);
        if (!m) return;
        if (!t.hunt.monsters.includes(m.name)) t.hunt.monsters.push(m.name);
        if (t.hunts[t.hunt.name]) t.hunt.name = 'Personalizada';
        t.hunt.auto = false;
        break;
      }
      case 'autoHunt': t.autoHunt = el.checked; break;
      case 'range': t.auction.items[i].range = el.dataset.r; Shared.load(el.dataset.r); break;
      case 'shareHunts': t.shareHunts = el.checked; if (!el.checked) pending.clear(); break;
      case 'weightHp': t.weightHp = el.checked; break;
      case 'addMember': t.party.push({ name: 'Jogador ' + (t.party.length + 1), voc: 'K', level: 50, ml: '' }); break;
      case 'addAccounts':
        for (const a of cfg.accounts) if (!t.party.some((p) => p.accountId === a.id)) t.party.push({ name: a.name, voc: 'K', level: 50, ml: '', accountId: a.id });
        break;
      case 'rmMember': t.party.splice(i, 1); break;
      case 'mUse': t.party[i].useSet = el.checked; refreshHeads(); break;
      case 'addSeen':
        if (lastAuctionSeen && t.auction.items.length < MAX_ITEMS) {
          const it = { name: lastAuctionSeen.name, history: [] };
          t.auction.items.push(it);
          recordPrices(it, lastAuctionSeen.dom, 'tela');
        }
        break;
      case 'addItem': {
        const inp = document.querySelector('[data-act=addItemInput]');
        const name = inp.value.trim();
        if (!name || findItem(name) || t.auction.items.length >= MAX_ITEMS) return;
        t.auction.items.push({ name, history: [] });
        t.auction.lastRun = 0;
        Shared.load('24h', true);
        break;
      }
      case 'rmItem': t.auction.items.splice(i, 1); break;
      case 'refreshItem':
      case 'refreshAll': {
        const acc = bridgeAccount();
        if (acc) bridgeMarket(acc);
        return;
      }
      case 'openWiki':
        e.preventDefault();
        if (/^https:\/\/tibia\.fandom\.com\//.test(el.dataset.url || '')) window.api.openExternal(el.dataset.url);
        break;
      default:
        if (typeof Drops !== 'undefined' && Drops.onClick(act, el)) { save(); render(); return; }
        if (typeof Chars !== 'undefined' && Chars.onClick(act, el)) { save(); render(); refreshHeads(); }
        return;
    }
    save(); render();
  }

  function onChange(e) {
    if (tab === 'library') { Library.change(e.target); return; }
    const el = e.target;
    const act = el.dataset.act;
    if (!act) return;
    const t = T(), i = Number(el.dataset.i);
    const m = t.party[i];
    switch (act) {
      case 'pickHunt': t.hunt = { name: el.value, monsters: (t.hunts[el.value] || []).slice() }; break;
      case 'statsHunt': t.statsHunt = el.value; t.statsHuntFor = t.hunt.name; break;
      case 'dropsPick': case 'bossDropsPick': Drops.onChange(act, el); break;
      case 'mName': m.name = el.value; break;
      case 'mVoc': m.voc = el.value; break;
      case 'mLevel': m.level = Number(el.value) || 1; break;
      case 'mMl': m.ml = el.value === '' ? '' : Number(el.value); break;
      case 'mAcc': m.accountId = el.value || null; refreshHeads(); break;
      case 'interval': t.auction.intervalMin = Number(el.value); break;
      case 'aSell': t.auction.items[i].alertSellBelow = Number(el.value) || null; checkAlerts(t.auction.items[i]); break;
      case 'aBuy': t.auction.items[i].alertBuyAbove = Number(el.value) || null; checkAlerts(t.auction.items[i]); break;
      case 'aDrop': t.auction.items[i].alertDropPct = Number(el.value) || null; checkAlerts(t.auction.items[i]); break;
      default:
        if (typeof Chars !== 'undefined' && Chars.onChange(act, el)) break;
        return;
    }
    save(); render(); refreshHeads();
  }

  function onKey(e) {
    if (tab === 'library') { Library.key(e.target, e); return; }
    if (e.key !== 'Enter') return;
    const act = e.target.dataset.act;
    if (act === 'addMonInput') document.querySelector('[data-act=addMon]').click();
    if (act === 'addItemInput') document.querySelector('[data-act=addItem]').click();
    if (typeof Extras !== 'undefined') Extras.onKey(e);
  }

  function refreshHeads() { cfg.accounts.forEach((a) => updatePaneHead(a)); syncToolbar(); }

  function init() {
    if (window.__mhToolsReady) return;
    // O carregamento dos dados locais nunca pode impedir os botões e a leitura do jogo.
    DB ||= { monsters: {}, spells: { ataque: [], runas: [], defesa: [], curas_condicao: {} }, bridge: null };
    window.__mhToolsDataState = 'loading';
    void Promise.resolve().then(() => window.api.getData()).then(data => {
      if (!data || !data.monsters || !data.spells) throw new Error('dados locais inválidos');
      DB.monsters = data.monsters;
      DB.spells = data.spells;
      window.__mhToolsDataState = 'ready';
      if (tab) render();
    }).catch(() => { window.__mhToolsDataState = 'error'; });
    T();
    if (!Lic.pro) {
      // Plano gratuito: a biblioteca usa a prévia do site, sem ler o jogo.
      const lock = (what) => () => Lic.upsell(what);
      document.getElementById('btnToolHunt').onclick = lock('O conselheiro de caçada');
      document.getElementById('btnToolAuction').onclick = lock('O monitor do leilão');
      document.getElementById('btnToolLibrary').onclick = () => open('library');
      document.getElementById('btnToolChars').onclick = lock('O resumo das contas');
      document.getElementById('btnToolAlerts').onclick = lock('A central de alertas');
      document.getElementById('btnToolsClose').onclick = () => open(tab);
      const body = document.getElementById('toolsBody');
      Library.bind(body);
      body.addEventListener('click', onClick);
      body.addEventListener('change', onChange);
      body.addEventListener('keydown', onKey);
      window.__mhToolsReady = true;
      if (window.__mhPendingOpen) {
        const pending = window.__mhPendingOpen;
        window.__mhPendingOpen = null;
        window.__mhOpen(pending);
      }
      return;
    }
    if (typeof Chars !== 'undefined') {
      try { Chars.bindSide(); Chars.renderSide(); setInterval(Chars.renderSide, 5000); } catch {}
    }
    // módulo que lê o jogo: vem do servidor só para o plano pago (fica só na memória)
    void ensureBridge();
    const retry = setInterval(() => { if (DB.bridge) return clearInterval(retry); void ensureBridge(); }, 60000);
    document.getElementById('btnToolHunt').onclick = () => open('hunt');
    document.getElementById('btnToolAuction').onclick = () => open('auction');
    document.getElementById('btnToolLibrary').onclick = () => open('library');
    document.getElementById('btnToolChars').onclick = () => open('accounts');
    document.getElementById('btnToolAlerts').onclick = () => open('alerts');
    if (typeof Chars !== 'undefined') Chars.updateBell();
    document.getElementById('btnToolsClose').onclick = () => open(tab);
    const body = document.getElementById('toolsBody');
    Library.bind(body);
    body.addEventListener('click', onClick);
    body.addEventListener('change', onChange);
    body.addEventListener('keydown', onKey);
    if (window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    setInterval(scanTick, 4000);
    setInterval(auctionTick, 20000);
    setInterval(() => Shared.flush(), 60000);
    setInterval(bridgeTick, 5000);
    setInterval(flushHunts, 5 * 60000);
    setTimeout(loadStats, 8000);
    setInterval(loadStats, 30 * 60000);
    window.addEventListener('beforeunload', () => { flushHunts(); });
    setTimeout(bridgeTick, 1500);
    setInterval(() => { if ((tab === 'auction' || tab === 'accounts') && !document.activeElement?.closest?.('#tools')) render(); }, 30000);
    refreshHeads();
    window.__mhToolsReady = true;
    if (window.__mhPendingOpen && typeof window.__mhOpen === 'function') {
      const pending = window.__mhPendingOpen;
      window.__mhPendingOpen = null;
      window.__mhOpen(pending);
    }
  }

  return { flushHunts, init, ensureBridge, bridgeTick, render, refreshHeads, autoSet, slug, get tab() { return tab; }, EL, EL_NAME, EL_ICON, VOC, fmt, setLabel, parsePage, huntAnalysis, recommend, T, mon, _db: () => DB };
})();

// Inicia quando a interface principal terminar de carregar (independe da ordem dos scripts).
const startTools = () => { try { Tools.init(); } catch (error) {
  window.__mhToolsInitError = String(error?.message || error).slice(0, 120);
  try { window.api?.reportError?.({ kind: 'tools-startup', message: window.__mhToolsInitError }); } catch {}
} };
if (window.appReady) startTools(); else window.addEventListener('app-ready', startTools, { once: true });
setTimeout(() => { if (window.appReady && !window.__mhToolsReady) startTools(); }, 5000);
