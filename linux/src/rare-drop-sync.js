'use strict';
// Envia em segundo plano os avisos mundiais vistos nas WebViews do jogo.
(function (root) {
  let busy = false, blocked = false, retryAt = 0;
  async function tick() {
    if (busy || Lic.state.status !== 'in' || Date.now() < retryAt) return;
    busy = true;
    try {
      const views = cfg.accounts.map(a => panes.get(a.id)?.wv)
        .filter(wv => wv && /\/game(?:[/?#]|$)/.test(wv.getURL?.() || ''));
      const batches = await Promise.all(views.map(async wv => {
        try {
          const rows = await wv.executeJavaScript('window.__mhRareDropPeek?.() || []');
          return { wv, rows: Array.isArray(rows) ? rows.slice(0, 20) : [] };
        } catch { return { wv, rows: [] }; }
      }));
      const all = batches.flatMap(b => b.rows.map(row => ({ ...row, wv: b.wv })));
      if (!all.length) return;
      const unique = [...new Map(all.map(row => [
        [row.player, row.item, row.boss, row.quantity].map(v => String(v).trim().toLowerCase()).join('\u001f'), row,
      ])).values()];
      for (let start = 0; start < unique.length; start += 20) {
        const chunk = unique.slice(start, start + 20);
        const result = await root.api.lic.rareDrops(chunk.map(({ player, item, boss, quantity }) =>
          ({ player, item, boss, quantity })));
        if (result?.status === 401) { blocked = true; return; }
        if (result?.status === 429) { retryAt = Date.now() + 300000; return; }
        if (result?.status !== 200) { retryAt = Date.now() + 30000; return; }
      }
      const perView = new Map();
      for (const row of all) perView.set(row.wv, Math.max(perView.get(row.wv) || 0, row.id));
      await Promise.all([...perView].map(([wv, lastId]) =>
        wv.executeJavaScript(`window.__mhRareDropAck?.(${Number(lastId)})`).catch(() => {})));
    } catch { retryAt = Date.now() + 30000; }
    finally { busy = false; }
  }
  root.api.lic.onChange?.(state => { if (state.status === 'in') { blocked = false; retryAt = 0; } });
  setInterval(() => { if (!blocked) tick(); }, 5000);
})(window);
