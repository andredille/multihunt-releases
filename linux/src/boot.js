// Inicialização do MultiHunt: procura atualização ANTES de abrir o app (com ou sem login).
// - Atualização pequena (.bundle.json): baixa, confere o SHA-256 e carrega a versão nova na hora.
// - Programa completo (.exe): troca automática apenas na versão portátil Windows.
// Este arquivo faz parte do programa base; o resto do app pode ser atualizado pelo pacote.
'use strict';
const { app, BrowserWindow } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const API = (!app.isPackaged && process.env.MULTIHUNT_API) || 'https://multihunt.lovable.app';
const SHELL_VERSION = app.getVersion();
const BUILTIN_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8')).version;
const CHECK_TIMEOUT_MS = 6000;
const PROD_RELEASES = 'https://api.github.com/repos/andredille/multihunt-releases/releases?per_page=100';
const UPDATE_PLATFORM = !app.isPackaged && process.env.MULTIHUNT_TEST_PLATFORM === 'linux' ? 'linux' : process.platform;

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// a tela de progresso fecha antes da janela principal abrir: não encerrar o app nesse intervalo
app.on('window-all-closed', () => {});

const cmp = (a, b) => {
  const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 4; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; }
  return 0;
};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const bundlesDir = () => path.join(app.getPath('userData'), 'bundles');

// ------------------------------------------------------------------ pacote instalado
function readCurrent() {
  try { return JSON.parse(fs.readFileSync(path.join(bundlesDir(), 'current.json'), 'utf8')); } catch { return null; }
}

/** Extrai e confere o pacote salvo. Devolve a pasta pronta para carregar, ou null. */
function prepareBundle(cur) {
  try {
    if (!cur || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(cur.version || '') || cmp(cur.version, BUILTIN_VERSION) <= 0 || cmp(cur.minShell, SHELL_VERSION) > 0) return null;
    const file = path.join(bundlesDir(), `${cur.version}.bundle.json`);
    const buf = fs.readFileSync(file);
    if (sha256(buf) !== cur.sha256) return null; // arquivo alterado ou corrompido
    const b = JSON.parse(buf.toString('utf8'));
    const dir = path.join(bundlesDir(), cur.version);
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [rel, b64] of Object.entries(b.files || {})) {
      const target = path.join(dir, rel);
      if (!target.startsWith(dir + path.sep)) return null; // caminho suspeito
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(b64, 'base64'));
    }
    return fs.existsSync(path.join(dir, 'main.js')) ? dir : null;
  } catch (e) {
    console.error('pacote inválido', e);
    return null;
  }
}

// ------------------------------------------------------------------ rede
async function fetchBuf(url, onProgress, timeoutMs = 120000) {
  if (!/^https:\/\//.test(url) && app.isPackaged) throw new Error('endereço inseguro');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || 0;
    const chunks = [];
    let got = 0;
    for await (const c of res.body) {
      chunks.push(Buffer.from(c));
      got += c.length;
      if (onProgress && total) onProgress(got / total);
    }
    return Buffer.concat(chunks);
  } finally { clearTimeout(t); }
}

async function fetchManifest() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), CHECK_TIMEOUT_MS);
  try {
    if (UPDATE_PLATFORM === 'win32') {
      const res = await fetch(`${API}/api/app/version?platform=windows`, { signal: ctrl.signal });
      return res.ok ? await res.json() : null;
    }
    const res = await fetch(PROD_RELEASES, { signal: ctrl.signal, headers: { accept: 'application/vnd.github+json' } });
    if (!res.ok) return null;
    const releases = await res.json();
    if (!Array.isArray(releases)) return null;
    const prefix = UPDATE_PLATFORM === 'linux' ? 'linux-v' : UPDATE_PLATFORM === 'darwin' ? 'mac-v' : 'windows-v';
    const release = releases
      .filter(r => !r.draft && !r.prerelease && r.tag_name?.startsWith(prefix) && /^\d+\.\d+\.\d+$/.test(r.tag_name.slice(prefix.length)))
      .sort((a, b) => cmp(b.tag_name.slice(prefix.length), a.tag_name.slice(prefix.length)))[0];
    const asset = release?.assets?.find(a => a.name === 'manifest.json');
    if (!asset || !asset.browser_download_url?.startsWith('https://github.com/andredille/multihunt-releases/releases/download/')) return null;
    const manifest = JSON.parse((await fetchBuf(asset.browser_download_url, null, CHECK_TIMEOUT_MS)).toString('utf8'));
    if (manifest.channel !== 'production' || manifest.version !== release.tag_name.slice(prefix.length)) return null;
    for (const key of ['bundleUrl', 'exeUrl']) {
      if (manifest[key] && !manifest[key].startsWith(`https://github.com/andredille/multihunt-releases/releases/download/${release.tag_name}/`)) return null;
    }
    return manifest;
  } catch { return null; } finally { clearTimeout(t); }
}

// O canal tester só é consultado após o login, usando a licença da conta.
// A consulta pública acima continua apontando exclusivamente para produção.
async function fetchTesterManifest(license) {
  if (!license) return null;
  const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  for (const site of [...new Set([API, 'https://multihunt.crmdaqui.com.br'])]) {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), CHECK_TIMEOUT_MS);
    try {
      const res = await fetch(`${site}/api/app/version?platform=${platform}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ license }), redirect: 'manual', signal: ctrl.signal
      });
      if (!res.ok) continue;
      const manifest = await res.json();
      return manifest?.channel === 'tester' ? manifest : null;
    } catch {} finally { clearTimeout(timeout); }
  }
  return null;
}

// ------------------------------------------------------------------ tela de progresso
let splash = null;
function showSplash(text) {
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#1c1f27;color:#e6e8ee;font:14px Segoe UI,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:12px">
    <b style="color:#f0a63a;font-size:18px">MultiHunt</b><div id="t">${text}</div>
    <div style="width:220px;height:6px;background:#2f3442;border-radius:3px"><div id="p" style="height:6px;width:0;background:#f0a63a;border-radius:3px"></div></div></body>`;
  splash = new BrowserWindow({ width: 340, height: 150, frame: false, resizable: false, backgroundColor: '#1c1f27', show: true, icon: path.join(__dirname, 'icon.png') });
  splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}
function splashProgress(p, text) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents.executeJavaScript(`document.getElementById('p').style.width='${Math.round(p * 100)}%';${text ? `document.getElementById('t').textContent=${JSON.stringify(text)};` : ''}`).catch(() => {});
}
function closeSplash() { if (splash && !splash.isDestroyed()) splash.destroy(); splash = null; }

// ------------------------------------------------------------------ troca do .exe portátil
async function updateExe(m) {
  if (process.platform !== 'win32') return false;
  const target = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!target || !m.exeUrl || !/^[a-f0-9]{64}$/.test(m.exeSha256 || '')) return false;
  showSplash(`Baixando MultiHunt ${m.shellVersion}…`);
  const buf = await fetchBuf(m.exeUrl, (p) => splashProgress(p), 15 * 60 * 1000);
  if (sha256(buf) !== m.exeSha256) throw new Error('arquivo baixado não confere');
  const tmpExe = path.join(os.tmpdir(), `MultiHunt-${m.shellVersion}-${Date.now()}.exe`);
  fs.writeFileSync(tmpExe, buf);
  const bat = path.join(os.tmpdir(), `multihunt-update-${Date.now()}.cmd`);
  fs.writeFileSync(bat, [
    '@echo off',
    ':wait',
    `tasklist /FI "PID eq ${process.pid}" 2>nul | find "${process.pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)`,
    `move /Y "${tmpExe}" "${target}" >nul || copy /Y "${tmpExe}" "${target}" >nul`,
    `start "" "${target}"`,
    'del "%~f0"'
  ].join('\r\n'));
  spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  app.exit(0);
  return true;
}

// ------------------------------------------------------------------ pacote novo
async function updateBundle(m) {
  if (!m.bundleUrl || !/^[a-f0-9]{64}$/.test(m.bundleSha256 || '')) return;
  showSplash(`Atualizando para ${m.version}…`);
  const buf = await fetchBuf(m.bundleUrl, (p) => splashProgress(p));
  if (sha256(buf) !== m.bundleSha256) throw new Error('pacote baixado não confere');
  const b = JSON.parse(buf.toString('utf8'));
  if (b.version !== m.version) throw new Error('versão do pacote não confere');
  fs.mkdirSync(bundlesDir(), { recursive: true });
  fs.writeFileSync(path.join(bundlesDir(), `${m.version}.bundle.json`), buf);
  fs.writeFileSync(path.join(bundlesDir(), 'current.json'), JSON.stringify({ version: m.version, sha256: m.bundleSha256, minShell: b.minShell || '1.0.0', channel: m.channel || 'production' }));
  // apaga pacotes antigos
  for (const f of fs.readdirSync(bundlesDir())) {
    if (f === 'current.json' || f.startsWith(m.version) || m.channel === 'tester') continue;
    fs.rmSync(path.join(bundlesDir(), f), { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ início
app.whenReady().then(async () => {
  let dir = __dirname;
  let version = BUILTIN_VERSION;
  let channel = 'production';
  const installed = readCurrent();
  const installedDir = prepareBundle(installed);
  if (installedDir) { dir = installedDir; version = installed.version; channel = installed.channel || 'production'; }
  try {
    const manifest = await fetchManifest();
    if (manifest && cmp(manifest.version, version) > 0) {
      if (cmp(manifest.shellVersion, SHELL_VERSION) > 0 && await updateExe(manifest)) return;
      if (cmp(manifest.minShell, SHELL_VERSION) <= 0) {
        await updateBundle(manifest);
        const next = readCurrent();
        const nextDir = prepareBundle(next);
        if (nextDir) { dir = nextDir; version = next.version; channel = next.channel || 'production'; }
      }
    }
  } catch (e) { console.error('atualização falhou', e); }
  closeSplash();
  let testerCheckRunning = false;
  global.MULTIHUNT = { api: API, version, shellVersion: SHELL_VERSION, updatedFrom: dir === __dirname ? null : 'bundle', channel,
    async checkTesterUpdate(license) {
      if (testerCheckRunning) return;
      testerCheckRunning = true;
      try {
        const manifest = await fetchTesterManifest(license);
        if (!manifest || !/^\d+\.\d+\.\d+\.\d+$/.test(manifest.version || '') ||
            cmp(manifest.version, version) <= 0 || cmp(manifest.minShell, SHELL_VERSION) > 0) return;
        await updateBundle(manifest);
        global.MULTIHUNT.updateReadyVersion = manifest.version;
      } catch (e) { console.error('atualização tester falhou', e); }
      finally { closeSplash(); testerCheckRunning = false; }
    }
  };
  try {
    require(path.join(dir, 'main.js'));
  } catch (e) {
    if (dir === __dirname) throw e;
    console.error('pacote não iniciou; voltando ao programa base', e);
    fs.rmSync(path.join(bundlesDir(), 'current.json'), { force: true });
    global.MULTIHUNT.version = BUILTIN_VERSION;
    global.MULTIHUNT.updatedFrom = null;
    require(path.join(__dirname, 'main.js'));
  }
});
