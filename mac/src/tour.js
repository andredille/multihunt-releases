// Tutorial rápido: aparece uma vez, na primeira vez que a pessoa entra. Dá para rever pelo botão "?" (F1).
'use strict';

const Tour = (() => {
  const STEPS = [
    { sel: '#btnAddAccount', title: 'Adicione suas contas', text: 'Cada conta do jogo abre numa aba própria, com login e cookies separados. Clique com o botão direito numa conta para silenciar, pausar, mover de grupo ou sair.' },
    { sel: '#tabList', title: 'Suas contas e grupos', text: 'Clique numa conta para trazê-la para o foco. Arraste para reorganizar e use grupos (ex.: "Principais", "Makers") para separar.' },
    { sel: '#viewMode', title: 'Formas de ver as contas', text: 'Abas mostra uma conta por vez. Nos planos Prata e Gold: Grade, 2×2, 1 grande + 1 miniatura, 1 grande + 3 miniaturas e Miniaturas. Clique numa miniatura para trocar a tela grande.', pro: true },
    { sel: '#btnToolChars', title: 'Painel de contas', text: 'Stamina de todos os personagens, lista diária, lucro real por caçada, meta de nível, loot valioso, equipamento, bosses e quests.', pro: true },
    { sel: '#btnToolHunt', title: 'Caçada e comunidade', text: 'Melhor elemento contra os monstros, magias recomendadas e as médias de XP e lucro de quem usa o MultiHunt em cada caçada.', pro: true },
    { sel: '#btnToolAuction', title: 'Leilão', text: 'Acompanhe preços com gráfico e receba aviso quando um item ficar barato ou caro. O app só lê os preços: nunca compra nem vende.', pro: true },
    { sel: '#btnToolAlerts', title: 'Alertas', text: 'Caçada terminou, stamina acabando, nível novo, morte, boss liberado e preço do leilão: tudo aparece aqui e como notificação do Windows.', pro: true },
    { sel: '#btnFocusAudio', title: 'Som e modo leve', text: '🔊 silencia a conta em foco, 🎧 deixa som só na conta em foco e 🍃 (modo leve) reduz o uso do computador nas contas fora de foco.' },
    { sel: '#btnHelp', title: 'Atalhos', text: 'Ctrl+1…9 troca de conta, Ctrl+Shift+1…6 troca o modo de ver, F11 deixa em tela cheia. Aperte F1 a qualquer momento para ver todos os atalhos e as opções.' }
  ];
  let i = 0;
  let list = [];
  const $t = (s) => document.querySelector(s);

  function place() {
    const s = list[i];
    const box = $t('#tour .tour-box');
    const hole = $t('#tour .tour-hole');
    const el = s && document.querySelector(s.sel);
    $t('#tour .tour-step').textContent = `${i + 1} de ${list.length}`;
    $t('#tour h4').textContent = s.title;
    $t('#tour p').textContent = s.text + (s.pro && typeof Lic !== 'undefined' && !Lic.pro ? ' (Prata e Gold)' : '');
    $t('#tour [data-tour=prev]').disabled = i === 0;
    $t('#tour [data-tour=next]').textContent = i === list.length - 1 ? 'Começar' : 'Próximo';
    const r = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
    if (r && r.width) {
      Object.assign(hole.style, { display: 'block', left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
      const bw = 320, bh = box.offsetHeight || 160;
      let left = Math.min(innerWidth - bw - 12, Math.max(12, r.left));
      let top = r.bottom + 14;
      if (top + bh > innerHeight - 12) top = Math.max(12, r.top - bh - 14);
      if (r.width > innerWidth * 0.5 || r.height > innerHeight * 0.5) { left = r.right + 14 < innerWidth - bw ? r.right + 14 : 12; top = Math.max(12, r.top); }
      Object.assign(box.style, { left: left + 'px', top: top + 'px' });
    } else {
      hole.style.display = 'none';
      Object.assign(box.style, { left: (innerWidth - 320) / 2 + 'px', top: innerHeight / 3 + 'px' });
    }
  }

  function end(completed = true) {
    $t('#tour').hidden = true;
    if (completed && typeof cfg !== 'undefined' && cfg) { cfg.ui.tourDone = true; save(); }
    window.removeEventListener('resize', place);
  }

  function start() {
    list = STEPS.filter((s) => document.querySelector(s.sel));
    if (!list.length) return;
    i = 0;
    $t('#tour').hidden = false;
    place();
    window.addEventListener('resize', place);
  }

  function bind() {
    // Um clique em qualquer controle do app encerra o tutorial e chega ao controle.
    document.addEventListener('click', (e) => {
      if (!$t('#tour').hidden && !e.target.closest('#tour .tour-box')) end(false);
    }, true);
    $t('#tour').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]');
      if (!b) return;
      const a = b.dataset.tour;
      if (a === 'skip') return end(true);
      if (a === 'prev' && i > 0) i--;
      if (a === 'next') { if (i >= list.length - 1) return end(true); i++; }
      place();
    });
    document.addEventListener('keydown', (e) => { if (!$t('#tour').hidden && e.key === 'Escape') end(true); });
  }

  function init() {
    bind();
    if (!cfg.ui.tourDone) setTimeout(start, 900);
  }

  return { start, init };
})();

if (window.appReady) Tour.init(); else window.addEventListener('app-ready', () => Tour.init(), { once: true });
