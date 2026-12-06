'use strict';
// A leitura das contas depende de Tools. Se o primeiro carregamento do script falhar,
// tenta outra vez antes de a interface criar as abas do jogo.
(function (root) {
  const report = (reason) => {
    root.__mhToolsRecoveryState = reason;
    try { root.api?.reportError?.({ kind: 'tools-startup', message: reason }); } catch {}
  };
  const start = () => {
    if (typeof Tools === 'undefined' || !root.appReady || root.__mhToolsReady) return;
    try { Tools.init(); }
    catch (error) {
      const message = String(error?.message || error).slice(0, 120);
      root.__mhToolsInitError = message;
      report(`Falha ao iniciar ferramentas: ${message}`);
    }
  };
  root.__mhToolsRecovery = new Promise((resolve) => {
    if (typeof Tools !== 'undefined') { resolve(true); return; }
    root.__mhToolsRecoveryState = 'Recarregando módulo de ferramentas';
    const script = document.createElement('script');
    const timer = setTimeout(() => { report('Tempo esgotado ao carregar tools.js'); resolve(false); }, 5000);
    script.src = new URL('tools.js?recovery=1', document.baseURI).href;
    script.onload = () => {
      clearTimeout(timer);
      const loaded = typeof Tools !== 'undefined';
      if (loaded) root.__mhToolsRecoveryState = 'Módulo recuperado';
      else report('Módulo não iniciou após recarregar');
      resolve(loaded);
      start();
    };
    script.onerror = () => {
      clearTimeout(timer);
      report('Arquivo tools.js não carregou');
      resolve(false);
    };
    document.head.appendChild(script);
  });
  root.addEventListener('app-ready', start, { once: true });
})(window);
