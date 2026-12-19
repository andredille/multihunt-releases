// Processo principal do Electron: cria a janela, guarda a configuração
// e cuida das sessões isoladas (uma "partition" por conta).
const { app, BrowserWindow, ipcMain, session, shell, Menu, clipboard, webContents, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const License = require('./license');
const { createCacheMaintenance } = require('./cache-maintenance');

// Migração: a versão anterior se chamava "Idle Multicontas" e guardava logins/config em outra pasta.
// Na primeira execução do MultiHunt, copia tudo (inclusive as sessões logadas) para a pasta nova.
(function migrateOldData() {
  return; // diagnóstico: não copiar sessões da instalação estável
  try {
    const newDir = app.getPath('userData');
    const oldDir = path.join(app.getPath('appData'), 'Idle Multicontas');
    if (fs.existsSync(path.join(newDir, 'config.json')) || !fs.existsSync(path.join(oldDir, 'config.json'))) return;
    fs.mkdirSync(newDir, { recursive: true });
    fs.cpSync(oldDir, newDir, { recursive: true, force: false, errorOnExist: false });
  } catch (e) { console.error('migração falhou', e); }
})();

// ------------------------------------------------------------------ relatórios de erro
// Junta os erros técnicos (do programa, da interface e das abas do jogo que travam) e envia
// a cada 30 s. Sem senhas, cookies ou textos do jogo. Pode ser desligado nas opções.
const Errors = (() => {
  let enabled = true;
  const queue = [];
  const seen = new Map(); // chave -> vezes nesta sessão
  let sent = 0;
  const clean = (s, n) => String(s == null ? '' : s)
    .replace(/[A-Z]:\\Users\\[^\\]+/gi, '%USER%')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1') // sem parâmetros de endereço (podem ter tokens)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '%EMAIL%')
    .slice(0, n);
  function report(kind, message, stack, context) {
    if (!enabled || !message) return;
    const key = kind + '|' + String(message).slice(0, 200);
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    if (n > 1 || sent + queue.length >= 25) return; // cada erro uma vez por sessão, no máximo 25
    queue.push({ kind: clean(kind, 40), message: clean(message, 500), stack: clean(stack, 4000) || null, context: context || null });
  }
  async function flush() {
    if (!enabled || !queue.length) return;
    const batch = queue.splice(0, 10);
    sent += batch.length;
    try { await License.errorReport(batch); } catch {}
  }
  setInterval(flush, 30000).unref?.();
  return { report, flush, setEnabled: (v) => { enabled = v !== false; if (!enabled) queue.length = 0; } };
})();
process.on('uncaughtException', (e) => { console.error(e); Errors.report('main', e && e.message, e && e.stack); });
process.on('unhandledRejection', (e) => { Errors.report('main', e && (e.message || String(e)), e && e.stack); });
app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && d.reason !== 'killed') Errors.report('main', `processo ${d.type} parou: ${d.reason}`, null, { exitCode: d.exitCode, name: d.name || null }); });

const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const REMOTE_FILE = () => path.join(app.getPath('userData'), 'remote-trust.dat');
function remoteAccounts() {
  try {
    const raw = fs.readFileSync(REMOTE_FILE(), 'utf8');
    const value = raw.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'))
      : process.platform === 'linux' && raw.startsWith('plain:') ? raw.slice(6) : '';
    const state = JSON.parse(value);
    if (state?.accounts && typeof state.accounts === 'object' && !Array.isArray(state.accounts))
      return state.accounts;
    // Migra o único pareamento salvo pela versão tester anterior.
    if (state?.email && state?.peerId) return { [String(state.email).toLowerCase()]: state };
  } catch {}
  return {};
}
function remoteStored() {
  const email = String(License.state().user?.email || '').trim().toLowerCase();
  return email ? remoteAccounts()[email] || null : null;
}
function saveRemoteStored(value) {
  const user = License.state().user;
  if (License.state().status !== 'in' || !user?.email || !value || typeof value !== 'object') return false;
  const hex = (s, n) => typeof s === 'string' && new RegExp(`^[a-f0-9]{${n}}$`, 'i').test(s);
  if (!/^multihunt-[a-f0-9]{32}$/i.test(value.peerId || '') || !hex(value.pairSecret, 48) ||
      !Array.isArray(value.devices) || value.devices.length > 12) return false;
  const devices = value.devices.map(d => ({ id: d.id, name: String(d.name || 'Celular').slice(0, 60),
    secret: d.secret, control: d.control === true, lastSeen: Number(d.lastSeen) || 0 }));
  if (devices.some(d => !hex(d.id, 32) || !hex(d.secret, 48))) return false;
  const email = String(user.email).trim().toLowerCase();
  const state = { email, peerId: value.peerId, pairSecret: value.pairSecret,
    alwaysOn: value.alwaysOn === true, devices };
  const accounts = remoteAccounts();
  accounts[email] = state;
  const json = JSON.stringify({ accounts });
  let data;
  if (safeStorage.isEncryptionAvailable() &&
      !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text'))
    data = 'enc:' + safeStorage.encryptString(json).toString('base64');
  else if (process.platform === 'linux') data = 'plain:' + json;
  else return false;
  try {
    const file = REMOTE_FILE(), tmp = file + '.tmp';
    fs.writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
    fs.chmodSync(file, 0o600);
    return true;
  } catch { return false; }
}
const isSessionActive = ses => webContents.getAllWebContents().some(wc =>
  !wc.isDestroyed() && wc.getType() === 'webview' && wc.session === ses);

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
  } catch {
    return null; // primeira execução: o renderer cria o padrão
  }
}

function saveConfig(cfg) {
  const tmp = CONFIG_FILE() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE()); // escrita atômica
}

let win;
let remoteEnabled = false;
let remoteControl = false;
const remoteSizes = new Map();

function remoteGame(accountId) {
  if (!remoteEnabled || License.state().status !== 'in') return null;
  const id = String(accountId || '');
  // A janela do próprio MultiHunt dá acesso à configuração existente do Auto Hunt.
  if (id === '__app__') return win && !win.isDestroyed() ? win.webContents : null;
  const account = loadConfig()?.accounts?.find(a => a.id === id && !a.suspended);
  if (!account) return null;
  const ses = session.fromPartition('persist:acc-' + id);
  return webContents.getAllWebContents().find(wc => {
    if (wc.isDestroyed() || wc.getType() !== 'webview' || wc.session !== ses) return false;
    try { const host = new URL(wc.getURL()).hostname; return host === 'huntera.com.br' || host.endsWith('.huntera.com.br'); }
    catch { return false; }
  }) || null;
}

function shortcutFor(i) {
  const k = i.key;
  const l = String(k).toLowerCase();
  if (k === 'F5') return 'reload';
  if (k === 'F1') return 'help';
  if (k === 'F11') return 'fullscreen';
  if (!i.control) return null;
  if (k === 'Tab') return i.shift ? 'prev' : 'next';
  if (i.shift) {
    // Ctrl+Shift+1…6: modos de visualização
    const code = String(i.code || '');
    const d = /^Digit([1-6])$/.test(code) ? code.slice(5) : /^[1-6]$/.test(k) ? k : null;
    if (d) return 'mode' + d;
    if (l === 'm') return 'focusAudio';
    if (l === 'l') return 'lite';
    if (l === 'a') return 'panel:alerts';
    if (l === 'c') return 'panel:accounts';
    if (l === 'h') return 'panel:hunt';
    if (l === 'k') return 'panel:auction';
    return null;
  }
  if (l === 't') return 'new';
  if (l === 'g') return 'grid';
  if (l === 'p') return 'pip';
  if (l === 'r') return 'reload';
  if (l === 'm') return 'mute';
  if (l === 'b') return 'sidebar';
  if (k === '/' || k === ';') return 'help';
  if (k === '=' || k === '+') return 'zin';
  if (k === '-') return 'zout';
  if (k === '0') return 'z0';
  if (/^[1-9]$/.test(k)) return 'n' + k;
  return null;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#14161c',
    title: 'MultiHunt',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      backgroundThrottling: false // jogo idle precisa continuar rodando minimizado
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
}

// Endurece cada <webview> criado: sem Node, sem preload externo,
// e sem limitação de processamento em segundo plano.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (_ev, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.backgroundThrottling = false;
    if (!/^https?:|^about:blank/.test(params.src || '')) params.src = 'about:blank';
  });

  // Atalhos de teclado funcionam mesmo com o foco dentro do jogo.
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !win || win.isDestroyed()) return;
    const key = shortcutFor(input);
    if (!key) return;
    event.preventDefault();
    if (key === 'fullscreen') { win.setFullScreen(!win.isFullScreen()); return; }
    win.webContents.send('shortcut', key);
  });

  contents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || d.reason === 'killed') return;
    let host = null;
    try { host = new URL(contents.getURL()).host; } catch {}
    Errors.report(contents.getType() === 'webview' ? 'webview-crash' : 'renderer', `${contents.getType()} parou: ${d.reason}`, null, { exitCode: d.exitCode, host });
  });

  if (contents.getType() === 'webview') {
    contents.on('unresponsive', () => {
      let host = null;
      try { host = new URL(contents.getURL()).host; } catch {}
      Errors.report('webview-unresponsive', 'aba do jogo sem resposta', null, { host });
    });
    // Pop-ups (ex.: login com Google/Facebook) abrem numa janela que
    // herda a MESMA sessão da conta que abriu.
    contents.setWindowOpenHandler(({ url }) => {
      if (!/^https?:/.test(url)) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { width: 600, height: 750, autoHideMenuBar: true }
      };
    });
  }
});

// ------------------------------------------------------------------ dados do jogo (TibiaWiki)
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));
ipcMain.handle('data:get', () => ({ monsters: readJson('monsters.json'), spells: readJson('spells.json'), bridge: null }));

// ------------------------------------------------------------------ conta MultiHunt e licença
ipcMain.handle('lic:state', () => License.state());
ipcMain.handle('lic:start', () => License.start());
ipcMain.handle('lic:login', (_e, p) => License.login({ email: String(p?.email || '').trim(), password: String(p?.password || ''), takeover: !!p?.takeover }));
ipcMain.handle('lic:signup', (_e, p) => License.signup({ name: String(p?.name || '').slice(0, 60), email: String(p?.email || '').trim(), password: String(p?.password || ''), ref: String(p?.ref || '').trim().toUpperCase().slice(0, 12) }));
ipcMain.handle('lic:logout', () => License.logout());
ipcMain.handle('lic:premium', () => License.premium());
ipcMain.handle('lic:huntSamples', (_e, list) => License.huntSamples(list));
ipcMain.handle('lic:huntStats', () => License.huntStats());
ipcMain.handle('lic:backup', (_e, data) => License.backup(data));
ipcMain.handle('lic:restore', () => License.restore());
ipcMain.handle('lic:auction', (_e, action, extra) => License.auction(String(action || ''), extra && typeof extra === 'object' ? extra : {}));
ipcMain.handle('lic:drops', (_e, action, extra) => License.drops(String(action || ''), extra && typeof extra === 'object' ? extra : {}));
ipcMain.handle('lic:rareDrops', (_e, rows) => License.rareDrops(rows));
ipcMain.handle('lic:library', (_e, action, extra) => License.library(String(action || ''), extra && typeof extra === 'object' ? extra : {}));
ipcMain.handle('lic:syncStatus', (_e, chars) => License.syncStatus(chars));
ipcMain.handle('lic:syncCatalog', (_e, action, extra) => License.syncCatalog(String(action || ''), extra && typeof extra === 'object' ? extra : {}));
ipcMain.handle('lic:autoHuntLog', (_e, events) => License.autoHuntLog(events));
ipcMain.handle('lic:referrals', () => License.referrals());
ipcMain.handle('win:focus', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } return true; });
ipcMain.handle('clip:write', (_e, text) => { clipboard.writeText(String(text || '').slice(0, 5000)); return true; });
ipcMain.handle('lic:telegram', (_e, action, extra) => License.telegram(String(action || ''), extra && typeof extra === 'object' ? extra : {}));
ipcMain.on('err:report', (_e, r) => {
  if (!r || typeof r !== 'object') return;
  Errors.report(String(r.kind || 'renderer'), r.message, r.stack, r.context && typeof r.context === 'object' ? r.context : null);
});
ipcMain.on('err:enabled', (_e, v) => Errors.setEnabled(v));
ipcMain.handle('app:info', () => ({ version: (global.MULTIHUNT && global.MULTIHUNT.version) || app.getVersion(), shell: app.getVersion(), site: License.site }));
ipcMain.handle('remote:enable', (e, options) => {
  if (e.sender !== win?.webContents || License.state().status !== 'in') return false;
  remoteEnabled = !!options?.enabled;
  remoteControl = remoteEnabled && !!options?.control;
  if (!remoteEnabled) remoteSizes.clear();
  return true;
});
ipcMain.handle('remote:stored', e => e.sender === win?.webContents && License.state().status === 'in' ? remoteStored() : null);
ipcMain.handle('remote:save', (e, value) => e.sender === win?.webContents && saveRemoteStored(value));
ipcMain.handle('remote:frame', async (e, accountId, thumbnail = false) => {
  if (e.sender !== win?.webContents) return null;
  const wc = remoteGame(accountId);
  if (!wc) return null;
  try {
    const image = await wc.capturePage(undefined, { stayHidden: true });
    if (image.isEmpty()) return null;
    const size = image.getSize();
    if (size.width < 1 || size.height < 1) return null;
    remoteSizes.set(String(accountId), size);
    const width = Math.min(size.width, thumbnail ? 480 : String(accountId) === '__app__' ? 1400 : 800);
    const scaled = width === size.width ? image : image.resize({ width });
    return { data: scaled.toJPEG(thumbnail ? 42 : 58).toString('base64'), width: size.width, height: size.height };
  } catch { return null; }
});
ipcMain.handle('remote:input', async (e, accountId, input) => {
  if (e.sender !== win?.webContents || !remoteControl || !input || typeof input !== 'object') return false;
  const wc = remoteGame(accountId);
  const size = remoteSizes.get(String(accountId));
  if (!wc || !size) return false;
  const x = Number(input.x), y = Number(input.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return false;
  const point = { x: Math.min(size.width - 1, Math.round(x * size.width)), y: Math.min(size.height - 1, Math.round(y * size.height)) };
  if (!win.isVisible()) win.show();
  if (win.isMinimized()) win.restore();
  win.focus(); wc.focus();
  try {
    if (input.kind === 'down' || input.kind === 'up' || input.kind === 'move') {
      wc.sendInputEvent({ type: { down: 'mouseDown', up: 'mouseUp', move: 'mouseMove' }[input.kind], ...point,
        button: 'left', clickCount: 1 });
    } else if (input.kind === 'wheel') {
      const dy = Math.max(-300, Math.min(300, Number(input.dy) || 0));
      wc.sendInputEvent({ type: 'mouseWheel', ...point, deltaX: 0, deltaY: dy, canScroll: true });
    } else if (input.kind === 'text') {
      await wc.insertText(String(input.text || '').slice(0, 300));
    } else return false;
    return true;
  } catch { return false; }
});
ipcMain.handle('memory:stats', async () => {
  const metrics = app.getAppMetrics();
  const ramMb = Math.round(metrics.reduce((sum, row) => sum + (row.memory?.workingSetSize || 0), 0) / 1024);
  let cacheBytes = 0, openAccounts = 0;
  for (const account of loadConfig()?.accounts || []) {
    if (!/^[a-z0-9_-]{1,64}$/i.test(String(account.id || ''))) continue;
    const ses = session.fromPartition(`persist:acc-${account.id}`);
    if (!isSessionActive(ses)) continue;
    openAccounts++;
    try { cacheBytes += await ses.getCacheSize(); } catch {}
  }
  return { ramMb, cacheMb: Math.round(cacheBytes / (1024 * 1024)), openAccounts, processes: metrics.length };
});
License.onChange((st) => {
  if (st.status !== 'in') { remoteEnabled = false; remoteControl = false; remoteSizes.clear(); }
  if (win && !win.isDestroyed()) win.webContents.send('lic:changed', st);
});

// O app NÃO observa a rede das abas do jogo (sem depurador, sem captura de requisições):
// login, senha, cookies e tokens das contas ficam só dentro da sessão de cada aba.

ipcMain.handle('config:load', () => loadConfig());
ipcMain.handle('config:save', (_e, cfg) => { saveConfig(cfg); return true; });

ipcMain.handle('session:clear', async (_e, partition) => {
  if (typeof partition !== 'string' || !partition.startsWith('persist:acc-')) return false;
  const s = session.fromPartition(partition);
  await s.clearStorageData();
  await s.clearCache();
  return true;
});

ipcMain.handle('shell:openExternal', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

app.setAppUserModelId('br.multihunt.app'); // ícone e notificações corretos no Windows
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  createWindow();
  const cache = createCacheMaintenance({
    accounts: () => License.state().status === 'in' ? loadConfig()?.accounts : [],
    sessionFor: partition => session.fromPartition(partition),
    isActive: isSessionActive
  });
  setInterval(() => { void cache.tick().catch(() => {}); }, 60_000).unref?.();
});
// Ao fechar normalmente, avisa o servidor (assim o Telegram não manda "o MultiHunt ficou offline").
let byeSent = false;
app.on('before-quit', (e) => {
  Errors.flush();
  if (byeSent || License.state().status !== 'in') return;
  byeSent = true;
  e.preventDefault();
  Promise.race([License.telegram('bye').catch(() => {}), new Promise((r) => setTimeout(r, 2500))]).finally(() => app.quit());
});
app.on('window-all-closed', () => app.quit());
