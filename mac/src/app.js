// Interface do MultiHunt (renderer).
// Cada conta = um <webview> com partition "persist:acc-<id>", ou seja,
// cookies, localStorage e login totalmente separados das outras contas.
'use strict';

const DEFAULT_URL = 'https://huntera.com.br';

// Erros da interface vão para o relatório de erros (sem dados do jogo), para corrigirmos.
window.addEventListener('error', (e) => {
  try { window.api.reportError({ kind: 'renderer', message: e.message, stack: e.error && e.error.stack ? e.error.stack : `${e.filename}:${e.lineno}:${e.colno}`, context: { mode: (typeof cfg !== 'undefined' && cfg && cfg.ui.mode) || null } }); } catch {}
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  try { window.api.reportError({ kind: 'promise', message: r && r.message ? r.message : String(r), stack: r && r.stack ? r.stack : null }); } catch {}
});
const COLORS = ['#f0a63a', '#e25555', '#4cc38a', '#4aa3f0', '#a67cf0', '#f06fb4', '#3fd0d0', '#c9d14a'];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const partitionOf = (acc) => 'persist:acc-' + acc.id;

let cfg;
const panes = new Map(); // id -> { el, head, wv, timer }

// ------------------------------------------------------------------ config
function defaultConfig() {
  const g = { id: uid(), name: 'Geral', color: COLORS[0], collapsed: false };
  return {
    version: 1,
    groups: [g],
    accounts: [],
    ui: { activeId: null, mode: 'tabs', gridScope: 'group', gridCols: 0, pipSize: 'm', sidebarCollapsed: false, focusAudio: false, notificationSound: true, lite: false, errorReports: true, tourDone: false }
  };
}

function normalize(c) {
  if (!c || !Array.isArray(c.groups) || !Array.isArray(c.accounts)) return defaultConfig();
  if (!c.groups.length) c.groups.push({ id: uid(), name: 'Geral', color: COLORS[0], collapsed: false });
  const gids = new Set(c.groups.map((g) => g.id));
  c.accounts = c.accounts.filter((a) => a && a.id && /^https?:/.test(a.url || ''));
  for (const a of c.accounts) {
    if (!gids.has(a.groupId)) a.groupId = c.groups[0].id;
    a.zoom = Number(a.zoom) || 1;
    a.autoReloadMin = Number(a.autoReloadMin) || 0;
  }
  c.ui = Object.assign(defaultConfig().ui, c.ui || {});
  if (!c.accounts.some((a) => a.id === c.ui.activeId)) c.ui.activeId = c.accounts[0]?.id ?? null;
  return c;
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.api.saveConfig(cfg), 300);
}

const acc = (id) => cfg.accounts.find((a) => a.id === id);
const grp = (id) => cfg.groups.find((g) => g.id === id);
const activeAcc = () => acc(cfg.ui.activeId);
const activeWv = () => panes.get(cfg.ui.activeId)?.wv || null;

// ------------------------------------------------------------------ painéis (webviews)
function createPane(a) {
  const el = document.createElement('div');
  el.className = 'pane';
  el.dataset.id = a.id;

  const head = document.createElement('div');
  head.className = 'pane-head';
  head.innerHTML = `<span class="pname"></span>
    <button data-act="mute" title="Silenciar / ativar som desta conta">🔊</button>
    <button data-act="zout" title="Diminuir zoom">−</button>
    <button data-act="zin" title="Aumentar zoom">+</button>
    <button data-act="reload" title="Recarregar">⟳</button>
    <button data-act="max" title="Abrir em aba">⤢</button>`;
  head.addEventListener('click', (e) => {
    const act = e.target.dataset?.act;
    if (act === 'zout') return changeZoom(a.id, -0.1);
    if (act === 'zin') return changeZoom(a.id, +0.1);
    if (act === 'reload') return panes.get(a.id)?.wv?.reload();
    if (act === 'mute') return toggleMute(a.id);
    if (act === 'max') { activate(a.id); return setMode('tabs'); }
    activate(a.id);
  });
  head.addEventListener('dblclick', () => { activate(a.id); setMode('tabs'); });
  head.addEventListener('contextmenu', (e) => { e.preventDefault(); accountMenu(a.id, e.clientX, e.clientY); });
  el.appendChild(head);

  // Na tela de miniaturas, um clique em qualquer ponto da miniatura traz a conta para o foco.
  const cover = document.createElement('div');
  cover.className = 'pip-cover';
  cover.title = 'Clique para trazer esta conta para o foco';
  cover.addEventListener('click', () => activate(a.id));
  el.appendChild(cover);

  // Tela limpa: botão bem visível; 2 cliques mostram (ou escondem de novo) os comandos do jogo nesta conta
  const cmd = document.createElement('button');
  cmd.className = 'pane-cmd';
  cmd.title = 'Dê 2 cliques para alternar entre a tela limpa e a tela com os comandos do jogo';
  cmd.addEventListener('dblclick', (e) => { e.stopPropagation(); if (!cleanOff.delete(a.id)) cleanOff.add(a.id); applyLayout(); });
  el.appendChild(cmd);

  const p = { el, head, cmd, wv: null, timer: null, recoveryTimer: null, recoveryAttempts: 0 };

  // Se o servidor entregar código-fonte no lugar da página do jogo, esconda
  // a resposta incorreta e tente voltar ao endereço configurado da conta.
  const recovery = document.createElement('div');
  recovery.className = 'page-recovery';
  recovery.hidden = true;
  recovery.innerHTML = '<div><strong>Não foi possível carregar a página do jogo</strong><p>O MultiHunt tentará abrir a conta novamente.</p><button type="button" class="primary">Tentar agora</button></div>';
  recovery.querySelector('button').onclick = () => {
    clearTimeout(p.recoveryTimer);
    p.recoveryAttempts = 0;
    try { p.wv?.loadURL(acc(a.id)?.url || DEFAULT_URL); } catch {}
  };
  el.appendChild(recovery);

  function recoverPage(reason) {
    if (!panes.has(a.id) || panes.get(a.id) !== p) return;
    p.domReady = false;
    recovery.hidden = false;
    const retry = ++p.recoveryAttempts;
    recovery.querySelector('p').textContent = retry <= 3
      ? `Tentando novamente (${retry} de 3)…`
      : 'A página continua indisponível. Toque em “Tentar agora” quando quiser repetir.';
    try { window.api.reportError({ kind: 'game-page', message: reason, context: { host: new URL(p.wv?.getURL() || a.url).host } }); } catch {}
    if (retry > 3) return;
    clearTimeout(p.recoveryTimer);
    p.recoveryTimer = setTimeout(() => {
      if (panes.get(a.id) !== p) return;
      try { p.wv?.loadURL(acc(a.id)?.url || DEFAULT_URL); } catch {}
    }, [0, 3000, 10000, 30000][retry]);
  }

  if (a.suspended) {
    const msg = document.createElement('div');
    msg.className = 'suspended-msg';
    msg.innerHTML = `<div><p>Conta pausada (não consome memória).</p><button class="primary">Retomar</button></div>`;
    msg.querySelector('button').onclick = () => toggleSuspend(a.id);
    el.appendChild(msg);
  } else {
    const wv = document.createElement('webview');
    // partition PRECISA ser definida antes do src e antes de entrar no DOM
    wv.setAttribute('partition', partitionOf(a));
    wv.setAttribute('allowpopups', '');
    wv.setAttribute('webpreferences', 'backgroundThrottling=no');
    wv.setAttribute('src', a.url);
    wv.addEventListener('dom-ready', async () => {
      const cur = acc(a.id);
      if (!cur || panes.get(a.id) !== p) return;
      let page;
      try {
        page = await wv.executeJavaScript(`(() => {
          const type = String(document.contentType || '').toLowerCase();
          const sample = (document.body?.innerText || '').trim().slice(0, 1200);
          const code = (sample.match(/\\b(?:function\\s+\\w+|const\\s+\\w+|var\\s+\\w+|document\\.\\w+|:host\\s*\\{|@media\\s*\\()/g) || []).length;
          return { bad: /(?:javascript|ecmascript|text\\/css|application\\/json)/.test(type)
            || ((type === 'text/plain' || document.querySelector('body > pre')) && code >= 1)
            || (sample.length > 600 && code >= 3 && !document.querySelector('canvas, #root, #app')),
            type };
        })()`);
      } catch { page = null; }
      if (panes.get(a.id) !== p) return;
      if (page?.bad) { recoverPage(`Resposta inesperada do jogo (${page.type || 'tipo desconhecido'})`); return; }
      clearTimeout(p.recoveryTimer);
      p.recoveryAttempts = 0;
      recovery.hidden = true;
      wv.setZoomFactor(cur.zoom || 1);
      p.liteKey = null; // a página recarregou: o CSS do modo leve precisa ser aplicado de novo
      p.fps = null;
      p.clean = null; // a página recarregou: a tela limpa precisa ser aplicada de novo
      p.domReady = true;
      wv.executeJavaScript(GAME_START_JS)
        .then(() => wv.executeJavaScript(RARE_DROP_START_JS))
        .then(() => applyFps()).catch(() => {});
      applyAudio();
      applyLite();
      applyLayout();
      if (cfg.ui.activeId === a.id) syncToolbar();
    });
    const onNav = () => { if (cfg.ui.activeId === a.id) syncToolbar(); };
    wv.addEventListener('did-navigate', onNav);
    // Na grade, clicar dentro do jogo também muda o foco para esta conta.
    wv.addEventListener('focus', () => { if ((cfg.ui.mode === 'grid' || cfg.ui.mode === 'quad') && cfg.ui.activeId !== a.id) activate(a.id); });
    wv.addEventListener('did-navigate-in-page', onNav);
    wv.addEventListener('did-fail-load', (e) => {
      if (e.isMainFrame && e.errorCode !== -3) recoverPage(`Falha ao carregar o jogo (${e.errorCode})`);
    });
    // Se a aba travar/crashar, recarrega sozinha.
    wv.addEventListener('render-process-gone', () => setTimeout(() => { try { wv.reload(); } catch {} }, 2000));
    wv.addEventListener('unresponsive', () => setTimeout(() => { try { wv.reload(); } catch {} }, 10000));
    el.appendChild(wv);
    p.wv = wv;
    if (a.autoReloadMin > 0) p.timer = setInterval(() => { try { wv.reload(); } catch {} }, a.autoReloadMin * 60000);
  }

  $('#views').appendChild(el);
  panes.set(a.id, p);
  updatePaneHead(a);
}

function destroyPane(id) {
  const p = panes.get(id);
  if (!p) return;
  clearInterval(p.timer);
  clearTimeout(p.recoveryTimer);
  p.el.remove();
  panes.delete(id);
}

function rebuildPane(id) {
  destroyPane(id);
  createPane(acc(id));
  applyLayout();
}

function updatePaneHead(a) {
  const p = panes.get(a.id);
  if (!p) return;
  const set = typeof Tools !== 'undefined' ? Tools.setLabel(a.id) : '';
  const pn = p.head.querySelector('.pname');
  pn.textContent = a.name + (a.muted ? ' 🔇' : '');
  const mb = p.head.querySelector('[data-act=mute]');
  if (mb) mb.textContent = a.muted ? '🔇' : '🔊';
  const info = typeof Chars !== 'undefined' ? Chars.headLabel(a.id) : '';
  if (info) { const s = document.createElement('span'); s.className = 'set'; s.textContent = info; pn.appendChild(s); }
  if (set) { const s = document.createElement('span'); s.className = 'set'; s.textContent = '⚔ ' + set; pn.appendChild(s); }
  p.head.title = set ? 'Set recomendado: ' + set : '';
  p.head.style.borderBottomColor = a.color;
}

// ------------------------------------------------------------------ layout
function modeAllowed(mode) {
  if (mode === 'grid' || mode === 'quad') return Lic.can('grid');
  if (mode === 'pip' || mode === 'pip1' || mode === 'pip3') return Lic.can('pip');
  return true;
}
const MODE_NAME = { grid: 'A visualização em grade', quad: 'A visualização 2×2', pip: 'A visualização em miniaturas', pip1: 'A visualização foco + 1 miniatura', pip3: 'A visualização foco + 3 miniaturas' };

function setMode(mode) {
  if (!modeAllowed(mode)) return Lic.upsell(MODE_NAME[mode] || 'Esta visualização');
  cfg.ui.mode = mode;
  applyLayout();
  save();
}

function gridAccounts() {
  if (cfg.ui.gridScope === 'pick') {
    const pick = cfg.accounts.filter((x) => (cfg.ui.gridPick || []).includes(x.id));
    if (pick.length) return pick;
  }
  if (cfg.ui.gridScope === 'all') return cfg.accounts;
  const a = activeAcc();
  const gid = a ? a.groupId : cfg.groups[0].id;
  return cfg.accounts.filter((x) => x.groupId === gid);
}

function applyLayout() {
  if (!modeAllowed(cfg.ui.mode)) cfg.ui.mode = 'tabs';
  const mode = cfg.ui.mode;
  const quad = mode === 'quad';
  const grid = mode === 'grid' || quad;
  const pip = mode === 'pip' || mode === 'pip1' || mode === 'pip3';
  const left3 = mode === 'pip3';
  document.body.classList.toggle('grid', grid);
  document.body.classList.toggle('pip', pip);
  document.body.classList.toggle('pip-left', left3);
  document.body.classList.toggle('quad', quad);
  document.body.classList.toggle('free', !Lic.pro);
  $('#pipSize').value = cfg.ui.pipSize || 'm';
  document.body.classList.toggle('collapsed', !!cfg.ui.sidebarCollapsed);
  document.querySelectorAll('#viewMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === cfg.ui.mode));
  $('#gridScope').value = cfg.ui.gridScope;
  $('#gridCols').value = String(cfg.ui.gridCols);
  $('#btnClean').classList.toggle('on', !!cfg.ui.cleanGrid);
  $('#empty').hidden = cfg.accounts.length > 0;

  // 2×2: a conta ativa e mais três (do grupo ou de todas)
  let gridList = grid ? gridAccounts() : [];
  if (quad) {
    const open = gridList.filter((a) => !a.suspended);
    const act = open.find((a) => a.id === cfg.ui.activeId);
    gridList = (act ? [act, ...open.filter((a) => a !== act)] : open).slice(0, 4);
  }
  const inGrid = new Set(gridList.map((a) => a.id));
  // Miniaturas: as outras contas abertas ficam pequenas (todas no canto, 1 no canto ou 3 na lateral esquerda).
  let thumbs = pip ? gridAccounts().filter((a) => a.id !== cfg.ui.activeId && !a.suspended && panes.get(a.id)) : [];
  if (mode === 'pip1') thumbs = thumbs.slice(0, 1);
  if (left3) thumbs = thumbs.slice(0, 3);
  const size = { s: [220, 140], m: [300, 190], l: [400, 250] }[cfg.ui.pipSize] || [300, 190];
  const vh = $('#views').clientHeight || 600;
  const vw = $('#views').clientWidth || 1000;
  const perCol = Math.max(1, Math.floor((vh - 12) / (size[1] + 26 + 8)));
  const leftW = Math.round(Math.max(200, Math.min(380, vw * 0.24)));
  const leftH = Math.floor((vh - 8 * 4) / 3);
  cfg.accounts.forEach((a, i) => {
    const p = panes.get(a.id);
    if (!p) return;
    p.el.style.order = i; // ordem visual sem mover o elemento (mover recarregaria o jogo)
    p.el.classList.toggle('active', a.id === cfg.ui.activeId);
    p.el.classList.toggle('shown', !grid && a.id === cfg.ui.activeId);
    p.el.classList.toggle('in-grid', inGrid.has(a.id));
    const t = thumbs.findIndex((x) => x.id === a.id);
    p.el.classList.toggle('thumb', t >= 0);
    const cleanHere = !!cfg.ui.cleanGrid && (inGrid.has(a.id) || t >= 0);
    applyClean(a.id, cleanHere && !cleanOff.has(a.id));
    if (p.cmd) { p.cmd.hidden = !cleanHere; p.cmd.textContent = cleanOff.has(a.id) ? '🧹 Tela limpa (2 cliques)' : '🎮 Comandos (2 cliques)'; }
    Object.assign(p.el.style, { width: '', height: '', right: '', bottom: '', left: '', top: '' });
    if (t >= 0 && left3) {
      Object.assign(p.el.style, { width: leftW + 'px', height: leftH + 'px', left: '8px', top: 8 + t * (leftH + 8) + 'px' });
    } else if (t >= 0) {
      const col = Math.floor(t / perCol), row = t % perCol;
      Object.assign(p.el.style, {
        width: size[0] + 'px', height: size[1] + 26 + 'px',
        right: 12 + col * (size[0] + 8) + 'px', bottom: 12 + row * (size[1] + 26 + 8) + 'px'
      });
    } else if (left3 && a.id === cfg.ui.activeId && thumbs.length) {
      p.el.style.left = leftW + 16 + 'px'; // a conta em foco fica à direita das miniaturas
    }
  });

  const views = $('#views');
  if (grid) {
    const n = Math.max(1, inGrid.size);
    const cols = quad ? 2 : cfg.ui.gridCols || Math.ceil(Math.sqrt(n));
    views.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  } else {
    views.style.gridTemplateColumns = '';
  }
  renderSidebar();
  syncToolbar();
  applyAudio();
  applyLite();
  applyFps(inGrid, thumbs);
  if (typeof Chars !== 'undefined' && Lic.pro) {
    try { Chars.renderSide(); }
    catch (e) {
      if (!window.__mhSideRenderFailed) {
        window.__mhSideRenderFailed = true;
        window.__mhStartupWarning = 'sideInfo';
        window.api.reportError({ kind: 'side-panel', message: `Falha no resumo lateral: ${e?.message || e}`,
          stack: e?.stack || null });
      }
    }
  }
}

// ------------------------------------------------------------------ tela limpa (só o jogo)
const cleanOff = new Set(); // contas da grade em que a pessoa abriu os comandos
const CLEAN_VIEW_JS = `// Tela limpa: deixa só a tela do jogo (some o cabeçalho, a barra de magias/caçada, o chat e as janelas).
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
`;
function applyClean(id, on) {
  const p = panes.get(id);
  if (!p || !p.wv || !p.domReady || p.clean === on) return;
  p.clean = on;
  try { p.wv.executeJavaScript(CLEAN_VIEW_JS + `;window.__mhClean(${on})`).catch(() => { p.clean = null; }); } catch { p.clean = null; }
}

/** Escolher quais contas aparecem na grade (e quantas). */
async function gridPickDialog() {
  const cur = new Set(cfg.ui.gridPick && cfg.ui.gridPick.length ? cfg.ui.gridPick : gridAccounts().map((a) => a.id));
  const f = await modal({
    title: 'Contas na grade',
    body: '<p class="hint">Marque as contas que aparecem na grade. As outras continuam abertas e caçando, só não aparecem.</p>' +
      cfg.accounts.map((a) => `<label class="pick-row"><input type="checkbox" name="acc" value="${esc(a.id)}" ${cur.has(a.id) ? 'checked' : ''}> ${esc(a.name)}</label>`).join(''),
    ok: 'Mostrar'
  });
  if (!f) { $('#gridScope').value = cfg.ui.gridScope; return; }
  const ids = f.getAll('acc');
  cfg.ui.gridPick = ids;
  cfg.ui.gridScope = ids.length ? 'pick' : 'group';
  if (ids.length && cfg.ui.mode === 'tabs') cfg.ui.mode = 'grid';
  applyLayout(); save();
}

// ------------------------------------------------------------------ quadros por segundo
// Cada jogo desenha no máximo: conta em foco = cfg.ui.fps (30 por padrão); outras visíveis = 15;
// escondidas = 1 (o jogo continua conectado e caçando, só quase não desenha).
// Sem isso, com 6+ contas todas desenhavam a 60 quadros/s ao mesmo tempo e o computador travava.
let lastVis = { grid: new Set(), thumbs: [] };
function applyFps(inGrid, thumbs) {
  if (inGrid) lastVis = { grid: inGrid, thumbs: thumbs || [] };
  const grid = cfg.ui.mode === 'grid' || cfg.ui.mode === 'quad';
  for (const a of cfg.accounts) {
    const p = panes.get(a.id);
    const wv = p?.wv;
    if (!wv || !p.domReady) continue; // antes do dom-ready o webview não aceita executeJavaScript
    const active = a.id === cfg.ui.activeId;
    const visible = grid ? lastVis.grid.has(a.id) : active || lastVis.thumbs.some((x) => x.id === a.id);
    const fps = !visible ? 1 : active ? cfg.ui.fps || 30 : 15;
    if (p.fps === fps) continue;
    p.fps = fps;
    try { wv.executeJavaScript(`window.__mhFps=${fps}`).catch(() => { p.fps = null; }); } catch { p.fps = null; }
  }
}

// ------------------------------------------------------------------ som e modo leve
/** Som: cada conta pode ser silenciada; com "som só da conta em foco", as outras ficam mudas. */
function applyAudio() {
  for (const a of cfg.accounts) {
    const wv = panes.get(a.id)?.wv;
    if (!wv) continue;
    const mute = !!a.muted || (!!cfg.ui.focusAudio && a.id !== cfg.ui.activeId);
    try { if (wv.isAudioMuted() !== mute) wv.setAudioMuted(mute); } catch {}
  }
  const a = activeAcc();
  const bm = $('#btnMute');
  if (bm) { bm.textContent = a && a.muted ? '🔇' : '🔊'; bm.classList.toggle('on', !!(a && a.muted)); }
  $('#btnFocusAudio')?.classList.toggle('on', !!cfg.ui.focusAudio);
}

// Modo leve: nas contas fora de foco, desliga animações e transições da página
// (menos uso de processador e placa de vídeo). O jogo continua rodando normalmente.
const LITE_CSS = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;scroll-behavior:auto!important}';
function applyLite() {
  for (const a of cfg.accounts) {
    const p = panes.get(a.id);
    const wv = p?.wv;
    if (!wv) continue;
    const want = !!cfg.ui.lite && a.id !== cfg.ui.activeId;
    if (want && !p.liteKey && !p.liteBusy) {
      p.liteBusy = true;
      wv.insertCSS(LITE_CSS).then((k) => { p.liteKey = k; }).catch(() => {}).finally(() => { p.liteBusy = false; });
    } else if (!want && p.liteKey) {
      const k = p.liteKey; p.liteKey = null;
      wv.removeInsertedCSS(k).catch(() => {});
    }
  }
  $('#btnLite')?.classList.toggle('on', !!cfg.ui.lite);
  document.body.classList.toggle('lite', !!cfg.ui.lite);
}
function toggleOption(k) { cfg.ui[k] = !cfg.ui[k]; applyLayout(); save(); }

function activate(id) {
  if (!acc(id)) return;
  if (cfg.ui.activeId === id) { if (typeof Chars !== 'undefined') Chars.markRead(id); return; }
  cfg.ui.activeId = id;
  if (typeof Chars !== 'undefined') Chars.markRead(id);
  applyLayout();
  save();
}

function syncToolbar() {
  const a = activeAcc();
  $('#zoomLabel').textContent = Math.round((a?.zoom || 1) * 100) + '%';
  const set = a && typeof Tools !== 'undefined' ? Tools.setLabel(a.id) : '';
  const info = a && typeof Chars !== 'undefined' ? Chars.headLabel(a.id) : '';
  $('#setLabel').textContent = [info, set ? '⚔ ' + set : ''].filter(Boolean).join('  ·  ');
}

function changeZoom(id, delta) {
  const a = acc(id);
  if (!a) return;
  a.zoom = delta === 0 ? 1 : Math.min(3, Math.max(0.25, Math.round(((a.zoom || 1) + delta) * 100) / 100));
  try { panes.get(id)?.wv?.setZoomFactor(a.zoom); } catch {}
  syncToolbar();
  save();
}

// ------------------------------------------------------------------ barra lateral
let dragId = null;

function renderSidebar() {
  const list = $('#tabList');
  list.innerHTML = '';
  for (const g of cfg.groups) {
    const accounts = cfg.accounts.filter((a) => a.groupId === g.id);
    const gEl = document.createElement('div');
    gEl.className = 'group' + (g.collapsed ? ' collapsed' : '');
    gEl.innerHTML = `<div class="group-head"><span class="caret">▾</span><span class="dot" style="background:${esc(g.color)}"></span>
      <span class="gname">${esc(g.name)}</span><span class="count">${accounts.length}</span></div><div class="tabs"></div>`;
    const head = gEl.querySelector('.group-head');
    head.onclick = () => { g.collapsed = !g.collapsed; renderSidebar(); save(); };
    head.oncontextmenu = (e) => { e.preventDefault(); groupMenu(g.id, e.clientX, e.clientY); };

    // soltar uma conta em cima do grupo = mover para o fim do grupo
    gEl.addEventListener('dragover', (e) => { if (dragId) { e.preventDefault(); gEl.classList.add('drop-target'); } });
    gEl.addEventListener('dragleave', (e) => { if (!gEl.contains(e.relatedTarget)) gEl.classList.remove('drop-target'); });
    gEl.addEventListener('drop', (e) => {
      e.preventDefault();
      gEl.classList.remove('drop-target');
      if (dragId) moveAccount(dragId, null, g.id);
    });

    const tabs = gEl.querySelector('.tabs');
    for (const a of accounts) tabs.appendChild(tabEl(a));
    list.appendChild(gEl);
  }
}

function tabEl(a) {
  const t = document.createElement('div');
  t.className = 'tab' + (a.id === cfg.ui.activeId ? ' active' : '') + (a.suspended ? ' suspended' : '') + (typeof Chars !== 'undefined' && Chars.unread(a.id) ? ' has-alert' : '');
  t.draggable = true;
  t.title = `${a.name}\n${a.url}`;
  const badges = [a.muted ? '🔇' : '', a.autoReloadMin ? '⟳' + a.autoReloadMin + 'm' : '', a.suspended ? '⏸' : ''].join(' ');
  const pic = typeof Chars !== 'undefined' ? Chars.portrait(a.id) : null;
  t.innerHTML = `<span class="avatar${pic ? ' pic' : ''}" style="${pic ? `border-color:${esc(a.color)}` : `background:${esc(a.color)}`}">${pic ? `<img src="${pic}" alt="">` : esc((a.name || '?').trim().charAt(0).toUpperCase())}</span>
    <span class="name">${esc(a.name)}</span><span class="badges">${badges}</span>`;
  t.onclick = () => activate(a.id);
  t.oncontextmenu = (e) => { e.preventDefault(); accountMenu(a.id, e.clientX, e.clientY); };
  t.addEventListener('dragstart', (e) => { dragId = a.id; e.dataTransfer.effectAllowed = 'move'; });
  t.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.drop-before,.drop-target').forEach((x) => x.classList.remove('drop-before', 'drop-target')); });
  t.addEventListener('dragover', (e) => { if (dragId && dragId !== a.id) { e.preventDefault(); e.stopPropagation(); t.classList.add('drop-before'); } });
  t.addEventListener('dragleave', () => t.classList.remove('drop-before'));
  t.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    t.classList.remove('drop-before');
    if (dragId && dragId !== a.id) moveAccount(dragId, a.id, a.groupId);
  });
  return t;
}

// Move a conta `id` para antes de `beforeId` (ou para o fim do grupo se beforeId == null)
function moveAccount(id, beforeId, groupId) {
  const i = cfg.accounts.findIndex((a) => a.id === id);
  if (i < 0) return;
  const [a] = cfg.accounts.splice(i, 1);
  a.groupId = groupId;
  let j;
  if (beforeId) j = cfg.accounts.findIndex((x) => x.id === beforeId);
  else {
    j = -1;
    cfg.accounts.forEach((x, k) => { if (x.groupId === groupId) j = k + 1; });
    if (j === -1) j = cfg.accounts.length;
  }
  cfg.accounts.splice(j < 0 ? cfg.accounts.length : j, 0, a);
  applyLayout();
  save();
}

// ------------------------------------------------------------------ menus
function showMenu(items, x, y) {
  const m = $('#ctxMenu');
  m.innerHTML = '';
  for (const it of items) {
    if (it === '-') { m.appendChild(document.createElement('hr')); continue; }
    const d = document.createElement('div');
    d.textContent = it.label;
    if (it.danger) d.className = 'danger';
    d.onclick = () => { hideMenu(); it.run(); };
    m.appendChild(d);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 4) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 4) + 'px';
}
function hideMenu() { $('#ctxMenu').hidden = true; }
document.addEventListener('click', (e) => { if (!$('#ctxMenu').contains(e.target)) hideMenu(); });
window.addEventListener('blur', hideMenu);

function accountMenu(id, x, y) {
  const a = acc(id);
  const moveTo = cfg.groups.filter((g) => g.id !== a.groupId)
    .map((g) => ({ label: '→ Mover para "' + g.name + '"', run: () => moveAccount(id, null, g.id) }));
  showMenu([
    { label: 'Editar conta…', run: () => editAccount(id) },
    { label: 'Duplicar (nova sessão vazia)', run: () => duplicateAccount(id) },
    { label: a.muted ? 'Ativar som' : 'Silenciar', run: () => toggleMute(id) },
    { label: a.suspended ? 'Retomar' : 'Pausar (libera memória)', run: () => toggleSuspend(id) },
    { label: 'Recarregar', run: () => panes.get(id)?.wv?.reload() },
    ...(moveTo.length ? ['-', ...moveTo] : []),
    '-',
    { label: 'Sair da conta (limpar cookies)', danger: true, run: () => logoutAccount(id) },
    { label: 'Excluir conta', danger: true, run: () => deleteAccount(id) }
  ], x, y);
}

function groupMenu(id, x, y) {
  const i = cfg.groups.findIndex((g) => g.id === id);
  showMenu([
    { label: 'Ver grupo em grade', run: () => {
      const first = cfg.accounts.find((a) => a.groupId === id);
      if (first) cfg.ui.activeId = first.id;
      cfg.ui.gridScope = 'group';
      setMode('grid');
    } },
    { label: 'Editar grupo…', run: () => editGroup(id) },
    { label: 'Nova conta neste grupo…', run: () => addAccount(id) },
    ...(i > 0 ? [{ label: 'Mover grupo para cima', run: () => swapGroups(i, i - 1) }] : []),
    ...(i < cfg.groups.length - 1 ? [{ label: 'Mover grupo para baixo', run: () => swapGroups(i, i + 1) }] : []),
    ...(cfg.groups.length > 1 ? ['-', { label: 'Excluir grupo (contas vão para outro grupo)', danger: true, run: () => deleteGroup(id) }] : [])
  ], x, y);
}

function swapGroups(i, j) {
  [cfg.groups[i], cfg.groups[j]] = [cfg.groups[j], cfg.groups[i]];
  renderSidebar(); save();
}

// ------------------------------------------------------------------ modal
function modal({ title, body, ok = 'OK', danger = false }) {
  return new Promise((resolve) => {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    const okBtn = $('#modalOk');
    okBtn.textContent = ok;
    okBtn.className = danger ? 'danger' : 'primary';
    $('#modal').hidden = false;
    const first = $('#modalBody').querySelector('input:not([type=radio]),select');
    if (first) { first.focus(); first.select?.(); }
    const done = (val) => {
      $('#modal').hidden = true;
      $('#modalForm').onsubmit = null; $('#modalCancel').onclick = null;
      resolve(val);
    };
    $('#modalForm').onsubmit = (e) => { e.preventDefault(); done(new FormData($('#modalForm'))); };
    $('#modalCancel').onclick = () => done(null);
  });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) $('#modalCancel').click(); });

function colorPicker(selected) {
  return `<div class="colors">${COLORS.map((c) => `<label><input type="radio" name="color" value="${c}" ${c === selected ? 'checked' : ''}><span style="background:${c}"></span></label>`).join('')}</div>`;
}

function accountFormBody(a, groupId) {
  const opts = cfg.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === (a?.groupId || groupId) ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
  return `<label>Nome da conta</label><input name="name" required maxlength="40" value="${esc(a?.name || 'Conta ' + (cfg.accounts.length + 1))}">
    <label>Endereço do jogo</label><input name="url" required value="${esc(a?.url || DEFAULT_URL)}">
    <label>Grupo</label><select name="groupId">${opts}</select>
    <label>Recarregar automaticamente a cada (minutos, 0 = nunca)</label><input name="autoReloadMin" type="number" min="0" max="1440" value="${a?.autoReloadMin || 0}">
    <label>Cor</label>${colorPicker(a?.color || COLORS[cfg.accounts.length % COLORS.length])}`;
}

function normUrl(u) {
  u = String(u || '').trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { return new URL(u).href; } catch { return null; }
}

// ------------------------------------------------------------------ limite de contas abertas
const openCount = (exceptId) => cfg.accounts.filter((a) => !a.suspended && a.id !== exceptId).length;

/** No plano gratuito (ou se o plano diminuiu), pausa as contas que passam do limite. */
function enforceLimits() {
  const max = Lic.max;
  const open = cfg.accounts.filter((a) => !a.suspended);
  if (open.length <= max) return false;
  // mantém a conta ativa e as primeiras da lista; pausa o resto
  const keep = new Set([cfg.ui.activeId]);
  for (const a of open) { if (keep.size >= max) break; keep.add(a.id); }
  let n = 0;
  for (const a of open) if (!keep.has(a.id)) { a.suspended = true; n++; }
  if (n) setTimeout(() => modal({
    title: 'Limite de contas abertas',
    body: `<p>Seu plano permite <b>${max}</b> contas do jogo abertas ao mesmo tempo. ${n === 1 ? 'Uma conta foi pausada' : n + ' contas foram pausadas'} (os logins continuam salvos).</p>
      ${Lic.pro ? '' : '<p>Nos planos <b>Prata e Gold</b> você abre até 10 contas ao mesmo tempo.</p>'}`
  }), 300);
  return n > 0;
}

function overLimitMsg() {
  return Lic.pro
    ? modal({ title: 'Limite de contas abertas', body: `<p>Você já tem ${Lic.max} contas abertas. Pause uma conta para abrir outra.</p>` })
    : Lic.upsell(`Abrir mais de ${Lic.max} contas do jogo ao mesmo tempo`);
}

// ------------------------------------------------------------------ ações de conta
async function addAccount(groupId) {
  const f = await modal({ title: 'Nova conta', body: accountFormBody(null, groupId || activeAcc()?.groupId || cfg.groups[0].id), ok: 'Criar' });
  if (!f) return;
  const url = normUrl(f.get('url'));
  if (!url) return;
  const a = {
    id: uid(), name: f.get('name').trim(), url, groupId: f.get('groupId'),
    color: f.get('color') || COLORS[0], zoom: 1, muted: false, suspended: openCount() >= Lic.max,
    autoReloadMin: Number(f.get('autoReloadMin')) || 0
  };
  if (a.suspended) setTimeout(overLimitMsg, 300);
  cfg.accounts.push(a);
  createPane(a);
  activate(a.id);
}

async function editAccount(id) {
  const a = acc(id);
  const f = await modal({ title: 'Editar conta', body: accountFormBody(a), ok: 'Salvar' });
  if (!f) return;
  const url = normUrl(f.get('url'));
  const oldReload = a.autoReloadMin, oldUrl = a.url;
  a.name = f.get('name').trim() || a.name;
  if (url) a.url = url;
  a.color = f.get('color') || a.color;
  a.autoReloadMin = Number(f.get('autoReloadMin')) || 0;
  const newGroup = f.get('groupId');
  if (newGroup !== a.groupId) moveAccount(id, null, newGroup);
  if (oldReload !== a.autoReloadMin || (oldUrl !== a.url && !a.suspended)) rebuildPane(id);
  updatePaneHead(a);
  applyLayout();
  save();
}

function duplicateAccount(id) {
  const a = acc(id);
  const copy = { ...a, id: uid(), name: a.name + ' (2)', suspended: openCount() >= Lic.max };
  if (copy.suspended) setTimeout(overLimitMsg, 300);
  cfg.accounts.splice(cfg.accounts.indexOf(a) + 1, 0, copy);
  createPane(copy);
  activate(copy.id);
}

function toggleMute(id) {
  const a = acc(id);
  if (!a) return;
  a.muted = !a.muted;
  applyAudio();
  updatePaneHead(a);
  renderSidebar();
  save();
}

function toggleSuspend(id) {
  const a = acc(id);
  if (a.suspended && openCount(id) >= Lic.max) return overLimitMsg();
  a.suspended = !a.suspended;
  rebuildPane(id);
  save();
}

async function logoutAccount(id) {
  const a = acc(id);
  const f = await modal({ title: 'Sair da conta', body: `<p>Isso apaga cookies, cache e dados salvos da conta <b>${esc(a.name)}</b>. Você terá que fazer login de novo. Não dá para desfazer.</p>`, ok: 'Limpar e sair', danger: true });
  if (!f) return;
  await window.api.clearSession(partitionOf(a));
  rebuildPane(id);
}

async function deleteAccount(id) {
  const a = acc(id);
  const f = await modal({ title: 'Excluir conta', body: `<p>Excluir <b>${esc(a.name)}</b> do aplicativo e apagar os dados de login salvos dela? Não dá para desfazer.</p><p>(A conta no jogo continua existindo.)</p>`, ok: 'Excluir', danger: true });
  if (!f) return;
  destroyPane(id);
  await window.api.clearSession(partitionOf(a));
  const idx = cfg.accounts.indexOf(a);
  cfg.accounts.splice(idx, 1);
  if (cfg.ui.activeId === id) cfg.ui.activeId = (cfg.accounts[idx] || cfg.accounts[idx - 1])?.id ?? null;
  applyLayout();
  save();
}

// ------------------------------------------------------------------ ações de grupo
async function addGroup() {
  const f = await modal({ title: 'Novo grupo', body: `<label>Nome</label><input name="name" required maxlength="30" value="Grupo ${cfg.groups.length + 1}"><label>Cor</label>${colorPicker(COLORS[cfg.groups.length % COLORS.length])}`, ok: 'Criar' });
  if (!f) return;
  cfg.groups.push({ id: uid(), name: f.get('name').trim(), color: f.get('color') || COLORS[0], collapsed: false });
  renderSidebar(); save();
}

async function editGroup(id) {
  const g = grp(id);
  const f = await modal({ title: 'Editar grupo', body: `<label>Nome</label><input name="name" required maxlength="30" value="${esc(g.name)}"><label>Cor</label>${colorPicker(g.color)}`, ok: 'Salvar' });
  if (!f) return;
  g.name = f.get('name').trim() || g.name;
  g.color = f.get('color') || g.color;
  renderSidebar(); save();
}

async function deleteGroup(id) {
  const g = grp(id);
  const target = cfg.groups.find((x) => x.id !== id);
  const f = await modal({ title: 'Excluir grupo', body: `<p>Excluir o grupo <b>${esc(g.name)}</b>? As contas dele vão para <b>${esc(target.name)}</b> (nenhum login é apagado).</p>`, ok: 'Excluir', danger: true });
  if (!f) return;
  for (const a of cfg.accounts) if (a.groupId === id) a.groupId = target.id;
  cfg.groups = cfg.groups.filter((x) => x.id !== id);
  applyLayout(); save();
}

// ------------------------------------------------------------------ exportar / importar
function exportCfg() {
  // Só a organização (nomes, grupos, endereços). Senhas e cookies nunca saem daqui.
  const exported = { ...cfg, ui: { ...cfg.ui }, exportedAt: new Date().toISOString() };
  delete exported.ui.tourDone; // o tutorial pertence a este dispositivo
  const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'multihunt-organizacao.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importCfg(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return modal({ title: 'Arquivo inválido', body: '<p>Não consegui ler esse arquivo.</p>' }); }
  const f = await modal({ title: 'Importar organização', body: '<p>Isso substitui as abas e grupos atuais pelos do arquivo. Logins já salvos neste computador para as mesmas contas são mantidos.</p>', ok: 'Importar' });
  if (!f) return;
  for (const id of [...panes.keys()]) destroyPane(id);
  const localTourDone = cfg.ui.tourDone;
  cfg = normalize(data);
  cfg.ui.tourDone = localTourDone;
  cfg.autoHuntTelemetryQueue = [];
  cfg.autoHuntOutsideSince = {};
  enforceLimits();
  delete cfg.exportedAt;
  cfg.accounts.forEach(createPane);
  applyLayout(); save();
}

// ------------------------------------------------------------------ atalhos e barra de ferramentas
function cycle(dir) {
  const list = cfg.ui.mode !== 'tabs' ? gridAccounts() : cfg.accounts;
  if (!list.length) return;
  const i = list.findIndex((a) => a.id === cfg.ui.activeId);
  activate(list[(i + dir + list.length) % list.length].id);
}

function handleShortcut(k) {
  const wv = activeWv();
  const id = cfg.ui.activeId;
  switch (k) {
    case 'new': return addAccount();
    case 'next': return cycle(1);
    case 'prev': return cycle(-1);
    case 'reload': return wv?.reload();
    case 'grid': return setMode(cfg.ui.mode === 'grid' ? 'tabs' : 'grid');
    case 'pip': { const order = ['tabs', 'pip1', 'pip3', 'quad', 'pip']; return setMode(order[(order.indexOf(cfg.ui.mode) + 1) % order.length]); }
    case 'zin': return id && changeZoom(id, 0.1);
    case 'zout': return id && changeZoom(id, -0.1);
    case 'z0': return id && changeZoom(id, 0);
    case 'mute': return id && toggleMute(id);
    case 'focusAudio': return toggleOption('focusAudio');
    case 'lite': return toggleOption('lite');
    case 'sidebar': cfg.ui.sidebarCollapsed = !cfg.ui.sidebarCollapsed; applyLayout(); return save();
    case 'help': return showHelp();
    default:
      if (/^n[1-9]$/.test(k)) { const a = cfg.accounts[Number(k[1]) - 1]; if (a) activate(a.id); }
      else if (/^mode[1-6]$/.test(k)) setMode(['tabs', 'grid', 'quad', 'pip1', 'pip3', 'pip'][Number(k[4]) - 1]);
      else if (k.startsWith('panel:')) document.getElementById({ alerts: 'btnToolAlerts', accounts: 'btnToolChars', hunt: 'btnToolHunt', auction: 'btnToolAuction' }[k.slice(6)])?.click();
  }
}

function bindUi() {
  $('#btnAddAccount').onclick = () => addAccount();
  $('#btnEmptyAdd').onclick = () => addAccount();
  $('#btnAddGroup').onclick = addGroup;
  $('#btnCollapse').onclick = () => { cfg.ui.sidebarCollapsed = !cfg.ui.sidebarCollapsed; applyLayout(); save(); };
  $('#btnReload').onclick = () => handleShortcut('reload');
  $('#btnHome').onclick = () => { const a = activeAcc(); activeWv()?.loadURL(a.url); };
  $('#btnZoomIn').onclick = () => handleShortcut('zin');
  $('#btnZoomOut').onclick = () => handleShortcut('zout');
  $('#zoomLabel').ondblclick = () => handleShortcut('z0');
  $('#btnMute').onclick = () => handleShortcut('mute');
  $('#btnFocusAudio').onclick = () => toggleOption('focusAudio');
  $('#btnLite').onclick = () => toggleOption('lite');
  $('#btnHelp').onclick = showHelp;
  document.querySelectorAll('#viewMode button').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
  $('#gridScope').onchange = (e) => { if (e.target.value === 'pick') { gridPickDialog(); return; } cfg.ui.gridScope = e.target.value; applyLayout(); save(); };
  $('#btnClean').onclick = () => { cfg.ui.cleanGrid = !cfg.ui.cleanGrid; applyLayout(); save(); };
  $('#gridCols').onchange = (e) => { cfg.ui.gridCols = Number(e.target.value); applyLayout(); save(); };
  $('#pipSize').onchange = (e) => { cfg.ui.pipSize = e.target.value; applyLayout(); save(); };
  window.addEventListener('resize', () => { if (cfg.ui.mode === 'pip') applyLayout(); });
  $('#btnExport').onclick = exportCfg;
  $('#btnImport').onclick = () => $('#importFile').click();
  $('#importFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importCfg(f); };
  window.api.onShortcut(handleShortcut);
}

// ------------------------------------------------------------------ ajuda: atalhos, opções e tutorial
const SHORTCUTS = [
  ['Ctrl+1 … Ctrl+9', 'Ir para a conta 1 a 9'],
  ['Ctrl+Tab / Ctrl+Shift+Tab', 'Próxima / conta anterior'],
  ['Ctrl+Shift+1 … 6', 'Modo: Abas, Grade, 2×2, 1+1, 1+3, Miniaturas'],
  ['Ctrl+G / Ctrl+P', 'Liga a grade / alterna os modos com miniaturas'],
  ['Ctrl+T', 'Nova conta'],
  ['F5 ou Ctrl+R', 'Recarregar a conta'],
  ['Ctrl+M', 'Silenciar / ativar som da conta'],
  ['Ctrl+Shift+M', 'Som só da conta em foco'],
  ['Ctrl+Shift+L', 'Modo leve'],
  ['Ctrl+B', 'Recolher / abrir a barra lateral'],
  ['Ctrl+Shift+C / H / K / A', 'Painéis Contas, Caçada, Leilão e Alertas'],
  ['Ctrl+= / Ctrl+- / Ctrl+0', 'Zoom da conta'],
  ['F11', 'Tela cheia'],
  ['F1', 'Esta ajuda']
];
async function showHelp() {
  const chk = (k, label, hint) => `<label class="opt"><input type="checkbox" name="${k}" ${cfg.ui[k] ? 'checked' : ''}> <span><b>${label}</b><br><span class="hint">${hint}</span></span></label>`;
  const pending = modal({
    title: 'Atalhos e opções',
    body: `<table class="mini keys">${SHORTCUTS.map(([k, d]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(d)}</td></tr>`).join('')}</table>
      <h4 style="margin:12px 0 4px">Opções</h4>
      ${chk('focusAudio', 'Som só da conta em foco', 'As outras contas ficam mudas; ao trocar de conta, o som acompanha.')}
      ${chk('notificationSound', 'Som dos alertas', 'Toca um aviso quando uma notificação importante chegar. Os alertas visuais continuam ativos.')}
      ${chk('lite', 'Modo leve', 'Nas contas fora de foco, corta animações e lê o jogo com menos frequência. Bom para computadores mais fracos.')}
      <label class="opt"><span><b>Quadros por segundo da conta em foco</b><br><span class="hint">Menos quadros = computador mais frio. As outras contas visíveis desenham a 15 e as escondidas quase não desenham (continuam caçando).</span></span>
        <select name="fps">${[20, 30, 45, 60].map((n) => `<option value="${n}" ${(cfg.ui.fps || 30) === n ? 'selected' : ''}>${n}${n === 30 ? ' (padrão)' : ''}</option>`).join('')}</select></label>
      ${chk('errorReports', 'Enviar relatórios de erro', 'Quando algo falha, o app envia a mensagem técnica do erro (sem senhas nem dados do jogo) para corrigirmos.')}
      <p class="hint" id="memoryStats">Calculando uso de memória…</p>
      <p><button type="button" class="link" id="helpTour">Ver o tutorial rápido de novo</button></p>`,
    ok: 'Salvar'
  });
  window.api.memoryStats().then(stats => {
    const el = $('#memoryStats');
    if (el) el.textContent = `Uso aproximado: ${stats.ramMb} MB de RAM em ${stats.processes} processos · ${stats.cacheMb} MB de cache HTTP · ${stats.openAccounts} conta(s) aberta(s).`;
  }).catch(() => { const el=$('#memoryStats'); if (el) el.textContent='Uso de memória indisponível'; });
  const f = await pending;
  if (!f) return;
  for (const k of ['focusAudio', 'notificationSound', 'lite', 'errorReports']) cfg.ui[k] = f.get(k) === 'on';
  cfg.ui.fps = Number(f.get('fps')) || 30;
  window.api.setErrorReports(cfg.ui.errorReports !== false);
  applyLayout();
  save();
}
document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'helpTour') { $('#modalCancel').click(); setTimeout(() => typeof Tour !== 'undefined' && Tour.start(), 150); }
});

// ------------------------------------------------------------------ início
(async function init() {
  await Lic.require(); // é preciso entrar com uma conta MultiHunt (grátis ou registrada)
  cfg = normalize(await window.api.loadConfig());
  window.api.setErrorReports(cfg.ui.errorReports !== false);
  enforceLimits();
  bindUi();
  // Um erro em uma aba ou no resumo lateral não deve impedir os outros módulos
  // (Auto Hunt, caçada, leilão e contas) de receberem o evento app-ready.
  for (const account of cfg.accounts) {
    try { createPane(account); }
    catch (e) {
      window.api.reportError({ kind: 'startup', message: `Falha ao abrir aba: ${e?.message || e}`,
        stack: e?.stack || null, context: { stage: 'createPane' } });
    }
  }
  try { applyLayout(); }
  catch (e) {
    window.__mhStartupWarning = 'layout';
    window.api.reportError({ kind: 'startup', message: `Falha no layout: ${e?.message || e}`,
      stack: e?.stack || null, context: { stage: 'applyLayout' } });
  }
  try { save(); }
  catch (e) {
    window.api.reportError({ kind: 'startup', message: `Falha ao salvar configuração: ${e?.message || e}`,
      stack: e?.stack || null, context: { stage: 'save' } });
  }
  window.appReady = true;
  window.dispatchEvent(new Event('app-ready'));
})();
