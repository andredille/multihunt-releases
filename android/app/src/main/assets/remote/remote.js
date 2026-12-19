'use strict';
(() => {
  const el = id => document.getElementById(id);
  const status = message => { el('status').textContent = message; };
  const fp = sdp => /a=fingerprint:sha-256 ([0-9A-F:]+)/i.exec(sdp || '')?.[1]?.toUpperCase() || '';
  const hex = data => [...data].map(b => b.toString(16).padStart(2, '0')).join('');
  const unhex = value => new Uint8Array(value.match(/../g).map(v => parseInt(v, 16)));
  let peer = null, conn = null, selected = '', control = false, frame = null, lastMove = 0, down = false;
  let view = 'summary', zoom = 1, navigate = true, firstReady = true;
  let galleryAvailable = false, galleryAccounts = [];
  const galleryImages = new Map(), galleryNodes = new Map(), expandedCards = new Set();
  let target = null, retryTimer = null, retryDelay = 2000, manualClose = false;
  const pairStore = window.MultiHuntRemoteStore;
  function savedPairs() {
    try { return JSON.parse(pairStore?.list() || '[]').filter(p =>
      /^[a-f0-9]{32}$/.test(p.id) && /^multihunt-[a-f0-9]{32}$/.test(p.peerId) &&
      /^[a-f0-9]{48}$/.test(p.secret)); } catch { return []; }
  }
  function renderSaved() {
    const list = el('savedComputers'); list.replaceChildren();
    const pairs = savedPairs().sort((a, b) => (b.lastConnected || 0) - (a.lastConnected || 0));
    if (!pairs.length) { list.textContent = 'Nenhum computador salvo.'; return; }
    for (const pair of pairs) {
      const row = document.createElement('div'); row.className = 'savedComputer';
      const name = document.createElement('strong'); name.textContent = pair.name || 'MultiHunt';
      const connectButton = document.createElement('button'); connectButton.textContent = 'Conectar';
      connectButton.onclick = () => connectTarget({ ...pair, kind: 'saved' });
      const forget = document.createElement('button'); forget.textContent = 'Esquecer aqui';
      forget.onclick = () => {
        if (target?.id === pair.id) close(true);
        pairStore?.remove(pair.id); renderSaved();
      };
      row.append(name, connectButton, forget); list.append(row);
    }
  }
  function scheduleRetry(message) {
    if (manualClose || !target) return;
    status(message + ' Reconectando…');
    clearTimeout(retryTimer);
    const delay = retryDelay;
    retryDelay = Math.min(30000, Math.round(retryDelay * 1.7));
    retryTimer = setTimeout(() => { if (target) connectTarget(target, true); }, delay);
  }

  async function proof(secret, text) {
    const key = await crypto.subtle.importKey('raw', unhex(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
  }
  function close(manual = false) {
    if (manual) { manualClose = true; target = null; clearTimeout(retryTimer); retryTimer = null; }
    down = false; frame = null; selected = ''; control = false; view = 'summary'; zoom = 1; navigate = true; firstReady = true;
    galleryAvailable = false; galleryAccounts = []; galleryImages.clear(); galleryNodes.clear(); expandedCards.clear();
    if (conn) { try { conn.close(); } catch {} conn = null; }
    if (peer) { try { peer.destroy(); } catch {} peer = null; }
    el('viewer').hidden = true; el('summary').hidden = true; el('gallery').hidden = true;
    el('remoteTabs').hidden = true; el('connect').hidden = false; el('screen').removeAttribute('src');
    status('Desconectado');
  }
  function send(value) { if (conn?.open) try { conn.send(value); } catch {} }
  function showView(next) {
    view = next === 'screen' ? 'screen' : next === 'gallery' && galleryAvailable ? 'gallery' : 'summary';
    el('summary').hidden = view !== 'summary';
    el('viewer').hidden = view !== 'screen';
    el('gallery').hidden = view !== 'gallery';
    el('summaryTab').className = view === 'summary' ? 'active' : '';
    el('screenTab').className = view !== 'summary' ? 'active' : '';
    send({ t: 'view', view });
  }
  function setZoom(next) {
    zoom = Math.max(1, Math.min(4, next));
    el('screen').style.width = Math.round(zoom * 100) + '%';
  }
  function setNavigate(next) {
    navigate = !!next;
    el('screen').style.touchAction = navigate ? 'pan-x pan-y' : 'none';
    el('navigate').textContent = navigate ? 'Modo: mover tela' : 'Modo: interagir';
  }
  function renderSummary(msg) {
    const list = el('summaryRows'); list.replaceChildren();
    const rows = Array.isArray(msg.rows) ? msg.rows.slice(0, 30) : [];
    el('summaryTime').textContent = Number.isFinite(msg.at) ? new Date(msg.at).toLocaleTimeString('pt-BR') : '';
    if (!rows.length) { list.textContent = 'Nenhuma conta aberta no computador.'; return; }
    const val = v => v == null || v === '' ? '—' : String(v);
    const metric = v => v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('pt-BR');
    const fraction = (a, b) => a == null || b == null ? '—' : `${metric(a)} / ${metric(b)}`;
    const rate = v => {
      if (v == null || !Number.isFinite(Number(v))) return '—';
      const n = Number(v), size = Math.abs(n);
      if (size < 1000) return metric(n);
      const divisor = size >= 1000000 ? 1000000 : 1000;
      const short = n / divisor;
      return short.toLocaleString('pt-BR', { maximumFractionDigits: Math.abs(short) < 10 ? 1 : 0 }) + (divisor === 1000000 ? ' KK' : ' K');
    };
    const pct = (current, total) => current != null && total > 0 ? Math.max(0, Math.min(100, Number(current) / Number(total) * 100)) : 0;
    const xpPct = value => value == null || !Number.isFinite(Number(value)) ? 0 : Math.max(0, Math.min(100, Number(value)));
    const track = (kind, value, mini = false) => {
      const outer = document.createElement('span'); outer.className = mini ? kind : 'metricTrack ' + kind;
      const fill = document.createElement('i'); fill.style.width = value + '%'; outer.appendChild(fill);
      return outer;
    };
    const addMetric = (parent, label, value, kind, percent, note = '') => {
      const box = document.createElement('div'); box.className = 'summaryMetric' + (kind ? ' ' + kind : '');
      const line = document.createElement('div'); line.className = 'metricText';
      const name = document.createElement('span'); name.textContent = label;
      const number = document.createElement('b'); number.textContent = value;
      line.append(name, number); box.appendChild(line);
      if (kind) box.appendChild(track(kind, percent));
      if (note) { const extra = document.createElement('div'); extra.className = 'note'; extra.textContent = note; box.appendChild(extra); }
      parent.appendChild(box);
    };
    for (const row of rows) {
      const id = String(row.accountId || row.accountName || row.name || '');
      const expanded = expandedCards.has(id);
      const card = document.createElement('article'); card.className = 'summaryCard';
      const toggle = document.createElement('button'); toggle.className = 'summaryToggle'; toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(expanded));
      const heading = document.createElement('div'); heading.className = 'summaryTitle';
      const title = document.createElement('strong'); title.textContent = val(row.name || row.accountName);
      const chevron = document.createElement('span'); chevron.className = 'chevron'; chevron.textContent = expanded ? '⌃' : '⌄';
      heading.append(title, chevron); toggle.appendChild(heading);
      const sub = document.createElement('span'); sub.className = 'sub';
      sub.textContent = `${val(row.accountName)} · Lv ${val(row.level)} · ${val(row.vocation)}`; toggle.appendChild(sub);
      const state = document.createElement('span'); state.className = 'state' + (row.hunting ? ' hunting' : '');
      state.textContent = !row.online ? 'Sem leitura recente' : row.hunting ? `Caçando: ${val(row.huntName)}` : 'Fora da caçada';
      toggle.appendChild(state);
      const mini = document.createElement('div'); mini.className = 'miniBars';
      mini.append(track('life', pct(row.health, row.maxHealth), true),
        track('mana', pct(row.mana, row.maxMana), true), track('levelXp', xpPct(row.xpPercent), true));
      toggle.appendChild(mini); card.appendChild(toggle);
      const stats = document.createElement('div'); stats.className = 'summaryStats';
      stats.hidden = !expanded;
      addMetric(stats, 'Vida', fraction(row.health, row.maxHealth), 'life', pct(row.health, row.maxHealth));
      addMetric(stats, 'Mana', fraction(row.mana, row.maxMana), 'mana', pct(row.mana, row.maxMana));
      addMetric(stats, 'XP do nível', row.xpPercent == null ? '—' : `${metric(row.xpPercent)}%`, 'levelXp', xpPct(row.xpPercent));
      addMetric(stats, 'XP/h', rate(row.xpH), '', 0);
      addMetric(stats, 'Lucro/h', rate(row.profitH), '', 0, row.estimated ? 'Estimado' : '');
      toggle.onclick = () => {
        if (expandedCards.has(id)) expandedCards.delete(id); else expandedCards.add(id);
        const open = expandedCards.has(id); stats.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open)); chevron.textContent = open ? '⌃' : '⌄';
      };
      card.appendChild(stats); list.appendChild(card);
    }
  }
  function renderGallery() {
    const list = el('galleryRows'); list.replaceChildren(); galleryNodes.clear();
    if (!galleryAccounts.length) { list.textContent = 'Nenhuma tela aberta no computador.'; return; }
    for (const account of galleryAccounts) {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'galleryCard';
      const img = document.createElement('img'); img.alt = 'Tela de ' + account.name;
      if (galleryImages.has(account.id)) img.src = galleryImages.get(account.id);
      const label = document.createElement('span'); label.textContent = account.name;
      card.append(img, label); galleryNodes.set(account.id, img);
      card.onclick = () => {
        selected = account.id; frame = null; setZoom(1); setNavigate(!control);
        el('accounts').value = selected; showView('screen'); send({ t: 'select', id: selected });
      };
      list.appendChild(card);
    }
  }
  function updateGalleryAccounts(accounts) {
    const next = (Array.isArray(accounts) ? accounts : []).filter(a => a && typeof a.id === 'string' && a.id !== '__app__')
      .map(a => ({ id: a.id, name: String(a.name || 'Conta').slice(0, 60) }));
    if (JSON.stringify(next) === JSON.stringify(galleryAccounts)) return;
    galleryAccounts = next;
    for (const id of galleryImages.keys()) if (!next.some(a => a.id === id)) galleryImages.delete(id);
    renderGallery();
  }
  function receive(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'challenge') {
      const pc = conn?.peerConnection;
      const hostFp = fp(pc?.remoteDescription?.sdp), clientFp = fp(pc?.localDescription?.sdp);
      if (!/^[0-9a-f]{48}$/i.test(msg.nonce || '') || !hostFp || !clientFp) { close(true); status('Não foi possível autenticar a conexão.'); return; }
      proof(target.secret, msg.nonce + '|' + hostFp + '|' + clientFp)
        .then(mac => send({ t: 'auth', mac, kind: target.kind, id: target.id,
          remember: target.kind === 'pair' && target.remember, name: 'Celular Android' }))
        .catch(() => { close(true); status('Falha de autenticação.'); });
      return;
    }
    if (msg.t === 'error') { const message = String(msg.message || 'Conexão recusada'); close(true); status(message); return; }
    if (msg.t === 'paired') {
      const pair = { id: String(msg.id || ''), peerId: String(msg.peerId || ''),
        secret: String(msg.secret || ''), name: String(msg.name || 'MultiHunt no computador').slice(0, 60) };
      if (pairStore?.save(JSON.stringify(pair))) { target = { ...pair, kind: 'saved' }; renderSaved(); }
      else status('Conectado, mas não foi possível salvar o computador.');
      return;
    }
    if (msg.t === 'ready') {
      retryDelay = 2000;
      control = !!msg.control;
      selected = String(msg.selected || '');
      galleryAvailable = !!msg.gallery;
      el('mode').textContent = control ? 'Controle permitido' : 'Só visualização';
      for (const id of ['scrollUp', 'scrollDown', 'text', 'sendText']) el(id).disabled = !control;
      el('navigate').disabled = !control;
      const dashboardAvailable = typeof msg.view === 'string';
      el('connect').hidden = true; el('remoteTabs').hidden = false;
      el('summaryTab').hidden = !dashboardAvailable;
      el('openAutoHunt').disabled = !control || !dashboardAvailable;
      el('backToGallery').hidden = !galleryAvailable;
      const list = el('accounts'); list.replaceChildren();
      for (const account of Array.isArray(msg.accounts) ? msg.accounts : []) {
        if (!account || typeof account.id !== 'string') continue;
        const option = document.createElement('option');
        option.value = account.id; option.textContent = String(account.name || 'Conta').slice(0, 60);
        list.appendChild(option);
      }
      updateGalleryAccounts(msg.accounts);
      list.value = selected;
      setZoom(selected === '__app__' ? 2.5 : 1);
      setNavigate(selected === '__app__' || !control);
      showView(dashboardAvailable ? (firstReady ? 'summary' : msg.view) : 'screen');
      firstReady = false;
      status(list.length ? 'Conectado' : 'Conectado — nenhuma conta aberta');
      return;
    }
    if (msg.t === 'summary') { renderSummary(msg); return; }
    if (msg.t === 'gallery-accounts') { updateGalleryAccounts(msg.accounts); return; }
    if (msg.t === 'frame') {
      if (view === 'screen' ? msg.accountId !== selected : view !== 'gallery' || !galleryAccounts.some(a => a.id === msg.accountId)) return;
      if (!Number.isInteger(msg.count) || msg.count < 1 || msg.count > 100) return;
      frame = { id: msg.id, accountId: msg.accountId, targetView: view, chunks: new Array(msg.count), received: 0 };
      return;
    }
    if (msg.t === 'chunk' && frame?.id === msg.id && Number.isInteger(msg.i)
      && msg.i >= 0 && msg.i < frame.chunks.length && typeof msg.data === 'string') {
      if (frame.chunks[msg.i] == null) { frame.chunks[msg.i] = msg.data; frame.received++; }
      if (frame.received === frame.chunks.length) {
        const src = 'data:image/jpeg;base64,' + frame.chunks.join('');
        if (frame.targetView === view) {
          if (view === 'screen' && frame.accountId === selected) el('screen').src = src;
          if (view === 'gallery' && galleryNodes.has(frame.accountId)) {
            galleryImages.set(frame.accountId, src); galleryNodes.get(frame.accountId).src = src;
          }
        }
        frame = null;
      }
    }
  }
  function connectTarget(next, retry = false) {
    if (typeof Peer !== 'function' || !crypto.subtle) { status('Este WebView não oferece conexão remota.'); return; }
    close();
    target = next; manualClose = false;
    status(retry ? 'Reconectando ao computador…' : 'Procurando o computador…');
    const p = peer = new Peer();
    p.on('open', () => {
      if (peer !== p) return;
      const c = conn = p.connect(next.peerId, { reliable: true });
      const timeout = setTimeout(() => { if (conn === c && !c.open) { close(); scheduleRetry('Computador indisponível.'); } }, 12000);
      c.on('open', () => { clearTimeout(timeout); status('Autenticando…'); });
      c.on('data', msg => { if (conn === c) receive(msg); });
      c.on('close', () => { clearTimeout(timeout); if (conn === c) { close(); scheduleRetry('Computador desconectado.'); } });
      c.on('error', () => { clearTimeout(timeout); if (conn === c) { close(); scheduleRetry('Falha de conexão.'); } });
    });
    p.on('error', err => {
      if (peer === p) { close(); scheduleRetry('Conexão indisponível: ' + String(err?.type || 'rede') + '.'); }
    });
  }
  function connect() {
    const value = el('code').value.trim();
    const match = /^(multihunt-[0-9a-f]{32}):([0-9a-f]{48})$/i.exec(value);
    if (!match) { status('Código inválido. Copie o código completo do computador.'); return; }
    connectTarget({ kind: 'pair', peerId: match[1].toLowerCase(),
      secret: match[2].toLowerCase(), remember: el('rememberComputer').checked });
  }
  const point = event => {
    const box = el('screen').getBoundingClientRect();
    if (!box.width || !box.height) return null;
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height))
    };
  };
  function input(kind, event) {
    if (!control || !selected) return;
    const p = point(event);
    if (p) send({ t: 'input', accountId: selected, input: { kind, ...p } });
  }
  el('connectButton').onclick = connect;
  el('summaryTab').onclick = () => showView('summary');
  el('screenTab').onclick = () => showView(galleryAvailable ? 'gallery' : 'screen');
  el('backToGallery').onclick = () => showView('gallery');
  el('galleryDisconnect').onclick = () => close(true);
  el('openAutoHunt').onclick = () => { if (control) send({ t: 'open-autohunt' }); };
  window.multihuntRemoteScannedCode = code => {
    if (typeof code !== 'string') return;
    el('code').value = code.trim();
    connect();
  };
  el('disconnect').onclick = () => close(true);
  el('accounts').onchange = event => {
    selected = event.target.value; frame = null; send({ t: 'select', id: selected });
    setZoom(selected === '__app__' ? 2.5 : 1); setNavigate(selected === '__app__' || !control); showView('screen');
  };
  el('zoomOut').onclick = () => setZoom(zoom - .5);
  el('zoomIn').onclick = () => setZoom(zoom + .5);
  el('navigate').onclick = () => setNavigate(!navigate);
  el('screen').onpointerdown = event => { if (!control || navigate) return; event.preventDefault(); down = true; el('screen').setPointerCapture(event.pointerId); input('down', event); };
  el('screen').onpointermove = event => { if (!down || !control || navigate || Date.now() - lastMove < 35) return; event.preventDefault(); lastMove = Date.now(); input('move', event); };
  el('screen').onpointerup = event => { if (!down) return; event.preventDefault(); input('up', event); down = false; };
  el('screen').onpointercancel = event => { if (down) input('up', event); down = false; };
  el('scrollUp').onclick = () => send({ t: 'input', accountId: selected, input: { kind: 'wheel', x: .5, y: .5, dy: -220 } });
  el('scrollDown').onclick = () => send({ t: 'input', accountId: selected, input: { kind: 'wheel', x: .5, y: .5, dy: 220 } });
  el('sendText').onclick = () => {
    const text = el('text').value;
    if (control && text) send({ t: 'input', accountId: selected, input: { kind: 'text', x: .5, y: .5, text } });
    el('text').value = '';
  };
  setInterval(() => send({ t: 'ping' }), 5000);
  renderSaved();
  const last = savedPairs().sort((a, b) => (b.lastConnected || 0) - (a.lastConnected || 0))[0];
  if (last) connectTarget({ ...last, kind: 'saved' });
  window.addEventListener('beforeunload', () => close(true));
})();
