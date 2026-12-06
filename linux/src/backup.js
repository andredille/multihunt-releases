// Backup na nuvem (plano pago): abas, grupos, configurações e histórico dos personagens.
// Senhas e cookies dos jogos nunca entram: eles ficam nas sessões do aparelho.
'use strict';

const Backup = (() => {
  let lastHash = null;
  let busy = false;
  const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // Tira o que o app refaz sozinho (ícones, catálogos e médias) para o backup ficar pequeno.
  function strip(c) {
    const x = JSON.parse(JSON.stringify(c));
    if (x.ui) delete x.ui.tourDone; // a conclusão do tutorial é local a cada dispositivo
    delete x.autoHuntTelemetryQueue;
    delete x.autoHuntOutsideSince;
    const t = x.tools || {};
    for (const k of ['icons', 'actionIcons', 'bossCatalog', 'huntStats', 'iconPlaceholders']) delete t[k];
    // segurança: só o endereço base de cada conta (sem parâmetros) e nada de moldes de requisição
    for (const a of x.accounts || []) { try { const u = new URL(a.url); a.url = u.origin + u.pathname; } catch {} }
    for (const it of (t.auction && t.auction.items) || []) { delete it.tpl; delete it.accountId; }
    return x;
  }
  async function hash(s) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function save(manual) {
    if (!Lic.pro || busy || typeof cfg === 'undefined' || !cfg) return;
    busy = true;
    try {
      const data = strip(cfg);
      const h = await hash(JSON.stringify(data));
      if (!manual && h === lastHash) return;
      if (manual) Lic.setBackupInfo('Salvando…');
      const r = await window.api.lic.backup(data);
      if (r.ok) {
        lastHash = h;
        Lic.setBackupInfo(`Backup salvo ${when(r.at || Date.now())}`);
      } else if (manual) {
        Lic.setBackupInfo('');
        modal({ title: 'Backup', body: `<p>${esc(r.error)}</p>` });
      }
    } finally { busy = false; }
  }

  async function restore() {
    if (!Lic.pro) return Lic.upsell('O backup na nuvem');
    const r = await window.api.lic.restore();
    if (!r.ok) return modal({ title: 'Restaurar backup', body: `<p>${esc(r.error)}</p>` });
    const n = (r.data && r.data.accounts || []).length;
    const ok = await modal({
      title: 'Restaurar backup',
      body: `<p>Backup de <b>${when(r.at)}</b>${r.device ? ` (${esc(r.device)})` : ''}, com ${n} conta${n === 1 ? '' : 's'}.</p>
        <p>Isso substitui as abas, grupos, configurações e histórico deste computador. Os logins dos jogos não vão no backup: contas que ainda não foram usadas aqui vão pedir login no jogo.</p>`,
      ok: 'Restaurar'
    });
    if (!ok) return;
    if (!r.data.ui) r.data.ui = {};
    r.data.ui.tourDone = cfg.ui.tourDone;
    delete r.data.autoHuntTelemetryQueue;
    delete r.data.autoHuntOutsideSince;
    await window.api.saveConfig(r.data);
    location.reload();
  }

  function init() {
    if (!Lic.pro) return;
    setTimeout(() => save(false), 2 * 60000);
    setInterval(() => save(false), 30 * 60000);
  }
  if (window.appReady) init(); else window.addEventListener('app-ready', init, { once: true });

  return { save, restore };
})();
