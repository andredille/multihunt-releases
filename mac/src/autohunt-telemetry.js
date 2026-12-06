'use strict';
// Eventos técnicos mínimos; sem nomes de personagens, credenciais ou DOM do jogo.
(function (root) {
  const ALLOWED = new Set(['started','stopped','resumed','hunt-start','hunt-end','bridge-lost',
    'bridge-restored','account-lost','account-restored','retry','attention','training','heartbeat']);
  const STATES = new Set(['running','recovering','attention','waiting','off']);
  let busy = false, nextAt = 0, blocked = false;
  const clean = (v, max) => String(v || '').replace(/[^a-z0-9_-]/gi, '').slice(0, max);
  function queue() { cfg.autoHuntTelemetryQueue ||= []; return cfg.autoHuntTelemetryQueue; }
  function emit(event, state, detail = {}) {
    if (!ALLOWED.has(event) || !STATES.has(state) || !cfg || cfg.ui?.errorReports === false) return;
    const row = { at: Date.now(), event, state,
      profileId: clean(detail.profileId, 80), code: clean(detail.code, 80),
      mode: detail.mode === 'party' ? 'party' : 'solo', huntId: clean(detail.huntId, 80),
      accounts: Math.max(0, Math.min(30, Number(detail.accounts) || 0)),
      attempt: Math.max(0, Math.min(1000, Number(detail.attempt) || 0)) };
    const list = queue();
    if (event === 'heartbeat' && list.some(x => x.event === 'heartbeat' && x.profileId === row.profileId)) return;
    list.push(row);
    if (list.length > 60) list.splice(0, list.length - 60);
    save();
    if (event !== 'heartbeat') void flush();
  }
  async function flush() {
    if (busy || blocked || Date.now() < nextAt || !cfg || cfg.ui?.errorReports === false || !queue().length) return;
    if (root.__mhCanSync && !root.__mhCanSync()) return;
    busy = true;
    const batch = queue().slice(0, 10);
    try {
      const response = await root.api.lic.autoHuntLog(batch);
      if (response?.status === 200) {
        queue().splice(0, Math.min(batch.length, Number(response.data?.saved) || 0));
        nextAt = Date.now() + Math.max(30000, (Number(response.data?.next) || 60) * 1000);
        save();
      } else if (response?.status === 401) blocked = true;
      else nextAt = Date.now() + (response?.status === 429 ? 300000 : 60000);
    } catch { nextAt = Date.now() + 60000; }
    finally { busy = false; }
  }
  function loginChanged() { blocked = false; nextAt = 0; void flush(); }
  root.AutoHuntTelemetry = { emit, flush, loginChanged };
  setInterval(() => void flush(), 30000);
})(typeof window !== 'undefined' ? window : globalThis);
