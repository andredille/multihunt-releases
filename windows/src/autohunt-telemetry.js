'use strict';
// Diagnóstico estruturado do Auto Hunt; nunca inclui DOM, senha, cookie ou token do jogo.
(function (root) {
  const ALLOWED = new Set(['started','stopped','resumed','hunt-start','hunt-end','bridge-lost',
    'bridge-restored','account-lost','account-restored','retry','attention','training','heartbeat',
    'snapshot','dispatch-request','dispatch-accepted','dispatch-deferred','hunt-enter','hunt-exit',
    'hunt-exit-pending','hunt-exit-decision']);
  const STATES = new Set(['running','recovering','attention','waiting','off']);
  const RICH = new Set(['snapshot','dispatch-request','dispatch-accepted','dispatch-deferred','hunt-enter','hunt-exit']);
  let busy = false, nextAt = 0, blocked = false, richEnabled = false;
  const clean = (v, max) => String(v || '').replace(/[^a-z0-9_-]/gi, '').slice(0, max);
  const label = (v, max = 80) => String(v || '').replace(/[\x00-\x1f<>]/g, '')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[oculto]').slice(0, max);
  const number = v => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null;
  const character = c => ({ account: label(c?.account), name: label(c?.name),
    gamePremium: typeof c?.gamePremium === 'boolean' ? c.gamePremium : null,
    hunting: typeof c?.hunting === 'boolean' ? c.hunting : null,
    huntId: clean(c?.huntId, 80), huntName: label(c?.huntName),
    staminaMs: number(c?.staminaMs), sessionLeftMs: number(c?.sessionLeftMs),
    outsideMs: number(c?.outsideMs), outsideSince: number(c?.outsideSince),
    activeMs: number(c?.activeMs), xpGained: number(c?.xpGained), xpLost: number(c?.xpLost),
    deaths: number(c?.deaths), lootValue: number(c?.lootValue), waste: number(c?.waste),
    dispatchSell: number(c?.dispatchSell), dispatchDepot: number(c?.dispatchDepot),
    dispatchGuild: number(c?.dispatchGuild),
    dispatchPhase: clean(c?.dispatchPhase, 20), dispatchNextAt: number(c?.dispatchNextAt),
    dispatchLastAt: number(c?.dispatchLastAt), dispatchSelected: number(c?.dispatchSelected) });
  function queue() { cfg.autoHuntTelemetryQueue ||= []; return cfg.autoHuntTelemetryQueue; }
  function emit(event, state, detail = {}) {
    if (!ALLOWED.has(event) || !STATES.has(state) || !cfg || cfg.ui?.errorReports === false) return;
    // A versão anterior do servidor não aceita esses eventos. Uma amostra vira
    // heartbeat até o servidor anunciar schema 2; os eventos antigos continuam fluindo.
    if (RICH.has(event) && !richEnabled) {
      if (event !== 'snapshot') return;
      event = 'heartbeat';
      detail = { ...detail, characters: undefined, character: undefined };
    }
    const row = { at: Date.now(), event, state,
      profileId: clean(detail.profileId, 80), code: clean(detail.code, 80),
      mode: detail.mode === 'party' ? 'party' : 'solo', huntId: clean(detail.huntId, 80),
      accounts: Math.max(0, Math.min(30, Number(detail.accounts) || 0)),
      attempt: Math.max(0, Math.min(1000, Number(detail.attempt) || 0)) };
    if (Array.isArray(detail.characters)) row.characters = detail.characters.slice(0, 30).map(character);
    if (detail.character) row.character = character(detail.character);
    if (event === 'hunt-exit-pending' || event === 'hunt-exit-decision') {
      row.remainingMs = number(detail.remainingMs);
      row.reportReason = clean(detail.reportReason, 30);
      row.reportEndedAt = label(detail.reportEndedAt, 40);
      row.lastActiveAt = number(detail.lastActiveAt);
    }
    const list = queue();
    if (event === 'heartbeat' && list.some(x => x.event === 'heartbeat' && x.profileId === row.profileId)) return;
    if (event === 'snapshot') {
      const old = list.findIndex(x => x.event === 'snapshot' && x.profileId === row.profileId);
      if (old >= 0) list.splice(old, 1);
    }
    list.push(row);
    if (list.length > 120) list.splice(0, list.length - 120);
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
        if (Number(response.data?.schema) >= 2) richEnabled = true;
        queue().splice(0, Math.min(batch.length, Number(response.data?.saved) || 0));
        nextAt = Date.now() + Math.max(30000, (Number(response.data?.next) || 60) * 1000);
        save();
      } else if (response?.status === 401) blocked = true;
      else nextAt = Date.now() + (response?.status === 429 ? 300000 : 60000);
    } catch { nextAt = Date.now() + 60000; }
    finally { busy = false; }
  }
  function loginChanged() { blocked = false; nextAt = 0; richEnabled = false; void flush(); }
  root.AutoHuntTelemetry = { emit, flush, loginChanged };
  setInterval(() => void flush(), 30000);
})(typeof window !== 'undefined' ? window : globalThis);
