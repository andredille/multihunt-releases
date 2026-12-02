// Lucro real por caçada, lista diária por personagem, meta de nível e exportação do histórico.
// Tudo é calculado com o que o app já lê do jogo (somente leitura).
'use strict';

const Extras = (() => {
  const T = () => Tools.T();
  const fmt = (n) => (n == null || isNaN(n) ? '—' : Math.round(Number(n)).toLocaleString('pt-BR'));
  const k = (v) => (v == null || isNaN(v) ? '—' : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)));
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dayKey = (t) => new Date(t).toLocaleDateString('sv-SE');
  const DAY = 86400000;

  // ------------------------------------------------------------------ sessões de caçada (lucro real)
  function sessions(name) {
    const t = T();
    t.sessions = t.sessions || {};
    return (t.sessions[name] = t.sessions[name] || []);
  }

  /** Guarda cada caçada (analisador do jogo) do personagem: duração, XP, loot e gastos. */
  function recordSession(s, now) {
    const an = s.analyzer;
    if (!s.name || !an || !(an.durationMs >= 60000)) return;
    const hi = s.huntInfo || {};
    const start = an.startedAt > 1.7e12 ? an.startedAt : Math.round((now - an.durationMs) / 300000) * 300000;
    const list = sessions(s.name);
    let x = list.find((r) => r.start === start) || list.find((r) => Math.abs(r.start - start) < 6 * 60000 && r.hunt === (hi.name || (s.hunt && s.hunt.name)));
    if (!x) {
      x = { start, hunt: hi.name || (s.hunt && s.hunt.name) || 'Caçada', tier: hi.tierName || (hi.tier != null ? 'Tier ' + (hi.tier + 1) : ''), mode: hi.mode || 'solo', lv: s.level };
      list.push(x);
      if (list.length > 400) list.splice(0, list.length - 400);
    }
    if (an.durationMs < (x.ms || 0)) return; // o analisador foi zerado: é outra sessão
    Object.assign(x, { ms: an.durationMs, xp: an.experience || 0, loot: an.lootValue || 0, waste: an.waste || 0, kills: an.kills || 0, end: now });
  }

  const extraCost = (name) => Number((T().extraCost || {})[name]) || 0;

  function profitRows(name, days = 30) {
    const cut = Date.now() - days * DAY;
    const by = new Map();
    for (const x of sessions(name)) {
      if (!(x.ms >= 10 * 60000) || (x.end || x.start) < cut) continue;
      const key = x.hunt + '|' + (x.tier || '') + '|' + x.mode;
      const r = by.get(key) || { hunt: x.hunt, tier: x.tier, mode: x.mode, n: 0, ms: 0, xp: 0, loot: 0, waste: 0 };
      r.n++; r.ms += x.ms; r.xp += x.xp; r.loot += x.loot; r.waste += x.waste;
      by.set(key, r);
    }
    const extra = extraCost(name);
    return [...by.values()].map((r) => {
      const h = r.ms / 3600000;
      const xpH = r.xp / h, lootH = r.loot / h, wasteH = r.waste / h;
      return { ...r, h, xpH, lootH, wasteH, profitH: lootH - wasteH, realH: lootH - wasteH - extra };
    }).sort((a, b) => b.realH - a.realH);
  }

  function profitHtml(c) {
    if (!c.name) return '<div class="hint">Aguardando o personagem.</div>';
    const rows = profitRows(c.name);
    const extra = extraCost(c.name);
    const input = `<div class="row hint">Outros gastos por hora (imbuements, bless, etc.): <input type="number" min="0" step="100" style="width:110px" value="${extra || ''}" placeholder="0" data-act="xExtra" data-name="${e(c.name)}"> gold/h</div>`;
    if (!rows.length) return `<div class="hint">Aparece depois da primeira caçada de 10 min ou mais com o app aberto. O gasto (poções, runas e munição) vem do analisador do próprio jogo.</div>${input}`;
    const all = rows.reduce((a, r) => ({ ms: a.ms + r.ms, xp: a.xp + r.xp, loot: a.loot + r.loot, waste: a.waste + r.waste }), { ms: 0, xp: 0, loot: 0, waste: 0 });
    const H = all.ms / 3600000;
    const bestXp = [...rows].sort((a, b) => b.xpH - a.xpH)[0];
    const table = `<table class="mini stats"><tr><th>Caçada</th><th>Horas</th><th>XP/h</th><th>Loot/h</th><th>Gasto/h</th><th title="Loot − gasto${extra ? ' − outros gastos' : ''}">Lucro real/h</th></tr>
      ${rows.slice(0, 12).map((r) => `<tr><td>${e(r.hunt)} <span class="hint">${e(r.tier || '')}${r.mode === 'party' ? ' · party' : ''} · ${r.n}×</span></td><td>${r.h.toFixed(1).replace('.', ',')}</td>
        <td>${k(r.xpH)}</td><td>${k(r.lootH)}</td><td>${k(r.wasteH + extra)}</td><td class="${r.realH < 0 ? 'w' : 'r'}"><b>${k(r.realH)}</b></td></tr>`).join('')}</table>`;
    const realTotal = all.loot - all.waste - extra * H;
    return `${table}
      <div class="kv">
        <div><span class="hint">Lucro real (30 dias)</span><b class="${realTotal < 0 ? 'warn' : ''}">${fmt(realTotal)}</b></div>
        <div><span class="hint">Tempo caçando</span><b>${H.toFixed(1).replace('.', ',')} h</b></div>
        <div><span class="hint">Mais lucro</span><b>${e(rows[0].hunt)}</b></div>
        <div><span class="hint">Mais XP</span><b>${e(bestXp.hunt)}</b></div>
      </div>${input}
      <div class="hint">Lucro real = loot − gastos de suprimentos lidos do analisador do jogo${extra ? ' − outros gastos por hora' : ''}. Considera as caçadas de 10 min ou mais dos últimos 30 dias.</div>`;
  }

  // ------------------------------------------------------------------ lista diária
  function dailyState(name) {
    const t = T();
    t.daily = t.daily || {};
    const today = dayKey(Date.now());
    const d = (t.daily[name] = t.daily[name] || {});
    for (const day of Object.keys(d)) if (day < dayKey(Date.now() - 7 * DAY)) delete d[day];
    return (d[today] = d[today] || {});
  }
  const customTasks = () => (T().dailyCustom = T().dailyCustom || []);

  function dailyItems(c) {
    if (!c.name) return [];
    const now = Date.now();
    const items = [];
    const hist = ((T().history || {})[c.name] || { days: {} }).days[dayKey(now)] || {};
    // stamina
    const st = c.staminaMin;
    if (st != null) {
      const huntedH = (hist.huntMs || 0) / 3600000;
      if (st >= 6 * 60 || huntedH >= 1) items.push({ key: 'stamina', icon: '⏱', text: st >= 11 * 60 ? 'Gastar a stamina (está cheia)' : `Caçar (${Math.floor(st / 60)} h de stamina)`, auto: huntedH >= 1, note: huntedH >= 1 ? `caçou ${huntedH.toFixed(1).replace('.', ',')} h hoje` : '' });
    }
    // bosses diários
    const li = T().lootIntel || {};
    const cat = T().bossCatalog || [];
    const boostId = li.boost && li.boost.endsAt > now ? li.boost.bossId : null;
    for (const b of Object.values(c.bosses || {})) {
      const ready = b.locked == null && (!b.availableAt || b.availableAt <= now);
      const done = (b.locked === 'cooldown' || (b.availableAt && b.availableAt > now)) && b.availableAt && b.availableAt - now < 30 * 3600000;
      if (!ready && !done) continue;
      const id = (cat.find((x) => x.name === b.name) || {}).id;
      const boosted = id && id === boostId;
      items.push({ key: 'boss:' + b.name, icon: '👑', text: `Boss ${b.name}${boosted ? ` (boosted +${li.boost.lootBonusPercent}% loot)` : ''}`, auto: done, note: done ? `volta ${new Date(b.availableAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '', hot: boosted });
    }
    // quests não são diárias (o baú abre uma vez por personagem): aqui só entra o baú esperando para ser aberto
    for (const q of c.quests || []) if (q.prizePending) items.push({ key: 'quest:' + q.name, icon: '🎁', text: `Abrir o baú da quest ${q.name}`, auto: false, hot: true });
    // bestiary pronto para desbloquear
    const ready = (c.bestAll || []).filter((b) => b.ready);
    if (ready.length) items.push({ key: 'bestiary', icon: '📖', text: `Desbloquear ${ready.length} fase${ready.length > 1 ? 's' : ''} do bestiary (${ready.slice(0, 2).map((b) => b.name).join(', ')}${ready.length > 2 ? '…' : ''})`, auto: false });
    // tarefas próprias
    for (const tsk of customTasks()) items.push({ key: 'custom:' + tsk, icon: '✎', text: tsk, auto: false, custom: true });
    const marks = dailyState(c.name);
    for (const it of items) it.done = !!(it.auto || marks[it.key]);
    return items;
  }

  function dailyHtml(c) {
    const items = dailyItems(c);
    if (!c.name) return '<div class="hint">Aguardando o personagem.</div>';
    const left = items.filter((i) => !i.done).length;
    const list = items.map((it) => `<label class="daily ${it.done ? 'done' : ''} ${it.hot ? 'hot' : ''}"><input type="checkbox" data-act="xDaily" data-name="${e(c.name)}" data-key="${e(it.key)}" ${it.done ? 'checked' : ''} ${it.auto ? 'disabled title="Marcado automaticamente pelo jogo"' : ''}>
      <span>${it.icon}</span><span class="grow">${e(it.text)}${it.note ? ` <span class="hint">· ${e(it.note)}</span>` : ''}</span>${it.custom ? `<b class="x" data-act="xDelTask" data-task="${e(it.key.slice(7))}" title="Remover esta tarefa de todos os personagens">✕</b>` : ''}</label>`).join('');
    return `<div class="hint">${items.length ? (left ? `${left} de ${items.length} pendentes hoje` : 'Tudo feito hoje ✓') : 'Nada para hoje ainda.'}</div>
      ${list}
      <div class="row"><input class="grow" placeholder="Nova tarefa diária para todos (ex.: recompensa diária)" maxlength="60" data-act="xTaskInput"><button data-act="xAddTask">+</button></div>
      <div class="hint">Bosses e stamina são marcados sozinhos quando o jogo mostra que foram feitos. A lista recomeça todo dia à meia-noite.</div>`;
  }

  /** Resumo da lista diária de todos os personagens (topo do painel Contas). */
  function dailySummaryHtml() {
    const rows = [];
    for (const a of cfg.accounts) {
      const c = Chars.record(a.id);
      if (!c || !c.name) continue;
      const items = dailyItems(c);
      const left = items.filter((i) => !i.done);
      rows.push(`<div class="eq" data-act="selAcc" data-id="${e(a.id)}" style="cursor:pointer"><span>${e(c.name)} <span class="hint">${left.slice(0, 3).map((i) => i.icon + ' ' + e(i.text.replace(/^(Boss|Quest) /, ''))).join(' · ')}${left.length > 3 ? ' …' : ''}</span></span><b class="${left.length ? '' : 'ok'}" title="${left.length} pendentes hoje">${left.length ? left.length : '✓'}</b></div>`);
    }
    return rows.length ? `<div class="card"><h4>📋 Lista diária</h4>${rows.join('')}</div>` : '';
  }

  // ------------------------------------------------------------------ meta de nível
  // XP de um nível para o próximo, na fórmula clássica (50L² − 150L + 200), ajustada pela XP
  // que o próprio jogo mostra para o nível atual.
  const span = (L) => 50 * L * L - 150 * L + 200;
  function xpToLevel(c, target) {
    const h = ((T().history || {})[c.name]) || {};
    const L = c.level;
    if (!L || !target || target <= L) return null;
    const need = h.need || null, exp = h.exp || 0;
    const scale = need ? need / span(L) : 1;
    let total = (need ? need - exp : span(L)) || 0;
    for (let l = L + 1; l < target; l++) total += span(l) * scale;
    return { total, scale };
  }

  function myXpRate(c) {
    const cut = Date.now() - 14 * DAY;
    let ms = 0, xp = 0;
    for (const x of sessions(c.name)) if ((x.end || x.start) >= cut && x.ms >= 10 * 60000) { ms += x.ms; xp += x.xp; }
    if (ms >= 3600000) return { xpH: xp / (ms / 3600000), src: 'suas caçadas dos últimos 14 dias' };
    const rows = ((T().huntStats || {}).rows || []).filter((r) => r.mode === 'solo' && c.level && r.min_level <= c.level * 1.2 && r.max_level >= c.level * 0.8);
    const best = rows.sort((a, b) => b.xp_h - a.xp_h)[0];
    if (best) return { xpH: best.xp_h, src: `média da comunidade em ${best.hunt_name}` };
    if (c.xpH) { const v = Number(String(c.xpH).replace(/\D/g, '')); if (v) return { xpH: v, src: 'caçada atual' }; }
    return null;
  }

  function goalHtml(c) {
    if (!c.name || !c.level) return '<div class="hint">Aguardando o personagem.</div>';
    const goals = (T().goals = T().goals || {});
    const target = Number(goals[c.name]) || c.level + 10;
    const input = `<div class="row">Chegar ao nível <input type="number" min="${c.level + 1}" max="5000" style="width:80px" value="${target}" data-act="xGoal" data-name="${e(c.name)}"></div>`;
    const need = xpToLevel(c, target);
    if (!need) return input + '<div class="hint">Escolha um nível acima do atual.</div>';
    const rate = myXpRate(c);
    const hist = ((T().history || {})[c.name] || { days: {} }).days;
    let huntMs = 0;
    for (let i = 0; i < 7; i++) huntMs += (hist[dayKey(Date.now() - i * DAY)] || {}).huntMs || 0;
    const huntDay = huntMs / 7 / 3600000;
    const hours = rate ? need.total / rate.xpH : null;
    const daysMax = hours != null ? hours / 12 : null; // stamina: no máximo 12 h de caçada por dia
    const daysMine = hours != null && huntDay >= 0.25 ? hours / huntDay : null;
    const when = (d) => (d == null ? '—' : d < 1 ? 'hoje' : `${Math.ceil(d)} dias (${new Date(Date.now() + d * DAY).toLocaleDateString('pt-BR')})`);
    const pctLv = Math.max(0, Math.min(100, ((c.level - (goals[c.name + ':from'] || c.level)) / Math.max(1, target - (goals[c.name + ':from'] || c.level))) * 100));
    return `${input}
      <div class="sbar"><span>Lv ${c.level}</span><span class="bar"><i style="width:${pctLv}%;background:#f0a63a"></i></span><span>Lv ${target}</span></div>
      <div class="kv">
        <div><span class="hint">XP que falta</span><b>${k(need.total)}</b></div>
        <div><span class="hint">Horas de caçada</span><b>${hours != null ? fmt(hours) + ' h' : '—'}</b></div>
        <div><span class="hint">Stamina no máximo (12 h/dia)</span><b>${when(daysMax)}</b></div>
        <div><span class="hint">No seu ritmo${huntDay >= 0.25 ? ` (${huntDay.toFixed(1).replace('.', ',')} h/dia)` : ''}</span><b>${when(daysMine)}</b></div>
      </div>
      <div class="hint">${rate ? `XP/h usada: ${k(rate.xpH)} (${e(rate.src)}).` : 'Cace um pouco com o app aberto para calcular o tempo.'} Estimativa: bônus de XP, eventos e trocas de caçada mudam o resultado.</div>`;
  }

  // ------------------------------------------------------------------ exportar (CSV para Excel)
  function download(name, rows) {
    const csv = '﻿' + rows.map((r) => r.map((v) => {
      const s = v == null ? '' : String(v);
      return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const hrs = (ms) => ((ms || 0) / 3600000).toFixed(2).replace('.', ',');

  function exportDays() {
    const rows = [['Data', 'Personagem', 'Vocação', 'Nível', 'XP ganha', 'Loot', 'Gasto', 'Lucro', 'Horas caçando', 'Abates']];
    for (const [name, h] of Object.entries(T().history || {})) {
      for (const day of Object.keys(h.days || {}).sort()) {
        const d = h.days[day];
        rows.push([day, name, h.voc || '', d.lvl ?? '', Math.round(d.gain || 0), Math.round(d.loot || 0), Math.round(d.waste || 0), Math.round((d.loot || 0) - (d.waste || 0)), hrs(d.huntMs), d.kills || 0]);
      }
    }
    download(`multihunt-xp-e-loot-por-dia-${dayKey(Date.now())}.csv`, rows);
  }

  function exportHunts() {
    const rows = [['Início', 'Personagem', 'Nível', 'Caçada', 'Nível da caçada', 'Modo', 'Horas', 'XP', 'Loot', 'Gasto', 'Lucro', 'Abates', 'XP/h', 'Lucro/h']];
    for (const [name, list] of Object.entries(T().sessions || {})) {
      for (const x of list) {
        const h = (x.ms || 0) / 3600000;
        rows.push([new Date(x.start).toLocaleString('pt-BR'), name, x.lv ?? '', x.hunt, x.tier || '', x.mode, hrs(x.ms), Math.round(x.xp || 0), Math.round(x.loot || 0), Math.round(x.waste || 0), Math.round((x.loot || 0) - (x.waste || 0)), x.kills || 0, h ? Math.round(x.xp / h) : '', h ? Math.round((x.loot - x.waste) / h) : '']);
      }
    }
    rows.splice(1, rows.length - 1, ...rows.slice(1).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    download(`multihunt-cacadas-${dayKey(Date.now())}.csv`, rows);
  }

  const exportHtml = () => `<div class="row"><button data-act="xExportDays">⬇ XP e loot por dia (planilha)</button><button data-act="xExportHunts">⬇ Caçadas (planilha)</button></div>
    <div class="hint">Arquivos .csv de todos os personagens, que abrem no Excel ou no Google Planilhas.</div>`;

  // ------------------------------------------------------------------ eventos (painel de contas)
  function onClick(act, el) {
    if (act === 'xExportDays') { exportDays(); return false; }
    if (act === 'xExportHunts') { exportHunts(); return false; }
    if (act === 'xDaily') {
      const m = dailyState(el.dataset.name);
      if (el.checked) m[el.dataset.key] = true; else delete m[el.dataset.key];
      return true;
    }
    if (act === 'xAddTask') {
      const inp = document.querySelector('[data-act=xTaskInput]');
      const v = String(inp && inp.value || '').trim().slice(0, 60);
      if (v && !customTasks().includes(v)) customTasks().push(v);
      return true;
    }
    if (act === 'xDelTask') {
      const l = customTasks(); const i = l.indexOf(el.dataset.task);
      if (i >= 0) l.splice(i, 1);
      return true;
    }
    return false;
  }

  function onChange(act, el) {
    if (act === 'xExtra') { T().extraCost = T().extraCost || {}; T().extraCost[el.dataset.name] = Math.max(0, Number(el.value) || 0); return true; }
    if (act === 'xGoal') {
      const g = (T().goals = T().goals || {});
      const c = Object.values(T().charsByName || {}).find((x) => x.name === el.dataset.name);
      g[el.dataset.name] = Math.max(1, Math.min(5000, Number(el.value) || 0));
      g[el.dataset.name + ':from'] = c && c.level ? c.level : g[el.dataset.name + ':from'];
      return true;
    }
    return false;
  }

  function onKey(ev) {
    if (ev.key === 'Enter' && ev.target && ev.target.dataset && ev.target.dataset.act === 'xTaskInput') document.querySelector('[data-act=xAddTask]')?.click();
  }

  return { recordSession, profitHtml, dailyHtml, dailySummaryHtml, goalHtml, exportHtml, exportDays, exportHunts, onClick, onChange, onKey, dailyItems, xpToLevel, profitRows };
})();
