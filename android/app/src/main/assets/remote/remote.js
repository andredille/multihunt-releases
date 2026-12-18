'use strict';
(() => {
  const el = id => document.getElementById(id);
  const status = message => { el('status').textContent = message; };
  const fp = sdp => /a=fingerprint:sha-256 ([0-9A-F:]+)/i.exec(sdp || '')?.[1]?.toUpperCase() || '';
  const hex = data => [...data].map(b => b.toString(16).padStart(2, '0')).join('');
  const unhex = value => new Uint8Array(value.match(/../g).map(v => parseInt(v, 16)));
  let peer = null, conn = null, selected = '', control = false, frame = null, lastMove = 0, down = false;
  let view = 'summary', zoom = 1, navigate = true, firstReady = true;

  async function proof(secret, text) {
    const key = await crypto.subtle.importKey('raw', unhex(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
  }
  function close() {
    down = false; frame = null; selected = ''; control = false; view = 'summary'; zoom = 1; navigate = true; firstReady = true;
    if (conn) { try { conn.close(); } catch {} conn = null; }
    if (peer) { try { peer.destroy(); } catch {} peer = null; }
    el('viewer').hidden = true; el('summary').hidden = true;
    el('remoteTabs').hidden = true; el('connect').hidden = false; el('screen').removeAttribute('src');
    status('Desconectado');
  }
  function send(value) { if (conn?.open) try { conn.send(value); } catch {} }
  function showView(next) {
    view = next === 'screen' ? 'screen' : 'summary';
    el('summary').hidden = view !== 'summary';
    el('viewer').hidden = view !== 'screen';
    el('summaryTab').className = view === 'summary' ? 'active' : '';
    el('screenTab').className = view === 'screen' ? 'active' : '';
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
    for (const row of rows) {
      const card = document.createElement('article'); card.className = 'summaryCard';
      const title = document.createElement('strong'); title.textContent = val(row.name || row.accountName); card.appendChild(title);
      const sub = document.createElement('div'); sub.className = 'sub';
      sub.textContent = `${val(row.accountName)} · Lv ${val(row.level)} · ${val(row.vocation)}`; card.appendChild(sub);
      const state = document.createElement('div'); state.className = 'state' + (row.hunting ? ' hunting' : '');
      state.textContent = !row.online ? 'Sem leitura recente' : row.hunting ? `Caçando: ${val(row.huntName)}` : 'Fora da caçada';
      card.appendChild(state);
      const stats = document.createElement('div'); stats.className = 'summaryStats';
      for (const [label, value] of [
        ['Vida', fraction(row.health, row.maxHealth)], ['Mana', fraction(row.mana, row.maxMana)],
        ['XP do nível', row.xpPercent == null ? '—' : `${row.xpPercent}%`],
        ['XP/h', metric(row.xpH)], ['Lucro/h', metric(row.profitH) + (row.estimated ? ' (estimado)' : '')]
      ]) {
        const box = document.createElement('div'), name = document.createElement('span'), metric = document.createElement('b');
        name.textContent = label; metric.textContent = value;
        box.append(name, metric); stats.appendChild(box);
      }
      card.appendChild(stats); list.appendChild(card);
    }
  }
  function receive(msg, secret) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'challenge') {
      const pc = conn?.peerConnection;
      const hostFp = fp(pc?.remoteDescription?.sdp), clientFp = fp(pc?.localDescription?.sdp);
      if (!/^[0-9a-f]{48}$/i.test(msg.nonce || '') || !hostFp || !clientFp) { status('Não foi possível autenticar a conexão.'); close(); return; }
      proof(secret, msg.nonce + '|' + hostFp + '|' + clientFp)
        .then(mac => send({ t: 'auth', mac })).catch(() => { status('Falha de autenticação.'); close(); });
      return;
    }
    if (msg.t === 'error') { const message = String(msg.message || 'Conexão recusada'); close(); status(message); return; }
    if (msg.t === 'ready') {
      control = !!msg.control;
      selected = String(msg.selected || '');
      el('mode').textContent = control ? 'Controle permitido' : 'Só visualização';
      for (const id of ['scrollUp', 'scrollDown', 'text', 'sendText']) el(id).disabled = !control;
      el('navigate').disabled = !control;
      const dashboardAvailable = typeof msg.view === 'string';
      el('connect').hidden = true; el('remoteTabs').hidden = false;
      el('summaryTab').hidden = !dashboardAvailable;
      el('openAutoHunt').disabled = !control || !dashboardAvailable;
      const list = el('accounts'); list.replaceChildren();
      for (const account of Array.isArray(msg.accounts) ? msg.accounts : []) {
        if (!account || typeof account.id !== 'string') continue;
        const option = document.createElement('option');
        option.value = account.id; option.textContent = String(account.name || 'Conta').slice(0, 60);
        list.appendChild(option);
      }
      list.value = selected;
      setZoom(selected === '__app__' ? 2.5 : 1);
      setNavigate(selected === '__app__' || !control);
      showView(dashboardAvailable ? (firstReady ? 'summary' : msg.view) : 'screen');
      firstReady = false;
      status(list.length ? 'Conectado' : 'Conectado — nenhuma conta aberta');
      return;
    }
    if (msg.t === 'summary') { renderSummary(msg); return; }
    if (msg.t === 'frame') {
      if (msg.accountId !== selected || !Number.isInteger(msg.count) || msg.count < 1 || msg.count > 100) return;
      frame = { id: msg.id, chunks: new Array(msg.count), received: 0 };
      return;
    }
    if (msg.t === 'chunk' && frame?.id === msg.id && Number.isInteger(msg.i)
      && msg.i >= 0 && msg.i < frame.chunks.length && typeof msg.data === 'string') {
      if (frame.chunks[msg.i] == null) { frame.chunks[msg.i] = msg.data; frame.received++; }
      if (frame.received === frame.chunks.length) {
        el('screen').src = 'data:image/jpeg;base64,' + frame.chunks.join('');
        frame = null;
      }
    }
  }
  function connect() {
    const value = el('code').value.trim();
    const match = /^(multihunt-[0-9a-f]{32}):([0-9a-f]{48})$/i.exec(value);
    if (!match) { status('Código inválido. Copie o código completo do computador.'); return; }
    if (typeof Peer !== 'function' || !crypto.subtle) { status('Este WebView não oferece conexão remota.'); return; }
    close(); status('Procurando o computador…');
    const secret = match[2].toLowerCase();
    const p = peer = new Peer();
    p.on('open', () => {
      if (peer !== p) return;
      const c = conn = p.connect(match[1], { reliable: true });
      c.on('open', () => status('Autenticando…'));
      c.on('data', msg => { if (conn === c) receive(msg, secret); });
      c.on('close', () => { if (conn === c) { close(); status('Computador desconectado.'); } });
      c.on('error', () => { if (conn === c) { close(); status('Falha de conexão.'); } });
    });
    p.on('error', err => { if (peer === p) { close(); status('Não foi possível conectar: ' + String(err?.type || 'rede')); } });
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
  el('screenTab').onclick = () => showView('screen');
  el('openAutoHunt').onclick = () => { if (control) send({ t: 'open-autohunt' }); };
  window.multihuntRemoteScannedCode = code => {
    if (typeof code !== 'string') return;
    el('code').value = code.trim();
    connect();
  };
  el('disconnect').onclick = close;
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
  window.addEventListener('beforeunload', close);
})();
