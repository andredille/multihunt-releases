'use strict';

// O cache HTTP é separado dos cookies e do armazenamento do jogo.
// Uma conta é verificada por vez para não disputar rede/CPU com todas as lives.
const LIMIT_BYTES = 128 * 1024 * 1024;
const CHECK_EVERY_MS = 30 * 60 * 1000;

function createCacheMaintenance({ accounts, sessionFor, isActive, now = Date.now }) {
  const checkedAt = new Map();
  let cursor = 0, busy = false;
  return {
    async tick() {
      if (busy) return null;
      const list = (accounts() || []).filter(a => !a.suspended && /^[a-z0-9_-]{1,64}$/i.test(String(a.id || '')));
      if (!list.length) return null;
      const id = String(list[cursor++ % list.length].id);
      const time = now();
      if (time - (checkedAt.get(id) ?? -Infinity) < CHECK_EVERY_MS) return null;
      const ses = sessionFor(`persist:acc-${id}`);
      if (!isActive(ses)) return null;
      checkedAt.set(id, time);
      busy = true;
      try {
        const bytes = await ses.getCacheSize();
        if (!Number.isFinite(bytes) || bytes < LIMIT_BYTES) return { id, bytes, cleared: false };
        await ses.clearCache();
        return { id, bytes, cleared: true };
      } finally {
        busy = false;
      }
    }
  };
}

module.exports = { createCacheMaintenance, LIMIT_BYTES, CHECK_EVERY_MS };
