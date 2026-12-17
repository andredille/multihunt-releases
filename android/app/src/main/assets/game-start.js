// Roda no início de cada página do jogo (antes do código do jogo).
// 1) Limita os quadros por segundo do desenho (menos calor e bateria); sem tela, segue a 0,5 quadro/s.
// 2) Diagnóstico: anota quando a conexão do jogo cai e quando o celular "dormiu" (timers parados).
(function () {
  if (window.__mhStart) return;
  window.__mhStart = true;
  window.__mhFps = window.__mhFps || 30;
  var diag = (window.__mhDiag = []);
  function note(o) { o.at = Date.now(); diag.push(o); if (diag.length > 40) diag.shift(); }

  // ---------------------------------------------------------------- quadros por segundo
  var nRAF = window.requestAnimationFrame.bind(window);
  var q = [], seq = 0, cancelled = {}, last = 0, tok = 0, pending = false;
  function flush(myTok, ts) {
    if (myTok !== tok) return;
    pending = false;
    var now = performance.now();
    if (!q.length) return;
    var gap = 1000 / Math.max(1, window.__mhFps || 30);
    if (now - last < gap - 3) { schedule(); return; }
    last = now;
    var list = q; q = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (cancelled[it[0]]) { delete cancelled[it[0]]; continue; }
      try { it[1](ts || now); } catch (e) { setTimeout(function () { throw e; }); }
    }
  }
  var fb = 0; // um único temporizador de reserva por jogo (antes era um por quadro)
  function schedule() {
    if (pending) return;
    pending = true;
    var my = ++tok;
    nRAF(function (ts) { flush(my, ts); });
    if (!fb) fb = setTimeout(function () { fb = 0; if (pending) flush(tok, performance.now()); }, 2000); // sem tela desenhando
  }
  window.requestAnimationFrame = function (cb) { var id = ++seq; q.push([id, cb]); schedule(); return id; };
  window.cancelAnimationFrame = function (id) { cancelled[id] = 1; };

  // ---------------------------------------------------------------- diagnóstico da conexão
  var NWS = window.WebSocket;
  if (NWS) {
    var W = function (url, protocols) {
      var ws = protocols === undefined ? new NWS(url) : new NWS(url, protocols);
      var game = /game-socket/.test(String(url));
      if (game) {
        var opened = 0;
        ws.addEventListener('open', function () { opened = Date.now(); });
        ws.addEventListener('close', function (e) {
          note({ ev: 'ws_close', code: e.code, reason: String(e.reason || '').slice(0, 80), clean: e.wasClean, upMin: opened ? Math.round((Date.now() - opened) / 60000) : -1, hidden: document.hidden });
        });
      }
      return ws;
    };
    W.prototype = NWS.prototype;
    W.CONNECTING = 0; W.OPEN = 1; W.CLOSING = 2; W.CLOSED = 3;
    window.WebSocket = W;
  }
  var tick = Date.now();
  setInterval(function () {
    var now = Date.now(), gap = now - tick;
    if (gap > 20000) note({ ev: 'sleep', gapSec: Math.round(gap / 1000) });
    tick = now;
  }, 5000);
})();
// Injetado no documento do Huntera. Lê apenas os avisos mundiais de bosses.
(function () {
  if (window.__mhRareDropInstalled) return;
  window.__mhRareDropInstalled = true;
  var queue = [], seen = new WeakSet(), seq = 0;
  window.__mhRareDropPeek = function () { return queue.slice(0, 20); };
  window.__mhRareDropAck = function (lastId) {
    var id = Number(lastId) || 0;
    queue = queue.filter(function (row) { return row.id > id; });
  };
  function scan() {
    document.querySelectorAll('app-boss-drop-notice').forEach(function (host) {
      if (seen.has(host) || host.querySelector('.drop-notice.personal')) return;
      var player = host.querySelector('.player-line strong')?.textContent?.trim();
      var item = host.querySelector('.drop-info h2')?.textContent?.trim();
      var boss = host.querySelector('.boss-line')?.textContent?.replace(/^[\s◇◆✦]+/, '')?.trim();
      if (!player || !item || !boss || /^(you|você)$/i.test(player)) return;
      var countText = host.querySelector('.item-quantity')?.textContent || '';
      var quantity = Number((countText.match(/\d+/) || ['1'])[0]);
      seen.add(host);
      queue.push({ id: ++seq, player: player.slice(0, 100), item: item.slice(0, 160),
        boss: boss.slice(0, 120), quantity: Math.max(1, Math.min(9999, quantity || 1)) });
      if (queue.length > 100) queue.splice(0, queue.length - 100);
    });
  }
  function start() {
    scan();
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(scan, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
