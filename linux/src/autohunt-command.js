'use strict';
// Limita comandos enviados ao webview para que uma resposta pendente não paralise o Auto Hunt.
(function (root) {
  function create(options = {}) {
    const timeoutMs = options.timeoutMs ?? 15000;
    const retryBaseMs = options.retryBaseMs ?? 30000;
    const retryMaxMs = options.retryMaxMs ?? 120000;
    const retryAt = new Map(), failures = new Map();
    async function run(id, command, execute) {
      const readOnly = command.type === 'status';
      const now = Date.now();
      if (readOnly && now < (retryAt.get(id) || 0))
        return { ok: false, transient: true, cooldown: true, reason: 'Aguardando nova leitura da conta' };
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); });
      try {
        const value = await Promise.race([Promise.resolve().then(execute), timeout]);
        if (value !== null) {
          if (readOnly) { retryAt.delete(id); failures.delete(id); }
          return value || { ok: false, reason: 'Sem resposta do jogo' };
        }
        if (readOnly) {
          const count = (failures.get(id) || 0) + 1;
          failures.set(id, count);
          retryAt.set(id, Date.now() + Math.min(retryMaxMs, retryBaseMs * 2 ** (count - 1)));
        }
        return { ok: false, transient: readOnly, timedOut: true, uncertain: !readOnly,
          reason: 'Tempo esgotado aguardando resposta do jogo' };
      } finally { clearTimeout(timer); }
    }
    return { run };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = create;
  else root.createAutoHuntCommandRunner = create;
})(typeof window !== 'undefined' ? window : globalThis);
