// Biblioteca do site dentro do app. Só consulta dados de leitura com a licença atual.
'use strict';
const Library = (() => {
  const state = { view: 'items', q: '', category: '', offset: 0, sort: 'xp', mode: '', huntQ: '',
    items: null, hunts: null, item: null, hunt: null, detail: null, loading: false, error: '' };
  const cache = new Map();
  let serial = 0;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const number = (value) => value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('pt-BR');
  const money = (value) => value == null || !Number.isFinite(Number(value)) ? '—' : `${number(value)} gold`;
  const pct = (value) => value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  const icon = (id, name) => Number.isInteger(Number(id)) && Number(id) > 0
    ? `<img class="library-icon" src="https://item-images-oracle.ots.me/latest_otbr_anim/${Number(id)}.gif" alt="${esc(name)}" loading="lazy" referrerpolicy="no-referrer">` : '';
  const update = () => { if (typeof Tools !== 'undefined' && Tools.tab === 'library') Tools.render(); };

  async function request(action, extra) {
    const key = JSON.stringify([action, extra]);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.data;
    const result = await window.api.lic.library(action, extra);
    if (!result || result.error) throw new Error(result?.status === 401 ? 'Entre novamente no MultiHunt.'
      : result?.status === 404 ? 'Biblioteca aguardando atualização do site.'
        : result?.status === 429 ? 'Muitas consultas. Tente novamente em alguns minutos.'
        : result?.error === 'sem conexão' ? 'Sem conexão. Toque em atualizar para tentar novamente.' : 'Não foi possível carregar a biblioteca.');
    cache.set(key, { at: Date.now(), data: result });
    return result;
  }
  async function load() {
    const current = ++serial;
    state.loading = true; state.error = ''; update();
    try {
      if (state.detail === 'item') state.item = await request('item', { id: state.itemId });
      else if (state.detail === 'hunt') state.hunt = await request('hunt', { key: state.huntKey });
      else if (state.view === 'items') state.items = await request('search', { q: state.q, category: state.category, offset: state.offset });
      else state.hunts = await request('hunts', { sort: state.sort });
    } catch (e) { if (current === serial) state.error = e.message || 'Falha na consulta.'; }
    if (current === serial) { state.loading = false; update(); }
  }
  function open() { if (!state.items && !state.hunts) void load(); else update(); }
  function refresh() { cache.clear(); void load(); }
  function field(label, value) { return value == null || value === '' ? '' : `<div class="library-field"><span>${esc(label)}</span><b>${esc(Array.isArray(value) ? value.join(', ') : String(value))}</b></div>`; }
  function chart(days) {
    const points = (Array.isArray(days) ? days : []).filter((d) => d && (d.s != null || d.b != null)).slice(-30);
    if (!points.length) return '<div class="hint">Histórico ainda indisponível.</div>';
    const values = points.flatMap((d) => [d.s, d.b]).filter((v) => Number.isFinite(Number(v)));
    const min = Math.min(...values), max = Math.max(...values);
    const line = (key, color) => {
      const coords = points.map((d, i) => d[key] == null ? null : `${Math.round(i * 300 / Math.max(1, points.length - 1))},${Math.round(82 - (Number(d[key]) - min) * 75 / Math.max(1, max - min))}`);
      return `<polyline points="${coords.filter(Boolean).join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`;
    };
    return `<svg class="library-chart" viewBox="0 0 300 90" role="img" aria-label="Histórico de preços">${line('s', '#f0b24a')}${line('b', '#4cc38a')}</svg><div class="hint">🟠 Venda · 🟢 Compra · ${esc(points[0].d)} a ${esc(points.at(-1).d)}</div>`;
  }
  function itemDetail() {
    const it = state.item?.item;
    if (!it) return '<div class="hint">Item não encontrado.</div>';
    const c = it.catalog || {};
    const attrs = Array.isArray(it.attributesFormatted) ? it.attributesFormatted : [];
    return `<button data-lib="back">← Voltar</button><div class="card"><div class="library-item-title">${icon(it.id, it.name)}<div><h4>${esc(it.name || `Item ${it.id}`)}</h4><div class="hint">${esc(c.category || 'Sem categoria')}</div></div></div>
      <div class="library-grid">${field('Slot', c.slot)}${field('Peso (oz)', c.weight)}${field('Nível', c.level_req)}${field('Vocações', c.vocations)}${field('Valor NPC', c.npc_value)}</div>
      ${attrs.length ? `<h4>Atributos</h4><div class="library-grid">${attrs.map((a) => field(a.label, a.value)).join('')}</div>` : ''}
      ${c.description ? `<p>${esc(c.description)}</p>` : ''}</div>
      <div class="card"><h4>Leilão</h4><div class="library-grid">${field('Menor venda', money(it.now?.sell))}${field('Maior compra', money(it.now?.buy))}${field('Média de venda (7 dias)', money(it.now?.sellAvg))}${field('Média de compra (7 dias)', money(it.now?.buyAvg))}${field('Referência do jogo', money(it.ref))}</div>
      <h4>Histórico de preço</h4>${state.item.paid ? chart(it.daily) : '<div class="hint">Histórico disponível nos planos Prata e Gold.</div>'}</div>
      <div class="card"><h4>Onde dropa</h4>${(it.hunts || []).map((h) => `<button class="library-row" data-lib="hunt" data-key="${esc(h.key)}"><span>${esc(h.name)}${h.tier ? ` · ${esc(h.tier)}` : ''}<small>${number(h.kills)} abates · caiu ${number(h.hits)}x</small></span><b>${pct(h.pct)}</b></button>`).join('')}
      ${(it.bosses || []).map((b) => `<div class="library-row"><span>Boss: ${esc(b.boss)}</span><b>${pct(b.pct)}</b></div>`).join('')}
      ${(it.monsters || []).length ? `<h4>Monstros que dropam</h4>${it.monsters.map((m) => `<div class="library-row"><span>${esc(m.name)}</span><small>${esc(m.rarity || '')}${m.chance ? ` · ${esc(m.chance)}` : ''}</small></div>`).join('')}` : ''}
      ${!(it.hunts || []).length && !(it.bosses || []).length && !(it.monsters || []).length ? '<div class="hint">Sem locais de drop registrados.</div>' : ''}</div>`;
  }
  function huntDetail() {
    const h = state.hunt?.hunt;
    if (!h) return '<button data-lib="back">← Voltar</button><div class="hint">Ainda não há drops registrados para esta caçada.</div>';
    return `<button data-lib="back">← Voltar</button><div class="card"><h4>${esc(h.name)}${h.tier ? ` · ${esc(h.tier)}` : ''}</h4><div class="hint">${number(h.kills)} abates · ${number(h.hours)} h · ${number(h.users)} jogadores</div></div>
      <div class="card"><h4>Monstros</h4>${(h.mons || []).map((m) => `<div class="library-row"><span>${esc(m.name)}</span><b>${number(m.kills)} abates</b></div>`).join('') || '<div class="hint">Sem registros.</div>'}</div>
      <div class="card"><h4>Itens e chance observada</h4>${(h.items || []).map((it) => `<button class="library-row" data-lib="item" data-id="${Number(it.id)}"><span class="library-item-title">${icon(it.id, it.name)}<span>${esc(it.name)}<small>${number(it.hits)} ocorrências · ${number(it.qty)} unidades</small></span></span><b>${pct(it.pct)}</b></button>`).join('') || '<div class="hint">Sem drops registrados.</div>'}</div>`;
  }
  function itemList() {
    const r = state.items;
    return `<div class="card"><div class="row"><input class="grow" data-lib-field="q" placeholder="Buscar item" value="${esc(state.q)}"><button data-lib="search">Buscar</button></div>
      <div class="row"><select class="grow" data-lib-field="category"><option value="">Todas as categorias</option>${(r?.categories || []).map((c) => `<option value="${esc(c)}" ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div></div>
      <div class="hint">${r ? `${number(r.total)} itens encontrados` : 'Buscando itens...'}</div>
      ${(r?.items || []).map((it) => `<button class="card library-row" data-lib="item" data-id="${Number(it.id)}"><span class="library-item-title">${icon(it.id, it.name)}<span>${esc(it.name)}<small>${esc(it.category)} · ${number(it.drops)} caçadas</small></span></span><span class="library-price">Venda ${money(it.sell)}<small>Compra ${money(it.buy)}</small></span></button>`).join('')}
      ${r && !r.items.length ? '<div class="hint">Nenhum item encontrado.</div>' : ''}
      ${r && r.total > 40 ? `<div class="row library-pages"><button data-lib="prev" ${state.offset ? '' : 'disabled'}>Anterior</button><span>${number(state.offset + 1)}–${number(Math.min(state.offset + 40, r.total))} de ${number(r.total)}</span><button data-lib="next" ${state.offset + 40 < r.total ? '' : 'disabled'}>Próxima</button></div>` : ''}`;
  }
  function huntList() {
    const r = state.hunts;
    const q = state.huntQ.toLocaleLowerCase();
    const hunts = (r?.hunts || []).filter((h) => (!state.mode || h.mode === state.mode) && (!q || `${h.name} ${h.tier}`.toLocaleLowerCase().includes(q)));
    return `<div class="card"><div class="row"><input class="grow" data-lib-field="huntQ" value="${esc(state.huntQ)}" placeholder="Buscar caçada"></div><div class="row"><select data-lib-field="mode"><option value="">Solo e party</option><option value="solo" ${state.mode === 'solo' ? 'selected' : ''}>Solo</option><option value="party" ${state.mode === 'party' ? 'selected' : ''}>Party</option></select><select data-lib-field="sort"><option value="xp" ${state.sort === 'xp' ? 'selected' : ''}>Mais XP/h</option><option value="gold" ${state.sort === 'gold' ? 'selected' : ''}>Mais lucro/h</option></select><button data-lib="filterHunts">Filtrar</button></div></div>
      <div class="hint">${r ? `${number(r.total)} caçadas registradas` : 'Buscando caçadas...'}</div>
      ${hunts.map((h) => `<button class="card library-row" data-lib="hunt" data-key="${esc(h.dropKey)}"><span>${esc(h.name)}${h.tier ? ` · ${esc(h.tier)}` : ''}<small>${esc(h.mode)} · nível médio ${number(h.avgLevel)} · ${number(h.samples)} amostras</small></span><span class="library-price">${number(h.xpH)} XP/h<small>${money(h.profitH)}/h</small></span></button>`).join('')}
      ${r && !hunts.length ? '<div class="hint">Nenhuma caçada com esse filtro.</div>' : ''}
      ${r && !r.paid && r.total > r.hunts.length ? `<div class="hint">Mostrando ${r.hunts.length} de ${r.total}. Ranking completo nos planos Prata e Gold.</div>` : ''}`;
  }
  function html() {
    return `<div class="card"><div class="row"><button data-lib="items" class="${state.view === 'items' ? 'primary' : ''}">Itens e leilão</button><button data-lib="hunts" class="${state.view === 'hunts' ? 'primary' : ''}">Caçadas</button><button data-lib="refresh" title="Atualizar">⟳</button></div><div class="hint">Dados da biblioteca do MultiHunt · somente consulta</div></div>
      ${state.loading ? '<div class="hint">Carregando…</div>' : ''}${state.error ? `<div class="card hint">${esc(state.error)} <button data-lib="refresh">Tentar novamente</button></div>` : ''}
      ${state.detail === 'item' && state.item ? itemDetail() : state.detail === 'hunt' && state.hunt ? huntDetail() : !state.detail ? state.view === 'items' ? itemList() : huntList() : ''}`;
  }
  function click(el) {
    const action = el.dataset.lib;
    if (action === 'items' || action === 'hunts') { state.view = action; state.detail = null; void load(); }
    else if (action === 'search') { state.q = document.querySelector('[data-lib-field=q]')?.value.trim() || ''; state.offset = 0; void load(); }
    else if (action === 'filterHunts') { state.huntQ = document.querySelector('[data-lib-field=huntQ]')?.value.trim() || ''; void load(); }
    else if (action === 'refresh') refresh();
    else if (action === 'next' || action === 'prev') { state.offset = Math.max(0, state.offset + (action === 'next' ? 40 : -40)); void load(); }
    else if (action === 'item') { state.detail = 'item'; state.itemId = Number(el.dataset.id); state.item = null; void load(); }
    else if (action === 'hunt') { state.detail = 'hunt'; state.huntKey = el.dataset.key; state.hunt = null; void load(); }
    else if (action === 'back') { state.detail = null; update(); }
  }
  function change(el) { const name = el.dataset.libField; if (!name) return; state[name] = el.value; if (name === 'category') { state.offset = 0; void load(); } else if (name === 'sort') void load(); else update(); }
  function key(el, e) { if (e.key === 'Enter' && el.dataset.libField) { state[el.dataset.libField] = el.value.trim(); if (state.view === 'items') state.offset = 0; void load(); } }
  function bind(body) {
    body.addEventListener('error', (event) => {
      const image = event.target;
      if (!image?.classList?.contains('library-icon')) return;
      if (image.src.includes('/latest_otbr_anim/')) image.src = image.src.replace('/latest_otbr_anim/', '/latest_otbr/').replace(/\.gif$/, '.png');
      else image.hidden = true;
    }, true);
  }
  return { html, open, click, change, key, bind };
})();
