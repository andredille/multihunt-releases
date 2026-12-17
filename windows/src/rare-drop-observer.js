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
