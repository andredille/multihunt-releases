'use strict';
// O texto é gerado de NOTES.md durante a publicação e fica no pacote instalado.
(function () {
  function open() { document.getElementById('newsPanel').hidden = false; }
  function close() { document.getElementById('newsPanel').hidden = true; }
  async function init() {
    document.getElementById('btnNews').addEventListener('click', open);
    document.getElementById('newsClose').addEventListener('click', close);
    document.getElementById('newsPanel').addEventListener('click', e => {
      if (e.target.id === 'newsPanel') close();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const info = await window.api.appInfo().catch(() => null);
    const version = info?.version || 'atual';
    document.getElementById('newsTitle').textContent = `Novidades · ${version}`;
    document.getElementById('newsBody').textContent = window.MULTIHUNT_RELEASE_NOTES || 'Correções e melhorias desta versão.';
    if (cfg.ui.newsSeenVersion === version) return;
    cfg.ui.newsSeenVersion = version;
    save();
    if (cfg.ui.tourDone) setTimeout(open, 1800);
  }
  if (window.appReady) init();
  else window.addEventListener('app-ready', init, { once: true });
})();
