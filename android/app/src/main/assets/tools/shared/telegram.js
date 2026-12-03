// Avisos pelo Telegram: os alertas do app (central 🔔) também vão para o celular, pelo bot do MultiHunt.
// O token do bot fica só no servidor; aqui o app só manda o texto do alerta.
'use strict';

const Telegram = (() => {
  const KINDS = [
    ['nivel', '⬆ Nível novo'], ['cacada', '🏁 Caçada terminou'], ['stamina', '⏱ Stamina acabando'],
    ['staminaCheia', '🔋 Stamina cheia (hora de trocar)'], ['morte', '💀 Morte'], ['boss', '👑 Boss disponível'],
    ['bestiary', '📖 Fase do bestiary'], ['leilao', '💰 Preço do leilão'], ['offline', '📴 MultiHunt parou de responder']
  ];
  let st = null; // resposta de "status" do servidor
  let stAt = 0;
  let busy = false;
  let pollUntil = 0;
  const q = [];
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rerender = () => { if (Tools.tab === 'alerts') Tools.render(); };

  async function refresh() {
    const r = await window.api.lic.telegram('status');
    st = r && !r.error ? r : { available: false, error: r && r.error };
    stAt = Date.now();
    rerender();
    return st;
  }

  /** Chamado pela central de alertas: guarda para enviar junto (a cada 15 s). */
  function queue(kind, text, accId) {
    if (!st || !st.linked || !Lic.pro) return;
    if (st.prefs && st.prefs.kinds && st.prefs.kinds[kind] === false) return;
    const a = cfg.accounts.find((x) => x.id === accId);
    q.push({ kind, text, account: a ? a.name : '' });
    if (q.length > 30) q.splice(0, q.length - 30);
  }
  async function flush() {
    if (!q.length || !st || !st.linked) return;
    const items = q.splice(0, 10);
    const r = await window.api.lic.telegram('notify', { items });
    if (r && r.reason === 'bot_bloqueado') { st.linked = false; rerender(); }
    else if (r && r.error && r.status !== 403) q.unshift(...items.slice(0, 10 - q.length)); // sem conexão: tenta de novo
  }

  // ---------------------------------------------------------------- stamina cheia: hora de trocar de personagem
  function checkFull() {
    if (!Lic.pro || typeof Chars === 'undefined') return;
    const t = Tools.T();
    const full = (t.stamFull = t.stamFull || {});
    for (const r of Chars.staminaRows()) {
      if (r.min == null || !r.name) continue;
      if (r.min >= 12 * 60 - 5 && !(r.live && r.hunting)) {
        if (!full[r.name]) {
          full[r.name] = Date.now();
          Chars.pushAlert(r.accId || null, 'staminaCheia', `${r.name} está com a stamina cheia (12 h): hora de trocar e caçar com ele`, true);
        }
      } else if (r.min < 11 * 60 + 30) delete full[r.name];
    }
  }

  // ---------------------------------------------------------------- painel (topo da central de alertas)
  function html() {
    if (!Lic.pro) return '';
    if (st && !st.available && Date.now() - stAt > 5 * 60000) refresh();
    if (!st) { refresh(); return '<div class="card"><h4>📱 Telegram</h4><div class="hint">Carregando…</div></div>'; }
    if (!st.available) return st.error && !/configurado/.test(st.error) ? '' : '<div class="card"><h4>📱 Telegram</h4><div class="hint">Os avisos pelo Telegram ainda não estão disponíveis.</div></div>';
    if (!st.linked) {
      return `<div class="card"><h4>📱 Avisos no Telegram</h4>
        <div class="hint">Receba estes alertas no celular, pelo Telegram. Clique, toque em <b>Iniciar</b> no bot @${e(st.bot)} e pronto.</div>
        <div class="row"><button class="primary" data-act="tgLink" ${busy ? 'disabled' : ''}>${pollUntil > Date.now() ? 'Aguardando o Telegram…' : 'Ligar Telegram'}</button></div></div>`;
    }
    const p = st.prefs || { kinds: {} };
    const hours = (v) => `<option value="">—</option>${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${v === h ? 'selected' : ''}>${String(h).padStart(2, '0')}h</option>`).join('')}`;
    return `<div class="card"><h4>📱 Avisos no Telegram <span class="tag good">ligado</span></h4>
      <div class="hint">Enviando para ${st.username ? '@' + e(st.username) : e(st.name || 'seu Telegram')}. Os avisos chegam enquanto o MultiHunt estiver aberto.</div>
      <div class="tg-kinds">${KINDS.map(([k, label]) => `<label><input type="checkbox" data-act="tgKind" data-k="${k}" ${p.kinds[k] !== false ? 'checked' : ''}> ${label}</label>`).join('')}</div>
      <div class="row hint">Sem som das <select data-act="tgQuiet" data-w="quietFrom">${hours(p.quietFrom)}</select> às <select data-act="tgQuiet" data-w="quietTo">${hours(p.quietTo)}</select></div>
      <div class="row"><button data-act="tgTest" ${busy ? 'disabled' : ''}>Enviar teste</button><button data-act="tgUnlink" ${busy ? 'disabled' : ''}>Desligar</button></div></div>`;
  }

  async function savePrefs() {
    const r = await window.api.lic.telegram('prefs', { prefs: st.prefs });
    if (r && r.prefs) st.prefs = r.prefs;
  }

  function onClick(act, el) {
    if (act === 'tgLink') {
      busy = true; rerender();
      window.api.lic.telegram('link').then((r) => {
        busy = false;
        if (!r || !r.url) { modal({ title: 'Telegram', body: `<p>${e((r && r.error) || 'Não foi possível gerar o link.')}</p>` }); rerender(); return; }
        window.api.openExternal(r.url);
        // espera a pessoa tocar em "Iniciar" no bot (até 3 min)
        pollUntil = Date.now() + 3 * 60000;
        const tick = async () => { await refresh(); if (!st.linked && Date.now() < pollUntil) setTimeout(tick, 4000); else { pollUntil = 0; rerender(); } };
        setTimeout(tick, 4000);
        rerender();
      });
      return false;
    }
    if (act === 'tgTest') {
      busy = true; rerender();
      window.api.lic.telegram('test').then((r) => {
        busy = false; rerender();
        modal({ title: 'Telegram', body: r && r.sent ? '<p>Mensagem de teste enviada. Confira o Telegram.</p>' : `<p>Não foi possível enviar (${e((r && (r.reason || r.error)) || 'erro')}).</p>` });
      });
      return false;
    }
    if (act === 'tgUnlink') {
      modal({ title: 'Desligar Telegram', body: '<p>Parar de enviar os avisos para o Telegram?</p>', ok: 'Desligar', danger: true }).then(async (f) => {
        if (!f) return;
        await window.api.lic.telegram('unlink');
        await refresh();
      });
      return false;
    }
    if (act === 'tgKind' && st && st.prefs) {
      st.prefs.kinds[el.dataset.k] = el.checked;
      savePrefs();
      return false;
    }
    return false;
  }

  function onChange(act, el) {
    if (act === 'tgQuiet' && st && st.prefs) {
      st.prefs[el.dataset.w] = el.value === '' ? null : Number(el.value);
      savePrefs();
      return false;
    }
    return false;
  }

  function init() {
    if (!Lic.pro) return;
    refresh();
    setInterval(flush, 15000);
    setInterval(checkFull, 60000);
    setTimeout(checkFull, 20000);
    setInterval(() => { if (st && st.linked) refresh(); }, 30 * 60000);
  }

  return { init, queue, flush, html, onClick, onChange, refresh, checkFull, get state() { return st; } };
})();

if (window.appReady) Telegram.init(); else window.addEventListener('app-ready', () => Telegram.init(), { once: true });
