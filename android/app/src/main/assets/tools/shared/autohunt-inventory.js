'use strict';
// Função pura: também é serializada para ler somente o inventário na aba do jogo.
(function (root) {
  function collect(inventory) {
    if (!inventory || !Array.isArray(inventory.slots) || !Array.isArray(inventory.satchel))
      return { ok: false, reason: 'Mochila ou bolsa indisponível' };
    const items = new Map(), seen = new Set();
    const all = [...inventory.slots, ...inventory.satchel, ...Object.values(inventory.equipment || {})];
    let unidentified = 0;
    for (const item of all) {
      if (!item) continue;
      if (item.itemId == null) { unidentified++; continue; }
      if (item.uid != null) {
        const uid = String(item.uid);
        if (seen.has(uid)) continue;
        seen.add(uid);
      }
      const count = Number(item.count ?? 1);
      if (!Number.isFinite(count) || count <= 0) continue;
      const key = String(item.itemId), row = items.get(key) || { id: item.itemId, name: item.name || key, count: 0 };
      row.count += count;
      items.set(key, row);
    }
    return { ok: true, items: [...items.values()], unidentified };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = collect;
  else root.AutoHuntInventory = collect;
})(typeof window !== 'undefined' ? window : globalThis);
