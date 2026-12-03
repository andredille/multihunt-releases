// Registro de drops: guarda, por caçada (e tier), quantos monstros morreram de cada tipo
// e o que caiu de cada item, para estimar a chance de drop e a média por hora.
// Lê o analisador de caçada do próprio jogo (loot e abates da sessão) e soma só o que aumentou
// entre uma leitura e outra — então funciona com o app aberto o tempo todo ou não.
'use strict';

const Drops = (() => {
  const T = () => Tools.T();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null || isNaN(n) ? '—' : Math.round(Number(n)).toLocaleString('pt-BR'));
  const pct = (v) => (!v ? '0%' : (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)).replace('.', ',') + '%');
  const MAX_HUNTS = 60;

  const bossCtx = new Map(); // conta -> boss aberto/em luta (ou null)
  const last = new Map(); // conta -> leitura anterior { start, ms, kills, items:{id:count}, mons:{name:kills} }

  function store() {
    const t = T();
    t.drops = t.drops || { hunts: {}, sel: null };
    t.drops.bosses = t.drops.bosses || {};
    return t.drops;
  }

  function huntKey(s) {
    const hi = s.huntInfo || {};
    const name = hi.name || (s.hunt && s.hunt.name);
    if (!name) return null;
    const tier = hi.tierName || (hi.tier != null ? 'Tier ' + (hi.tier + 1) : '');
    return { key: name + (tier ? ' · ' + tier : ''), name, tier };
  }

  // ---------------------------------------------------------------- envio para a comunidade
  // O que é somado aqui também vai para "out" (a enviar). De 5 em 5 min um lote vai ao servidor
  // com um id único: se a resposta se perder, o reenvio do mesmo lote não conta duas vezes.
  const sharing = () => T().shareHunts !== false && !!(window.api && window.api.lic && window.api.lic.drops);
  function out() {
    const st = store();
    st.out = st.out || { hunts: {}, bosses: {} };
    return st.out;
  }
  function outHunt(hk) {
    const o = out().hunts;
    return o[hk.key] || (o[hk.key] = { key: hk.key, name: hk.name, tier: hk.tier, kills: 0, ms: 0, mons: {}, items: {} });
  }
  function outBoss(name) {
    const o = out().bosses;
    return o[name] || (o[name] = { boss: name, kills: 0, items: {} });
  }
  let flushing = false;
  async function flush() {
    if (flushing || !sharing()) return;
    const st = store();
    if (!st.outbox) {
      const o = st.out;
      const hunts = o ? Object.values(o.hunts).filter((h) => h.kills > 0) : [];
      const bosses = o ? Object.values(o.bosses).filter((b) => b.kills > 0 || Object.keys(b.items).length) : [];
      if (!hunts.length && !bosses.length) return;
      st.outbox = {
        id: crypto.randomUUID(),
        hunts: hunts.slice(0, 40).map((h) => ({ key: h.key, name: h.name, tier: h.tier, kills: h.kills, ms: h.ms, mons: h.mons,
          items: Object.entries(h.items).map(([id, x]) => ({ id: Number(id), n: x.n, qty: x.qty, hits: x.hits })) })),
        bosses: bosses.slice(0, 40).map((b) => ({ boss: b.boss, kills: b.kills,
          items: Object.entries(b.items).map(([id, x]) => ({ id: Number(id), n: x.n, r: x.r, times: x.times, qty: x.qty })) }))
      };
      st.out = { hunts: {}, bosses: {} };
      if (typeof save === 'function') save();
    }
    flushing = true;
    try {
      const r = await window.api.lic.drops('ingest', { batchId: st.outbox.id, hunts: st.outbox.hunts, bosses: st.outbox.bosses });
      if (r && r.ok) { st.outbox = null; if (typeof save === 'function') save(); }
      else if (r && (r.status === 400 || r.status === 413)) st.outbox = null; // lote inválido: descarta
    } catch {} finally { flushing = false; }
  }
  setInterval(flush, 5 * 60000);
  setTimeout(flush, 60000);

  // ---------------------------------------------------------------- médias da comunidade
  const comm = { hunt: { list: null, at: 0, detail: {} }, boss: { list: null, at: 0, detail: {} } };
  const loading = new Set();
  function community(kind, key) {
    const c = comm[kind];
    const d = key ? c.detail[key] : null;
    const stale = !d || Date.now() - d.at > 10 * 60000;
    if (stale && window.api && window.api.lic && window.api.lic.drops && !loading.has(kind + key)) {
      loading.add(kind + key);
      window.api.lic.drops('stats', { kind, key: key || '' }).then((r) => {
        if (r && !r.error) {
          c.list = r.list || []; c.at = Date.now();
          if (key) c.detail[key] = { at: Date.now(), v: r.detail || null };
          if (Tools.tab === 'hunt') Tools.render();
        }
      }).catch(() => {}).finally(() => loading.delete(kind + key));
    }
    return d ? d.v : null;
  }

  /** Vitórias contra boss: cada vitória = 1 abate; o que veio no "reward" = itens que caíram. */
  function recordBosses(s) {
    if (!s || !Array.isArray(s.bossVics) || !s.bossVics.length) return;
    const st = store();
    for (const v of s.bossVics) {
      const b = st.bosses[v.boss] || (st.bosses[v.boss] = { kills: 0, items: {}, first: Date.now() });
      const ob = outBoss(v.boss);
      b.kills += 1; ob.kills += 1;
      b.last = v.at || Date.now();
      for (const t of v.table || []) {
        const x = b.items[t.id] || (b.items[t.id] = { n: t.n, times: 0, qty: 0 });
        x.n = t.n || x.n; if (t.r) x.r = t.r;
        const ox = ob.items[t.id] || (ob.items[t.id] = { n: t.n, times: 0, qty: 0 });
        if (t.r) ox.r = t.r;
      }
      const seen = new Set();
      for (const r of v.reward || []) {
        const x = b.items[r.id] || (b.items[r.id] = { n: r.n, times: 0, qty: 0 });
        x.n = r.n || x.n;
        x.qty += r.c || 1;
        const ox = ob.items[r.id] || (ob.items[r.id] = { n: r.n, times: 0, qty: 0 });
        ox.qty += r.c || 1;
        if (!seen.has(r.id)) { x.times += 1; ox.times += 1; seen.add(r.id); }
      }
    }
    if (!st.bossSel || !st.bosses[st.bossSel]) st.bossSel = s.bossVics[s.bossVics.length - 1].boss;
    if (typeof save === 'function') save();
  }

  /** Chamado a cada leitura de uma conta. */
  /** Tabelas de loot possível que o jogo informa (guardadas para mostrar mesmo sem histórico). */
  function saveTables(lt) {
    if (!lt) return;
    const st = store();
    const tb = st.tables || (st.tables = { hunts: {}, bosses: {} });
    let ch = false;
    for (const [k, v] of Object.entries(lt.hunts || {})) if (JSON.stringify(tb.hunts[k]) !== JSON.stringify(v)) { tb.hunts[k] = v; ch = true; }
    for (const [k, v] of Object.entries(lt.bosses || {})) if (JSON.stringify(tb.bosses[k]) !== JSON.stringify(v)) { tb.bosses[k] = v; ch = true; }
    if (ch && typeof save === 'function') save();
  }

  /** Itens possíveis da caçada "Nome · Tier" (ou de todos os tiers, se o tier não é conhecido). */
  function huntTable(key) {
    const tb = store().tables;
    if (!tb || !key) return null;
    const [name, tier] = String(key).split(' · ');
    const h = tb.hunts[name];
    if (!h) return null;
    const tiers = tier && h.tiers[tier] ? [h.tiers[tier]] : Object.values(h.tiers);
    const out = new Map();
    for (const t of tiers) for (const [i, r] of t) { const it = h.items[i]; if (it && !out.has(String(it[0]))) out.set(String(it[0]), { n: it[1], r }); }
    if (!tiers.length) for (const it of h.items) out.set(String(it[0]), { n: it[1], r: null });
    return out;
  }
  function bossTable(name) {
    const tb = store().tables;
    const b = tb && name ? tb.bosses[name] : null;
    return b ? new Map(b.map(([id, n, r]) => [String(id), { n, r }])) : null;
  }
  const RANK = { common: 0, uncommon: 1, semiRare: 2, 'semi-rare': 2, rare: 3, veryRare: 4, 'very-rare': 4, epic: 5, legendary: 6 }; // do mais comum ao mais raro

  function record(accId, s) {
    if (s) bossCtx.set(accId, s.bossCtx || null);
    if (s && s.lootTables) saveTables(s.lootTables);
    recordBosses(s);
    const an = s && s.analyzer;
    if (!an || !Array.isArray(an.loot)) return;
    const hk = huntKey(s);
    const cur = { start: an.startedAt, ms: an.durationMs || 0, kills: an.kills || 0, items: {}, mons: {} };
    for (const l of an.loot) cur.items[l.id] = { c: l.c || 0, n: l.n, v: l.v || 0 };
    for (const m of (s.hunt && s.hunt.monsters) || []) if (m.kills != null) cur.mons[m.name] = m.kills;
    const prev = last.get(accId);
    last.set(accId, cur);
    if (!hk || !prev) return; // primeira leitura: só guarda a base
    // sessão nova (analisador zerado ou outra caçada): conta tudo desde o zero
    const fresh = prev.start !== cur.start || cur.kills < prev.kills || cur.ms < prev.ms;
    const base = fresh ? { ms: 0, kills: 0, items: {}, mons: prev.mons } : prev;
    const dKills = cur.kills - base.kills;
    const dMs = cur.ms - base.ms;
    if (dKills <= 0 && dMs <= 0) return;

    const st = store();
    const h = st.hunts[hk.key] || (st.hunts[hk.key] = { name: hk.name, tier: hk.tier, kills: 0, ms: 0, items: {}, mons: {}, first: Date.now() });
    const oh = outHunt(hk);
    const addMs = Math.max(0, Math.min(dMs, 10 * 60000)); // nunca soma um buraco grande de uma vez
    h.kills += Math.max(0, dKills); oh.kills += Math.max(0, dKills);
    h.ms += addMs; oh.ms += addMs;
    h.last = Date.now();
    for (const [id, it] of Object.entries(cur.items)) {
      const before = (base.items[id] && base.items[id].c) || 0;
      const d = it.c - before;
      if (d <= 0) continue;
      const x = h.items[id] || (h.items[id] = { n: it.n, qty: 0, hits: 0, v: 0 });
      x.n = it.n || x.n;
      x.qty += d;
      const ox = oh.items[id] || (oh.items[id] = { n: it.n, qty: 0, hits: 0 });
      ox.qty += d;
      // drops nesta leitura: itens de 1 em 1 (equipamentos) contam um por unidade; itens que vêm em
      // pilha (moedas, poções) contam no máximo um por monstro morto no intervalo
      const hits = Math.max(1, Math.min(d, dKills > 0 ? dKills : 1));
      x.hits += hits; ox.hits += hits;
      if (it.c > 0 && it.v) x.v = it.v / it.c; // valor unitário
    }
    for (const [m, k] of Object.entries(cur.mons)) {
      const d = k - ((prev.mons && prev.mons[m]) ?? k);
      if (d > 0 && d < 500) { h.mons[m] = (h.mons[m] || 0) + d; oh.mons[m] = (oh.mons[m] || 0) + d; }
    }
    // limita o tamanho guardado
    const keys = Object.keys(st.hunts);
    if (keys.length > MAX_HUNTS) {
      keys.sort((a, b) => (st.hunts[a].last || 0) - (st.hunts[b].last || 0));
      for (const k of keys.slice(0, keys.length - MAX_HUNTS)) delete st.hunts[k];
    }
    if (!st.sel || !st.hunts[st.sel]) st.sel = hk.key;
    if (typeof save === 'function') save();
  }

  const hrsTxt = (ms) => { const h = ms / 3600000; return h >= 1 ? h.toFixed(1).replace('.', ',') + ' h' : Math.round(ms / 60000) + ' min'; };

  /** Caçada que o painel está mostrando agora (a atual do jogo ou a escolhida). */
  function currentHunt() {
    const h = T().hunt || {};
    return { label: h.name || '', base: h.base || h.name || '' };
  }

  function html() {
    const st = store();
    community('hunt', null);
    const cl = comm.hunt.list || [];
    const cur = currentHunt();
    // segue a caçada do painel; se a pessoa escolheu outra na lista, mantém até a caçada mudar
    if (st.selFor !== cur.label) { st.sel = null; st.selFor = cur.label; }
    const keys = Object.keys(st.hunts).sort((a, b) => (st.hunts[b].last || 0) - (st.hunts[a].last || 0));
    for (const c of cl) if (!keys.includes(c.key)) keys.push(c.key);
    const auto = keys.find((k) => k === cur.label) || keys.find((k) => cur.base && (k === cur.base || k.startsWith(cur.base + ' · '))) || (cur.label && cur.label !== 'Personalizada' ? cur.label : null);
    if (auto && !keys.includes(auto)) keys.unshift(auto);
    if (!keys.length && !(cur.label && huntTable(cur.label))) {
      return `<div class="card"><h4>📦 Drops da caçada</h4><div class="hint">Quando uma conta estiver caçando, o app anota cada item que cai (pelo analisador de caçada do jogo). Aqui aparece a chance de cada drop — a sua e a média de todos os usuários do MultiHunt.</div></div>`;
    }
    const sel = st.sel && keys.includes(st.sel) ? st.sel : auto || keys[0];
    const h = st.hunts[sel] || null;
    const c = community('hunt', sel);
    const cItem = new Map(((c && c.items) || []).map((x) => [String(x.id), x]));
    const tbl = huntTable(sel) || new Map();
    const ids = new Set([...Object.keys((h && h.items) || {}), ...cItem.keys(), ...tbl.keys()]);
    const rows = [...ids].map((id) => {
      const x = h && h.items[id];
      const y = cItem.get(id);
      const z = tbl.get(id);
      const mine = x && h.kills ? (x.hits / h.kills) * 100 : null;
      const all = y && c.kills ? (y.hits / c.kills) * 100 : null;
      // quantidade média que cai de uma vez (ex.: moedas), preferindo a média de todos
      const each = y && y.hits ? y.qty / y.hits : x && x.hits ? x.qty / x.hits : null;
      return { n: (x && x.n) || (y && y.n) || (z && z.n) || '#' + id, r: z && z.r, x, mine, all, each };
    }).sort((a, b) => (b.all ?? b.mine ?? 0) - (a.all ?? a.mine ?? 0) || (RANK[a.r] ?? 9) - (RANK[b.r] ?? 9) || a.n.localeCompare(b.n)).map((r) =>
      `<tr class="${(r.all || r.mine) ? '' : 'dim'}"><td>${esc(r.n)}${r.r ? `<br><span class="hint">${esc(RARITY[r.r] || r.r)}</span>` : ''}</td><td>${r.mine != null ? pct(r.mine) : '—'}</td><td><b>${r.all != null ? pct(r.all) : '—'}</b></td><td>${r.each ? (r.each >= 10 ? fmt(r.each) : r.each.toFixed(1).replace('.', ',').replace(',0', '')) : '—'}</td></tr>`).join('');
    const monsSrc = (c && c.mons && Object.keys(c.mons).length ? c.mons : h && h.mons) || {};
    const monSum = Object.values(monsSrc).reduce((a, b) => a + b, 0);
    const mons = monSum ? Object.entries(monsSrc).sort((a, b) => b[1] - a[1]).map(([m, k]) => `<span class="chip">${esc(m)} <span class="hint">${Math.round((k / monSum) * 100)}%</span></span>`).join('') : '';
    const opts = keys.map((k) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(k)}${k === auto ? ' (atual)' : ''}</option>`).join('');
    return `<div class="card"><h4>📦 Drops da caçada</h4>
      <div class="row"><select class="grow" data-act="dropsPick">${opts}</select>${h ? `<button data-act="dropsReset" data-k="${esc(sel)}" title="Apagar o seu registro desta caçada" class="${st.pending === sel ? 'danger' : ''}">${st.pending === sel ? 'Apagar?' : '🗑'}</button>` : ''}</div>
      ${c && c.users ? `<div class="hint">Média de ${fmt(c.users)} jogador${c.users === 1 ? '' : 'es'} do MultiHunt</div>` : ''}
      ${mons ? `<div style="margin:6px 0">${mons}</div>` : ''}
      ${rows ? `<table class="mini"><tr><th>Item</th><th title="Chance de cair em cada monstro morto">Sua chance/monstro</th><th>Todos</th><th title="Quantidade média quando cai">Qtd. média</th></tr>${rows}</table>` : '<div class="hint">Ainda não há drops registrados para esta caçada.</div>'}
      ${tbl.size ? '<div class="hint">Itens em cinza: loot possível informado pelo jogo, ainda sem drop registrado.</div>' : ''}
      <div class="hint" style="margin-top:6px">Chance por monstro: em cada monstro morto, a chance de o item cair (ex.: 1 vez em 100 monstros = 1%). Qtd. média = quantos vêm quando cai (ex.: moedas). "Todos" soma os drops de todos os usuários do MultiHunt${sharing() ? ' (os seus também entram, sem o nome do personagem)' : ' — você desligou o envio dos seus resultados'}.</div></div>`;
  }

  // faixas de chance que o próprio jogo usa para cada raridade
  const RARITY = { common: 'comum (25%+)', uncommon: 'incomum (5–25%)', semiRare: 'semi-raro (1–5%)', 'semi-rare': 'semi-raro (1–5%)', rare: 'raro (0,1–1%)', veryRare: 'muito raro (<0,1%)', 'very-rare': 'muito raro (<0,1%)', epic: 'épico', legendary: 'lendário' };

  function bossHtml(ctxBoss) {
    const st = store();
    community('boss', null);
    const cl = comm.boss.list || [];
    if (st.bossSelFor !== ctxBoss) { st.bossSel = null; st.bossSelFor = ctxBoss; }
    const keys = Object.keys(st.bosses).sort((a, b) => (st.bosses[b].last || 0) - (st.bosses[a].last || 0));
    for (const c of cl) if (!keys.includes(c.key)) keys.push(c.key);
    for (const k of Object.keys((st.tables && st.tables.bosses) || {}).sort()) if (!keys.includes(k)) keys.push(k);
    if (ctxBoss && !keys.includes(ctxBoss)) keys.unshift(ctxBoss);
    const sel = st.bossSel && keys.includes(st.bossSel) ? st.bossSel : ctxBoss || keys[0];
    const b = st.bosses[sel] || null;
    const c = community('boss', sel);
    const cItem = new Map(((c && c.items) || []).map((x) => [String(x.id), x]));
    const tbl = bossTable(sel) || new Map();
    const ids = new Set([...Object.keys((b && b.items) || {}), ...cItem.keys(), ...tbl.keys()]);
    const rows = [...ids].map((id) => {
      const x = b && b.items[id];
      const y = cItem.get(id);
      const z = tbl.get(id);
      const mine = x && b.kills ? (x.times / b.kills) * 100 : null;
      const all = y && c.kills ? (y.times / c.kills) * 100 : null;
      const qty = y && y.times ? y.qty / y.times : x && x.times ? x.qty / x.times : null;
      return { n: (x && x.n) || (y && y.n) || (z && z.n) || '#' + id, r: (x && x.r) || (y && y.r) || (z && z.r), mine, all, qty };
    }).sort((a, z) => (z.all ?? z.mine ?? 0) - (a.all ?? a.mine ?? 0) || (RANK[a.r] ?? 9) - (RANK[z.r] ?? 9) || a.n.localeCompare(z.n)).map((r) =>
      `<tr class="${(r.all || r.mine) ? '' : 'dim'}"><td>${esc(r.n)}${r.r ? `<br><span class="hint">${esc(RARITY[r.r] || r.r)}</span>` : ''}</td><td>${r.mine != null ? pct(r.mine) : '—'}</td><td><b>${r.all != null ? pct(r.all) : '—'}</b></td><td>${r.qty ? r.qty.toFixed(1).replace('.', ',').replace(',0', '') : '—'}</td></tr>`).join('');
    const opts = keys.map((k) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(k)}${k === ctxBoss ? ' (atual)' : ''}</option>`).join('');
    return `<div class="card"><h4>👑 Drops do boss</h4>
      <div class="row"><select class="grow" data-act="bossDropsPick">${opts}</select>${b ? `<button data-act="bossDropsReset" data-k="${esc(sel)}" class="${st.bossPending === sel ? 'danger' : ''}">${st.bossPending === sel ? 'Apagar?' : '🗑'}</button>` : ''}</div>
      ${c && c.users ? `<div class="hint">Média de ${fmt(c.users)} jogador${c.users === 1 ? '' : 'es'} do MultiHunt</div>` : ''}
      ${rows ? `<table class="mini"><tr><th>Item</th><th>Sua chance</th><th>Todos</th><th>Qtd.</th></tr>${rows}</table>` : '<div class="hint">Ainda não há drops registrados para este boss.</div>'}
      <div class="hint" style="margin-top:6px">Chance = vitórias em que o item caiu ÷ vitórias. Itens da tabela do boss que ainda não caíram aparecem em cinza.</div></div>`;
  }

  /** Na aba Caçada: drops do boss quando a conta em foco está num boss; senão, drops da caçada. */
  function panel() {
    const acc = typeof cfg !== 'undefined' && cfg && cfg.ui ? cfg.ui.activeId : null;
    const boss = acc ? bossCtx.get(acc) : null;
    return boss ? bossHtml(boss) : html();
  }

  function onClick(act, el) {
    if (act === 'bossDropsReset') {
      const st = store(), k = el.dataset.k;
      if (!k || !st.bosses[k]) return true;
      if (st.bossPending !== k) { st.bossPending = k; return true; }
      delete st.bosses[k]; st.bossSel = null; st.bossPending = null;
      return true;
    }
    if (act !== 'dropsReset') return false;
    const st = store();
    const k = el.dataset.k;
    if (!k || !st.hunts[k]) return true;
    if (st.pending !== k) { st.pending = k; return true; } // 1º toque pede confirmação
    delete st.hunts[k]; st.sel = null; st.pending = null;
    return true;
  }
  function onChange(act, el) {
    if (act === 'bossDropsPick') { store().bossSel = el.value; store().bossPending = null; return true; }
    if (act !== 'dropsPick') return false;
    store().sel = el.value; store().pending = null;
    return true;
  }

  return { record, html, bossHtml, panel, onClick, onChange, flush };
})();
