// Ponte entre os painéis do MultiHunt (os mesmos do Windows: Contas, Caçada, Leilão, Alertas)
// e o app Android. Faz o papel do app.js + preload do Electron: contas, plano, servidor e leitura dos jogos.
'use strict';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const COLORS = ['#f0a63a', '#e25555', '#4cc38a', '#4aa3f0', '#a67cf0', '#f06fb4', '#3fd0d0', '#c9d14a'];
const N = window.MHNative; // interface do app (Kotlin)
window.__mhOpenHuntExitPrompt = () => N.openAutoHuntPrompt();
window.__mhCanSync = () => N.loggedIn();

window.addEventListener('error', (e) => { try { N.log('erro: ' + e.message + ' @' + e.filename + ':' + e.lineno); } catch {} });

// ------------------------------------------------------------------ pedidos ao app (com resposta)
const pending = new Map();
let seq = 0;
function ask(kind, a, b, c) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    try { N.ask(id, kind, a == null ? '' : String(a), b == null ? '' : String(b), c == null ? '' : String(c)); }
    catch (e) { pending.delete(id); reject(e); }
  });
}
window.__mhReply = (id, ok, raw) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  let v = null;
  try { v = raw == null || raw === '' ? null : JSON.parse(raw); } catch { v = raw; }
  if (ok) p.resolve(v); else p.reject(new Error(typeof v === 'string' ? v : 'falha'));
};

// ------------------------------------------------------------------ estado (contas vêm do app)
let cfg = null;
let BG = false; // app em segundo plano: lê menos
const panes = new Map(); // id -> { wv }

function loadTools() {
  try { return JSON.parse(N.loadTools() || '{}'); } catch { return {}; }
}
// Gravar os dados do painel é pesado (o arquivo cresce com histórico e drops): no celular grava
// no máximo a cada 30 s e sempre que o app vai para segundo plano.
let saveTimer = 0, dirty = false;
function saveNow() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!dirty || !cfg) return;
  dirty = false;
  try { N.saveTools(JSON.stringify({ tools: cfg.tools || {}, ui: { side: cfg.ui.side || {}, lite: cfg.ui.lite,
    notificationSound: cfg.ui.notificationSound !== false },
    autoHuntProfiles: cfg.autoHuntProfiles || [], autoHuntLastReports: cfg.autoHuntLastReports || {},
    autoHuntEnabledProfiles: cfg.autoHuntEnabledProfiles || [],
    autoHuntAttention: cfg.autoHuntAttention || {},
    autoHuntOutsideSince: cfg.autoHuntOutsideSince || {},
    autoHuntTelemetryQueue: cfg.autoHuntTelemetryQueue || [] })); } catch {}
}
function save() {
  dirty = true;
  if (!saveTimer) saveTimer = setTimeout(saveNow, 30000);
}
window.__mhMobile = true; // o painel lê as contas com menos frequência no celular

/** Lê um jogo: igual ao executeJavaScript do Electron (inclusive quando o resultado é uma Promise). */
const lastBridge = new Map();
const injected = new Set(); // contas cuja página já tem o código de leitura (não precisa reenviar)
const awake = new Map();
function makeWv(accId) {
  return {
    executeJavaScript(code) {
      code = String(code);
      const isHuntCommand = code.includes('function autoHuntPage(');
      const isRewardCommand = isHuntCommand && code.includes('"type":"daily-reward"');
      const isBridge = !isHuntCommand && code.includes('bridge?.snapshot(');
      if (BG) {
        // em segundo plano: não lê o texto da tela e lê o resumo de cada conta no máximo 1x por minuto
        if (!isBridge && !isHuntCommand && /innerText/.test(code)) return Promise.reject(new Error('bg'));
        if (isBridge) {
          const t = lastBridge.get(accId) || 0;
          const interval = window.AutoHuntAlpha?.running ? 10000 : 60000;
          if (Date.now() - t < interval) return Promise.reject(new Error('bg'));
        }
      }
      if (isBridge) lastBridge.set(accId, Date.now());
      const cut = isHuntCommand ? -1 : code.lastIndexOf('\n;');
      let stmts = cut >= 0 ? code.slice(0, cut) : '';
      const expr = (cut >= 0 ? code.slice(cut + 2) : code).trim().replace(/;+$/, '');
      if (isHuntCommand && !isRewardCommand && !injected.has(accId) && window.__mhPremiumBridge) stmts = window.__mhPremiumBridge;
      // o código de leitura (~44 KB) vai uma vez por página; depois só o pedido do resumo
      if (isBridge && injected.has(accId)) stmts = '';
      return ask('exec', accId, stmts, expr).then((v) => {
        if (isBridge || (isHuntCommand && stmts)) {
          if (v == null) injected.delete(accId); // a página recarregou: reenviar na próxima
          else {
            injected.add(accId);
            // só fica "acordada" em segundo plano a conta que está caçando ou num boss
            if (isBridge) {
              const hunting = !!(v.logged && (v.hunt || v.inBossFight));
              if (awake.get(accId) !== hunting) { awake.set(accId, hunting); try { N.awake(accId, hunting); } catch {} }
            }
          }
        }
        return v && v.__pending ? waitAsync(accId, v.__pending) : v;
      });
    },
    reload() { N.reload(accId); },
    getURL() { return panes.get(accId)?.url || ''; },
    loadURL(url) { N.navigate(accId, url); return Promise.resolve(); }
  };
}
async function waitAsync(accId, token) {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    const v = await ask('take', accId, token);
    if (!v || !v.__pending) {
      if (v && v.__err) throw new Error(v.__err);
      return v ? v.v : null;
    }
  }
  throw new Error('tempo esgotado');
}

/** O app manda a lista de contas sempre que algo muda. */
window.__mhSetState = (raw) => {
  const s = JSON.parse(raw);
  cfg.accounts = s.accounts;
  cfg.groups = s.groups;
  cfg.ui.activeId = s.activeId;
  cfg.ui.mode = s.grid ? 'grid' : 'tabs';
  cfg.ui.gridScope = s.gridAll ? 'all' : 'group';
  for (const id of [...panes.keys()]) if (!s.open.includes(id)) { panes.delete(id); injected.delete(id); awake.delete(id); }
  for (const id of s.reloaded || []) injected.delete(id);
  for (const id of s.open) {
    if (!panes.has(id)) panes.set(id, { wv: makeWv(id), url: '', domReady: false });
    const pane = panes.get(id), url = s.pages?.[id] || '';
    if (pane.url !== url) injected.delete(id);
    pane.url = url; pane.domReady = !!url;
  }
  Lic._set(s.plan);
  if (window.appReady) { try { Tools.refreshHeads(); if (typeof Chars !== 'undefined' && Lic.pro) Chars.renderSide(); } catch {} }
};
window.__mhBackground = (b) => { BG = !!b; if (BG) saveNow(); };
window.__mhMobileAutoHuntState = (active) => { try { N.autoHuntActive(!!active); } catch {} };
window.__mhTick = async () => {
  if (!window.AutoHuntAlpha?.running) return;
  try { await Tools.bridgeTick(); } catch {}
  try { await window.AutoHuntAlpha.tick(); } catch {}
};
window.__mhOpen = (which) => {
  if (!window.appReady) return;
  which = which || Tools.tab || 'accounts';
  if (which === 'autohunt' && !Lic.can('autohunt')) { Lic.upsell('Auto Hunt', 'gold'); return; }
  if (!Lic.pro && which !== 'library') { N.panel(false); Lic.upsell('Os painéis de Contas, Caçada, Leilão e Alertas'); return; }
  if (!window.__mhToolsReady) { window.__mhPendingOpen = which; return; }
  if (which === 'autohunt') {
    if (Tools.tab !== 'hunt') document.getElementById('btnToolHunt').click();
    document.getElementById('autoHuntToggle').click();
    return;
  }
  const btn = { accounts: 'btnToolChars', hunt: 'btnToolHunt', auction: 'btnToolAuction', library: 'btnToolLibrary', alerts: 'btnToolAlerts' }[which];
  if (Tools.tab !== which) document.getElementById(btn).click();
};

const acc = (id) => cfg.accounts.find((a) => a.id === id);
const activeAcc = () => acc(cfg.ui.activeId);
function gridAccounts() {
  if (cfg.ui.gridScope === 'all') return cfg.accounts;
  const a = activeAcc();
  const gid = a ? a.groupId : cfg.groups[0] && cfg.groups[0].id;
  return cfg.accounts.filter((x) => x.groupId === gid);
}
function activate(id) { if (acc(id)) { cfg.ui.activeId = id; N.activate(id); } }
function updatePaneHead(a) {
  if (!a || typeof Chars === 'undefined') return;
  let info = '';
  try { info = Chars.headLabel(a.id) || ''; } catch {}
  let set = '';
  try { set = Tools.setLabel(a.id) || ''; } catch {}
  N.head(a.id, [info, set ? '⚔ ' + set : ''].filter(Boolean).join(' · '));
}
function syncToolbar() {}
function renderSidebar() {
  try { N.badge(Tools.T().alerts ? Tools.T().alerts.filter((x) => !x.read).length : 0); } catch {}
}

// ------------------------------------------------------------------ plano
const Lic = (() => {
  let p = { plan: 'free', features: ['tabs'], maxAccounts: 2 };
  return {
    _set(v) { if (v) p = v; },
    get pro() { return p.plan !== 'free'; },
    get max() { return p.maxAccounts || 2; },
    get state() { return { status: 'in', plan: p }; },
    can: (f) => (p.features || []).includes(f),
    upsell: (what, target) => target === 'gold' ? N.upsellGold() : N.upsell(String(what || '')),
    setBackupInfo() {},
    require: () => Promise.resolve()
  };
})();

// ------------------------------------------------------------------ janela de diálogo (igual ao Windows)
function modal({ title, body, ok = 'OK', danger = false }) {
  return new Promise((resolve) => {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    const okBtn = $('#modalOk');
    okBtn.textContent = ok;
    okBtn.className = danger ? 'danger' : 'primary';
    $('#modal').hidden = false;
    const done = (val) => {
      $('#modal').hidden = true;
      $('#modalForm').onsubmit = null; $('#modalCancel').onclick = null;
      resolve(val);
    };
    $('#modalForm').onsubmit = (e) => { e.preventDefault(); done(new FormData($('#modalForm'))); };
    $('#modalCancel').onclick = () => done(null);
  });
}
window.__mhBack = () => {
  if (!$('#autoHuntPanel').hidden) { $('#ahClose').click(); return true; }
  if (!$('#modal').hidden) { $('#modalCancel').click(); return true; }
  return false;
};

// ------------------------------------------------------------------ notificações e arquivos
window.Notification = function (title, opts) {
  const tag = String((opts && opts.tag) || '');
  const acc = tag.startsWith('acc:') ? tag.slice(4) : '';
  try {
    if (acc && N.notifyAcc) N.notifyAcc(String(title || 'MultiHunt'), String((opts && opts.body) || ''), !(opts && opts.silent), acc);
    else N.notify(String(title || 'MultiHunt'), String((opts && opts.body) || ''), !(opts && opts.silent));
  } catch {}
};
window.Notification.permission = 'granted';
window.Notification.requestPermission = () => Promise.resolve('granted');

// exportar CSV/JSON: o Android abre "Compartilhar" (salvar no Drive, enviar no WhatsApp…)
const origClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  if (this.download && /^blob:/.test(this.href)) {
    const name = this.download;
    fetch(this.href).then((r) => r.blob()).then((b) => b.text().then((t) => N.share(name, b.type || 'text/plain', t))).catch(() => {});
    return;
  }
  return origClick.call(this);
};
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="http"]');
  if (a) { e.preventDefault(); N.open(a.href); }
});

// ------------------------------------------------------------------ servidor (mesmas respostas do license.js)
const srv = (path, body, timeout) => ask('api', path, JSON.stringify(body || {}), timeout || 15000);
window.api = {
  getData: async () => {
    const j = (f) => fetch('shared/data/' + f).then((r) => r.json());
    const [monsters, spells] = await Promise.all([j('monsters.json'), j('spells.json')]);
    return { monsters, spells, bridge: null };
  },
  openExternal: (url) => { N.open(String(url)); return Promise.resolve(); },
  reportError: (r) => { try { N.log(JSON.stringify(r).slice(0, 600)); } catch {} },
  saveConfig: () => Promise.resolve(true),
  lic: {
    premium: () => ask('premium'),
    async autoHuntLog(events) {
      if (!N.loggedIn()) return { status: 401, data: {} };
      try { const d = JSON.parse(N.device()); return await srv('/api/app/autohunt-log', {
        deviceId: d.id, platform: 'android', version: d.version,
        events: Array.isArray(events) ? events.slice(0, 10) : [] }, 15000); }
      catch { return { status: 0, data: {} }; }
    },
    async huntSamples(samples) {
      if (!Array.isArray(samples) || !samples.length) return { ok: false };
      try {
        const r = await srv('/api/app/hunt-samples', { samples: samples.slice(0, 50), version: N.version() });
        return r.status === 200 ? { ok: true, saved: r.data.saved } : { ok: false, status: r.status };
      } catch { return { ok: false }; }
    },
    async huntStats() {
      if (!Lic.pro) return null;
      try { const r = await srv('/api/app/hunt-stats', {}); return r.status === 200 ? r.data : null; } catch { return null; }
    },
    async telegram(action, extra) {
      try {
        const r = await srv('/api/app/telegram', Object.assign({ action }, extra || {}));
        if (r.status === 200) return r.data;
        return { error: r.data.message || r.data.error || 'Falha (' + r.status + ')', status: r.status };
      } catch { return { error: 'Sem conexão com o servidor.' }; }
    },
    async auction(action, extra) {
      try {
        const r = await srv('/api/app/auction', Object.assign({ action }, extra || {}), 20000);
        return r.status === 200 ? r.data : { error: r.data.error || 'falha', status: r.status };
      } catch { return { error: 'sem conexão' }; }
    },
    async drops(action, extra) {
      try {
        const r = await srv('/api/app/drops', Object.assign({ action }, extra || {}), 20000);
        return r.status === 200 ? r.data : { error: r.data.error || 'falha', status: r.status };
      } catch { return { error: 'sem conexão' }; }
    },
    async library(action, extra) {
      if (!N.loggedIn()) return { error: 'sem conta', status: 401 };
      try {
        const r = await srv('/api/app/library', Object.assign({ action }, extra || {}), 20000);
        return r.status === 200 ? r.data : { error: r.data.error || 'falha', status: r.status };
      } catch { return { error: 'sem conexão' }; }
    },
    async syncStatus(chars) {
      if (!N.loggedIn()) return { status: 401, data: {} };
      try { const d=JSON.parse(N.device()); return await srv('/api/app/status', { full: true,
        device: { name:d.name, platform:d.platform, version:d.version },
        chars: Array.isArray(chars) ? chars.slice(0, 30) : [] }, 20000); }
      catch { return { status: 0, data: {} }; }
    },
    async syncCatalog(action, extra) {
      if (!N.loggedIn() || !['need','items','monsters'].includes(action)) return { status: 401, data: {} };
      try { return await srv('/api/app/catalog', Object.assign({ action }, extra || {}), 30000); }
      catch { return { status: 0, data: {} }; }
    },
    backup: () => Promise.resolve({ error: 'indisponível no celular' }),
    restore: () => Promise.resolve({ error: 'indisponível no celular' })
  }
};

// ------------------------------------------------------------------ início
(function init() {
  const saved = loadTools();
  cfg = {
    version: 1, groups: [], accounts: [], tools: saved.tools || {},
    ui: Object.assign({ activeId: null, mode: 'tabs', gridScope: 'group', lite: true, notificationSound: true, side: {} }, saved.ui || {}),
    autoHuntProfiles: saved.autoHuntProfiles, autoHuntLastReports: saved.autoHuntLastReports || {},
    autoHuntEnabledProfiles: saved.autoHuntEnabledProfiles || [],
    autoHuntAttention: saved.autoHuntAttention || {},
    autoHuntOutsideSince: saved.autoHuntOutsideSince || {},
    autoHuntTelemetryQueue: saved.autoHuntTelemetryQueue || []
  };
  window.__mhSetState(N.state());
  const soundToggle = document.getElementById('notificationSound');
  if (soundToggle) {
    soundToggle.checked = cfg.ui.notificationSound !== false;
    soundToggle.onchange = () => { cfg.ui.notificationSound = soundToggle.checked; save(); saveNow(); };
  }
  window.appReady = true;
  window.dispatchEvent(new Event('app-ready'));
  // o painel avisa o app quando é fechado pelo ✕
  new MutationObserver(() => N.panel(!$('#tools').hidden)).observe($('#tools'), { attributes: true, attributeFilter: ['hidden'] });
  setTimeout(renderSidebar, 3000);
})();
