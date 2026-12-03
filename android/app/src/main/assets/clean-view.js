// Tela limpa: deixa só a tela do jogo (some o cabeçalho, a barra de magias/caçada, o chat e as janelas).
// Só muda a aparência: nada é clicado. Chamado com window.__mhClean(true|false).
window.__mhClean = function (on) {
  var id = 'mh-clean-view', s = document.getElementById(id);
  if (!on) { if (s) { s.remove(); dispatchEvent(new Event('resize')); } return; }
  if (!s) { s = document.createElement('style'); s.id = id; (document.head || document.documentElement).appendChild(s); }
  s.textContent = 'app-game-shell > header,.top-banner-stack,.footer-hud,.chat-panel,app-game-shell section.ui-scaled,.vertical-analyzer-strip,.action-editor,.action-slot-popup{display:none!important}' +
    'app-game-viewport{position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:0!important;width:100vw!important;height:100vh!important;z-index:1!important}' +
    'app-game-viewport .viewport-host{width:100%!important;height:100%!important}';
  dispatchEvent(new Event('resize'));
};
