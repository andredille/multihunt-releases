'use strict';
// Sessão remota voluntária: transmite somente a aba do Huntera escolhida.
// O código de acesso existe apenas em memória e muda a cada ativação.
(() => {
  const $r = id => document.getElementById(id);
  const bytes = n => crypto.getRandomValues(new Uint8Array(n));
  const hex = data => [...data].map(b => b.toString(16).padStart(2, '0')).join('');
  const fp = sdp => /a=fingerprint:sha-256 ([0-9A-F:]+)/i.exec(sdp || '')?.[1]?.toUpperCase() || '';
  const equal = (a, b) => {
    if (typeof a !== 'string' || a.length !== b.length) return false;
    let mismatch = 0;
    for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return mismatch === 0;
  };
  async function proof(secret, message) {
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))));
  }

  let peer = null, secret = null, peerId = '', connection = null, selected = '', enabled = false;
  let control = false, busy = false, frameId = 0, lastSeen = 0, failures = [], lockedUntil = 0;
  let authenticated = false, view = 'screen', galleryIndex = 0;
  const status = text => {
    $r('remoteStatus').textContent = text;
    $r('remoteButton').textContent = enabled ? (control ? '🔴 Remoto' : '🟢 Remoto') : '🖥 Remoto';
  };
  const getAccounts = () => (typeof cfg !== 'undefined' && cfg?.accounts || [])
    .filter(a => !a.suspended && panes.get(a.id)?.wv?.getWebContentsId)
    .map(a => ({ id: a.id, name: String(a.name || 'Conta').slice(0, 60) }))
    .concat([{ id: '__app__', name: 'MultiHunt — Auto Hunt' }]);
  const send = value => { if (connection?.open) try { connection.send(value); } catch {} };
  function sendSummary() {
    if (!authenticated || typeof cfg === 'undefined') return;
    const now = Date.now();
    const num = value => value != null && Number.isFinite(Number(value)) ? Number(value) : null;
    const rows = (cfg.accounts || []).filter(a => !a.suspended).slice(0, 30).map(a => {
      let c = null;
      try { if (typeof Chars !== 'undefined') c = Chars.record(a.id); } catch {}
      const online = !!(c?.updated && now - c.updated < 120000 && panes.get(a.id)?.wv);
      const hunting = online && !!c.huntName;
      const an = hunting && c.an && now - c.an.at < 120000 && num(c.an.durationMs) >= 60000 ? c.an : null;
      const hours = an ? Number(an.durationMs) / 3600000 : null;
      const xpH = hours && num(an.experience) != null ? Math.round(Number(an.experience) / hours) : null;
      const profitH = hours && num(an.lootValue) != null && num(an.waste) != null
        ? Math.round((Number(an.lootValue) - Number(an.waste)) / hours) : null;
      return { accountId: a.id, accountName: String(a.name || 'Conta').slice(0, 60),
        name: c?.name ? String(c.name).slice(0, 80) : null,
        vocation: c?.voc ? String(c.voc).slice(0, 60) : null, level: num(c?.level),
        health: online ? num(c.hp) : null, maxHealth: online ? num(c.hpMax) : null,
        mana: online ? num(c.mp) : null, maxMana: online ? num(c.mpMax) : null,
        xpPercent: online ? num(c.xpPct) : null, online, hunting,
        huntName: hunting ? String(c.huntName).slice(0, 100) : null,
        xpH, profitH, estimated: !!an?.estimated, updatedAt: num(c?.updated) };
    });
    send({ t: 'summary', at: now, rows });
    send({ t: 'gallery-accounts', accounts: getAccounts().filter(a => a.id !== '__app__') });
  }
  function renderQr(code) {
    const canvas = $r('remoteQr');
    canvas.hidden = true;
    if (!code || typeof qrcode !== 'function') return;
    try {
      const qr = qrcode(0, 'M');
      qr.addData(code);
      qr.make();
      const modules = qr.getModuleCount(), margin = 4;
      const cell = Math.max(1, Math.floor(264 / (modules + 2 * margin)));
      canvas.width = canvas.height = (modules + 2 * margin) * cell;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111';
      for (let row = 0; row < modules; row++) for (let col = 0; col < modules; col++) {
        if (qr.isDark(row, col)) ctx.fillRect((col + margin) * cell, (row + margin) * cell, cell, cell);
      }
      canvas.hidden = false;
    } catch { canvas.hidden = true; }
  }

  function drop() {
    const old = connection;
    connection = null; selected = ''; busy = false; authenticated = false; view = 'screen'; galleryIndex = 0;
    if (old) try { old.close(); } catch {}
    if (enabled) status('Pronto — aguardando o celular');
  }
  async function stop() {
    enabled = false; control = false; drop();
    if (peer) { try { peer.destroy(); } catch {} peer = null; }
    secret = null; peerId = ''; $r('remoteCode').textContent = '—';
    renderQr('');
    $r('remoteEnable').checked = false; $r('remoteControl').checked = false;
    $r('remoteControl').disabled = true; $r('remoteCopy').disabled = true;
    await window.api.remote.enable({ enabled: false, control: false }).catch(() => {});
    status('Desligado');
  }
  async function start() {
    const lic = await window.api.lic.state();
    if (lic?.status !== 'in') { status('Entre na sua conta MultiHunt primeiro.'); $r('remoteEnable').checked = false; return; }
    if (typeof Peer !== 'function' || !crypto.subtle) { status('Controle remoto indisponível neste sistema.'); $r('remoteEnable').checked = false; return; }
    await stop();
    secret = bytes(24); peerId = 'multihunt-' + hex(bytes(16));
    enabled = true; control = false;
    $r('remoteEnable').checked = true; $r('remoteControl').disabled = false; $r('remoteCopy').disabled = false;
    $r('remoteCode').textContent = peerId + ':' + hex(secret);
    await window.api.remote.enable({ enabled: true, control: false });
    renderQr($r('remoteCode').textContent);
    status('Conectando ao serviço de encontro…');
    const p = peer = new Peer(peerId);
    p.on('open', () => { if (peer === p) status('Pronto — aguardando o celular'); });
    p.on('connection', c => { if (peer === p) accept(c); else c.close(); });
    p.on('error', err => { if (peer === p) status('Conexão indisponível: ' + String(err?.type || 'rede')); });
    p.on('disconnected', () => { if (peer === p) status('Reconectando ao serviço de encontro…'); });
  }
  function accept(c) {
    if (!enabled || connection || Date.now() < lockedUntil) { c.close(); return; }
    connection = c; let authed = false;
    const nonce = hex(bytes(24));
    const timeout = setTimeout(() => { if (!authed) drop(); }, 12000);
    c.on('open', () => { if (connection === c) send({ t: 'challenge', nonce }); });
    c.on('data', async msg => {
      if (connection !== c || !msg || typeof msg !== 'object') return;
      if (!authed) {
        if (msg.t !== 'auth' || typeof msg.mac !== 'string') { drop(); return; }
        const pc = c.peerConnection;
        const hostFp = fp(pc?.localDescription?.sdp), clientFp = fp(pc?.remoteDescription?.sdp);
        if (!hostFp || !clientFp) { drop(); return; }
        let expected;
        try { expected = await proof(secret, nonce + '|' + hostFp + '|' + clientFp); }
        catch { drop(); return; }
        if (connection !== c) return;
        if (!equal(expected, msg.mac.toLowerCase())) {
          failures = failures.filter(t => t > Date.now() - 15 * 60 * 1000);
          failures.push(Date.now()); if (failures.length >= 5) lockedUntil = Date.now() + 15 * 60 * 1000;
          send({ t: 'error', message: 'Código incorreto' }); drop(); return;
        }
        authed = true; authenticated = true; clearTimeout(timeout); failures = []; lastSeen = Date.now();
        selected = getAccounts()[0]?.id || '';
        send({ t: 'ready', accounts: getAccounts(), selected, control, view, gallery: true });
        sendSummary();
        status('Celular conectado' + (control ? ' — controle permitido' : ' — só visualização'));
        return;
      }
      lastSeen = Date.now();
      if (msg.t === 'ping') { send({ t: 'pong' }); return; }
      if (msg.t === 'view' && (msg.view === 'summary' || msg.view === 'screen' || msg.view === 'gallery')) {
        view = msg.view; if (view === 'summary') sendSummary(); return;
      }
      if (msg.t === 'open-autohunt' && control) {
        selected = '__app__'; view = 'screen';
        $r('remotePanel').hidden = true;
        $r('autoHuntToggle')?.click();
        send({ t: 'ready', accounts: getAccounts(), selected, control, view, gallery: true }); return;
      }
      if (msg.t === 'select' && getAccounts().some(a => a.id === msg.id)) {
        selected = msg.id;
        if (selected === '__app__') $r('remotePanel').hidden = true;
        send({ t: 'ready', accounts: getAccounts(), selected, control, view, gallery: true }); return;
      }
      if (msg.t === 'input' && control && view === 'screen' && msg.accountId === selected && msg.input && typeof msg.input === 'object') {
        window.api.remote.input(selected, msg.input).catch(() => {});
      }
    });
    c.on('close', () => { clearTimeout(timeout); if (connection === c) drop(); });
    c.on('error', () => { clearTimeout(timeout); if (connection === c) drop(); });
  }
  async function frame() {
    if (!enabled || !authenticated || (view !== 'screen' && view !== 'gallery') || !connection?.open || busy || Date.now() - lastSeen > 20000) {
      if (connection && Date.now() - lastSeen > 20000 && lastSeen) drop();
      return;
    }
    if (connection.dataChannel?.bufferedAmount > 250000) return;
    busy = true;
    try {
      const gallery = view === 'gallery';
      const accounts = gallery ? getAccounts().filter(a => a.id !== '__app__') : [];
      if (gallery && !accounts.length) return;
      const accountId = gallery ? accounts[galleryIndex++ % accounts.length]?.id : selected;
      if (!accountId) return;
      const image = await window.api.remote.frame(accountId, gallery);
      if (!image?.data || !connection?.open || view !== (gallery ? 'gallery' : 'screen')) return;
      const id = ++frameId, chunk = 12000, count = Math.ceil(image.data.length / chunk);
      send({ t: 'frame', id, count, width: image.width, height: image.height, accountId });
      for (let i = 0; i < count; i++) send({ t: 'chunk', id, i, data: image.data.slice(i * chunk, (i + 1) * chunk) });
    } catch {} finally { busy = false; }
  }

  function setup() {
    $r('remoteButton').onclick = () => { $r('remotePanel').hidden = false; };
    $r('remoteClose').onclick = () => { $r('remotePanel').hidden = true; };
    $r('remoteEnable').onchange = e => { if (e.target.checked) start().catch(() => { status('Falha ao iniciar.'); stop(); }); else stop(); };
    $r('remoteControl').onchange = async e => {
      control = enabled && e.target.checked;
      await window.api.remote.enable({ enabled, control });
      if (connection?.open) send({ t: 'ready', accounts: getAccounts(), selected, control, view, gallery: true });
      status(connection?.open ? 'Celular conectado' : 'Pronto — aguardando o celular');
    };
    $r('remoteCopy').onclick = () => window.api.copyText($r('remoteCode').textContent);
    window.api.lic.onChange(st => { if (st.status !== 'in') stop(); });
    setInterval(frame, 900);
    setInterval(sendSummary, 5000);
    setInterval(() => { if (peer?.disconnected) try { peer.reconnect(); } catch {} }, 5000);
  }
  if (window.appReady) setup(); else window.addEventListener('app-ready', setup, { once: true });
  window.addEventListener('beforeunload', () => { if (peer) peer.destroy(); window.api.remote.enable({ enabled: false, control: false }); });
})();
