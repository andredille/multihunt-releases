// Conta MultiHunt e licença (processo principal).
// - Login no servidor do MultiHunt; o refresh token usa o cofre do sistema (safeStorage).
// - A licença vem assinada (Ed25519) e é conferida aqui com a chave pública embutida.
// - Renova a cada 5 min; se a conta for aberta em outro aparelho, esta sessão é encerrada.
'use strict';
const { app, safeStorage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Em desenvolvimento (fora do .exe) dá para apontar para um servidor de teste.
const DEV = !app.isPackaged;
const API = (DEV && process.env.MULTIHUNT_API) || (global.MULTIHUNT && global.MULTIHUNT.api) || 'https://multihunt.lovable.app';
const PUBLIC_KEY_SPKI = (DEV && process.env.MULTIHUNT_TEST_PUBKEY) || 'MCowBQYDK2VwAyEAvpArWoyDAHZmSP2GPTmW7pXu0yeet4mBRuVOTyO3w10=';
const REFRESH_MS = 5 * 60 * 1000;
const FREE = { plan: 'free', planName: 'Gratuito', maxAccounts: 2, features: ['tabs'], until: null, trial: false };

const pubKey = crypto.createPublicKey({ key: Buffer.from(PUBLIC_KEY_SPKI, 'base64'), format: 'der', type: 'spki' });
const file = (n) => path.join(app.getPath('userData'), n);

let listeners = [];
let timer = null;
let premiumCache = null;
let state = { status: 'out', user: null, plan: { ...FREE }, message: null };
let auth = null; // { refreshToken, sessionId, license, email }
const secureStorage = () => safeStorage.isEncryptionAvailable() &&
  !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text');

// ------------------------------------------------------------------ armazenamento
function deviceId() {
  try {
    const d = JSON.parse(fs.readFileSync(file('device.json'), 'utf8'));
    if (d.id) return d.id;
  } catch {}
  const id = crypto.randomUUID();
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(file('device.json'), JSON.stringify({ id }));
  return id;
}

function device() {
  return {
    id: deviceId(),
    name: os.hostname().slice(0, 60),
    platform: process.platform === 'win32' ? 'windows' : process.platform,
    version: (global.MULTIHUNT && global.MULTIHUNT.version) || app.getVersion()
  };
}

function loadAuth() {
  try {
    const buf = fs.readFileSync(file('auth.dat'));
    const txt = secureStorage() ? safeStorage.decryptString(buf) : null;
    return txt ? JSON.parse(txt) : null;
  } catch { return null; }
}

function saveAuth(a) {
  auth = a;
  try {
    if (!a) { fs.rmSync(file('auth.dat'), { force: true }); return; }
    if (!secureStorage()) return; // sem cofre seguro: não grava token persistente
    fs.writeFileSync(file('auth.dat'), safeStorage.encryptString(JSON.stringify(a)));
  } catch (e) { console.error('auth', e); }
}

// ------------------------------------------------------------------ licença
function verify(license) {
  try {
    const [body, sig] = String(license || '').split('.');
    if (!body || !sig) return null;
    const ok = crypto.verify(null, Buffer.from(body), pubKey, Buffer.from(sig, 'base64url'));
    if (!ok) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p.did !== deviceId()) return null;
    return p;
  } catch { return null; }
}

function planFrom(p) {
  if (!p || p.exp < Date.now()) return { ...FREE };
  return {
    plan: p.plan, planName: p.planName, maxAccounts: p.maxAccounts || 2,
    features: Array.isArray(p.features) ? p.features : ['tabs'], until: p.until || null, trial: !!p.trial
  };
}

function setState(s) {
  const before = JSON.stringify([state.status, state.plan.plan, state.plan.features]);
  state = { ...state, ...s };
  if (JSON.stringify([state.status, state.plan.plan, state.plan.features]) !== before || s.message) {
    for (const fn of listeners) { try { fn(publicState()); } catch {} }
  }
}

function publicState() {
  return { status: state.status, user: state.user, plan: state.plan, message: state.message, site: API };
}

// ------------------------------------------------------------------ servidor
// Dois endereços do mesmo servidor: se um responder com redirecionamento (domínio principal
// trocado no Lovable) ou não responder, tenta o outro e passa a usar o que funcionou.
const APIS = [...new Set([API, ...(DEV && process.env.MULTIHUNT_API ? [] : ['https://multihunt.lovable.app', 'https://multihunt.crmdaqui.com.br'])])];
let apiIdx = 0;
async function call(pathname, body, timeoutMs = 15000) {
  let lastErr = null;
  for (let k = 0; k < APIS.length; k++) {
    const i = (apiIdx + k) % APIS.length;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(APIS[i] + pathname, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: ctrl.signal
      });
      if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) { lastErr = new Error('redirect ' + res.status); continue; }
      const data = await res.json().catch(() => ({}));
      apiIdx = i;
      return { status: res.status, data };
    } catch (e) { lastErr = e; } finally { clearTimeout(t); }
  }
  throw lastErr || new Error('sem conexão');
}

function accept(data) {
  const p = verify(data.license);
  if (!p) throw new Error('Licença inválida recebida do servidor.');
  saveAuth({ refreshToken: data.refreshToken, sessionId: data.sessionId, license: data.license, email: data.user?.email || p.email });
  premiumCache = premiumCache && p.plan !== 'free' ? premiumCache : null;
  setState({ status: 'in', user: { email: data.user?.email || p.email }, plan: planFrom(p), message: null });
  schedule();
  void global.MULTIHUNT?.checkTesterUpdate?.(data.license);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(refresh, REFRESH_MS);
}

async function refresh() {
  if (!auth) auth = loadAuth();
  if (!auth) { setState({ status: 'out' }); return publicState(); }
  try {
    const { status, data } = await call('/api/app/refresh', { refreshToken: auth.refreshToken, sessionId: auth.sessionId, device: device() });
    if (status === 200) { accept(data); return publicState(); }
    if (status === 409) {
      saveAuth(null); premiumCache = null; clearTimeout(timer);
      const o = data.other || {};
      setState({ status: 'superseded', message: `Sua conta foi aberta em outro aparelho${o.deviceName ? ` (${o.deviceName})` : ''}. Entre de novo para usar aqui.` });
      return publicState();
    }
    if (status === 401) {
      saveAuth(null); premiumCache = null; clearTimeout(timer);
      setState({ status: 'out', message: 'Sua sessão expirou. Entre novamente.' });
      return publicState();
    }
    throw new Error('HTTP ' + status);
  } catch {
    // sem conexão: segue com a última licença até ela vencer (2 h); depois, limites do plano gratuito
    const p = verify(auth.license);
    setState({ status: 'in', user: { email: auth.email }, plan: planFrom(p), message: null });
    clearTimeout(timer);
    timer = setTimeout(refresh, 60 * 1000);
    return publicState();
  }
}

// ------------------------------------------------------------------ ações
async function login({ email, password, takeover }) {
  try {
    const { status, data } = await call('/api/app/login', { email, password, takeover: !!takeover, device: device() });
    if (status === 200) { accept(data); return { ok: true, state: publicState() }; }
    if (status === 409) return { conflict: true, other: data.other || {}, message: data.message };
    return { error: data.message || 'Não foi possível entrar.' };
  } catch {
    return { error: 'Sem conexão com o servidor do MultiHunt. Verifique a internet.' };
  }
}

async function signup({ name, email, password, ref }) {
  try {
    const { status, data } = await call('/api/app/signup', { name, email, password, ref });
    if (status === 200) return { ok: true, needsConfirm: !!data.needsConfirm };
    return { error: data.message || 'Não foi possível criar a conta.' };
  } catch {
    return { error: 'Sem conexão com o servidor do MultiHunt. Verifique a internet.' };
  }
}

async function logout() {
  const a = auth || loadAuth();
  clearTimeout(timer);
  if (a) call('/api/app/logout', { license: a.license }, 5000).catch(() => {});
  saveAuth(null);
  premiumCache = null;
  setState({ status: 'out', user: null, plan: { ...FREE }, message: null });
  return publicState();
}

/** Código do módulo premium (só para plano pago com sessão atual). Fica só na memória. */
async function premium() {
  if (premiumCache) return premiumCache;
  if (!auth || state.plan.plan === 'free') return null;
  try {
    const { status, data } = await call('/api/app/premium', { license: auth.license });
    if (status === 200 && typeof data.code === 'string') { premiumCache = data.code; return premiumCache; }
    if (status === 409) await refresh();
  } catch {}
  return null;
}

/** Envia resultados de caçadas (estatísticas da comunidade). */
async function huntSamples(samples) {
  if (!auth || !Array.isArray(samples) || !samples.length) return { ok: false };
  try {
    const { status, data } = await call('/api/app/hunt-samples', { license: auth.license, samples: samples.slice(0, 50), version: device().version });
    return status === 200 ? { ok: true, saved: data.saved } : { ok: false, status };
  } catch { return { ok: false }; }
}

/** Médias da comunidade por caçada, tier e solo/party. */
async function huntStats() {
  if (!auth || state.plan.plan === 'free') return null;
  try {
    const { status, data } = await call('/api/app/hunt-stats', { license: auth.license });
    return status === 200 ? data : null;
  } catch { return null; }
}

/** Backup da organização do app na conta (plano pago). */
async function backup(data) {
  if (!auth) return { error: 'Entre na sua conta.' };
  try {
    const { status, data: r } = await call('/api/app/backup', { license: auth.license, data, device: device(), version: device().version }, 30000);
    return status === 200 ? { ok: true, at: r.at, size: r.size } : { error: r.message || 'Não foi possível salvar o backup.' };
  } catch { return { error: 'Sem conexão com o servidor.' }; }
}
async function restore() {
  if (!auth) return { error: 'Entre na sua conta.' };
  try {
    const { status, data: r } = await call('/api/app/restore', { license: auth.license }, 30000);
    return status === 200 ? { ok: true, data: r.data, at: r.updated_at, device: r.device_name } : { error: r.message || 'Não foi possível baixar o backup.' };
  } catch { return { error: 'Sem conexão com o servidor.' }; }
}

/** Relatórios de erro técnico (sem senhas nem dados do jogo), para corrigirmos falhas. */
async function errorReport(reports) {
  if (!Array.isArray(reports) || !reports.length) return false;
  try {
    const { status } = await call('/api/app/error-report', {
      license: (auth && auth.license) || null,
      reports: reports.slice(0, 10),
      version: device().version,
      shell: app.getVersion(),
      os: `${process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux'} ${os.release()} ${os.arch()}`.slice(0, 60)
    }, 10000);
    return status === 200;
  } catch { return false; }
}

/** Avisos pelo Telegram (ligar, preferências, enviar alertas). */
async function telegram(action, extra) {
  if (!auth) return { error: 'Entre na sua conta.' };
  try {
    const { status, data } = await call('/api/app/telegram', { license: auth.license, action, ...(extra || {}) }, action === 'bye' ? 2500 : 15000);
    if (status === 200) return data;
    return { error: data.message || data.error || 'Falha (' + status + ')', status };
  } catch { return { error: 'Sem conexão com o servidor.' }; }
}

/** Convite: link do usuário, mensagem pronta para o WhatsApp e os amigos indicados. */
async function referrals() {
  if (!auth) return { error: 'Entre na sua conta.' };
  try {
    const { status, data } = await call('/api/app/referrals', { license: auth.license });
    return status === 200 ? data : { error: data.message || data.error || 'Falha (' + status + ')', status };
  } catch { return { error: 'Sem conexão com o servidor.' }; }
}

/** Histórico do leilão compartilhado (envia preços vistos e busca 24 h / 7 / 30 dias). */
async function auction(action, extra) {
  if (!auth) return { error: 'sem conta' };
  try {
    const { status, data } = await call('/api/app/auction', { license: auth.license, action, ...(extra || {}) }, 20000);
    return status === 200 ? data : { error: data.error || 'falha', status };
  } catch { return { error: 'sem conexão' }; }
}

/** Drops da comunidade: envia o que caiu (em lotes) e busca as médias de todos. */
async function drops(action, extra) {
  if (!auth) return { error: 'sem conta' };
  try {
    const { status, data } = await call('/api/app/drops', { license: auth.license, action, ...(extra || {}) }, 20000);
    return status === 200 ? data : { error: data.error || 'falha', status };
  } catch { return { error: 'sem conexão' }; }
}

async function rareDrops(rows) {
  if (state.status !== 'in' || !auth?.license) return { status: 401, data: {} };
  try {
    return await call('/api/app/rare-drops', { license: auth.license,
      drops: Array.isArray(rows) ? rows.slice(0, 20) : [] }, 15000);
  } catch { return { status: 0, data: {} }; }
}

/** Consultas de leitura à biblioteca de itens, leilão e caçadas do site. */
async function library(action, extra) {
  if (!auth) return { error: 'sem conta', status: 401 };
  if (!['hunts', 'hunt', 'search', 'item'].includes(action)) return { error: 'ação inválida', status: 400 };
  try {
    const { status, data } = await call('/api/app/library', { license: auth.license, action, ...(extra || {}) }, 20000);
    return status === 200 ? data : { error: data.error || 'falha', status };
  } catch { return { error: 'sem conexão' }; }
}

// Leituras do jogo para o painel do site. A licença permanece no processo principal.
async function syncStatus(chars) {
  if (state.status !== 'in' || !auth?.license) return { status: 401, data: {} };
  const d = device();
  try {
    return await call('/api/app/status', { license: auth.license, full: true,
      device: { name: d.name, platform: d.platform === 'darwin' ? 'mac' : d.platform, version: d.version },
      chars: Array.isArray(chars) ? chars.slice(0, 30) : [] }, 20000);
  } catch { return { status: 0, data: {} }; }
}

async function syncCatalog(action, extra) {
  if (state.status !== 'in' || !auth?.license) return { status: 401, data: {} };
  if (!['need', 'items', 'monsters'].includes(action)) return { status: 400, data: {} };
  try {
    return await call('/api/app/catalog', { license: auth.license, action, ...(extra || {}) }, 30000);
  } catch { return { status: 0, data: {} }; }
}

async function autoHuntLog(events) {
  if (state.status !== 'in' || !auth?.license) return { status: 401, data: {} };
  const d = device();
  try {
    return await call('/api/app/autohunt-log', { license: auth.license,
      deviceId: d.id, platform: d.platform === 'darwin' ? 'mac' : d.platform,
      version: d.version, events: Array.isArray(events) ? events.slice(0, 10) : [] }, 15000);
  } catch { return { status: 0, data: {} }; }
}

async function start() {
  // a janela pode recarregar (ex.: mudança de plano): reaproveita a sessão já aberta
  if (state.status === 'in' && auth) return publicState();
  auth = auth || loadAuth();
  if (!auth) { setState({ status: 'out' }); return publicState(); }
  return refresh();
}

module.exports = {
  start, login, signup, logout, premium, refresh, huntSamples, huntStats, backup, restore, errorReport, telegram, auction, drops, rareDrops, library, referrals, syncStatus, syncCatalog, autoHuntLog,
  state: publicState,
  onChange: (fn) => { listeners.push(fn); },
  site: API
};
