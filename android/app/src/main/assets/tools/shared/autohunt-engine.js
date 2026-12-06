'use strict';
// Motor de estado sem acesso ao DOM ou à rede. A interface decide quando enviar comandos.
(function (root) {
  function create(options = {}) {
    const settings = Object.freeze({
      partySize: options.partySize || 1,
      huntId: options.huntId || null,
      tier: Number.isInteger(options.tier) ? options.tier : null,
      minimum: 120, recovery: 720, delay: 10
    });
    let enabled = false, name = null, last = null, remaining = null, duration = null, lastActiveAt = null;
    let wasActive = false, resting = false, due = null, state = 'Desativado';
    let reportBaseline = null, endCandidateAt = null, mismatchAt = null;
    return {
      settings,
      get state() { return state; },
      get enabled() { return enabled; },
      get last() { return last; },
      get restartDue() { return enabled && state === 'Pronto para reiniciar'; },
      start() {
        enabled = true; name = null; last = null; remaining = null; duration = null; lastActiveAt = null;
        wasActive = false; resting = false; due = null;
        reportBaseline = null; endCandidateAt = null; mismatchAt = null;
        state = 'Aguardando início';
      },
      stop(reason = 'Desativado') { enabled = false; due = null; state = reason; },
      acknowledgeRestart() {
        if (!this.restartDue) return false;
        due = null; reportBaseline = null; endCandidateAt = null; mismatchAt = null;
        state = 'Aguardando entrada'; return true;
      },
      tick(s, now = Date.now()) {
        if (!enabled) return state;
        if (!s?.logged) { this.stop('Pausado: desconexão'); return state; }
        if (s.dead || s.health === 0) { this.stop('Pausado: morte'); return state; }
        if (!s.name || (name && name !== s.name)) {
          this.stop('Pausado: personagem alterado ou desconhecido'); return state;
        }
        name = s.name;
        if (!Number.isFinite(s.staminaMs)) {
          this.stop('Pausado: stamina indisponível'); return state;
        }
        const active = !!s.hunt && s.staminaDraining === true;
        if (active) {
          const h = s.huntInfo;
          if ((settings.huntId && s.hunt.id !== settings.huntId) ||
              (settings.tier != null && h?.tier != null && h.tier !== settings.tier) ||
              (h?.partySize != null && h.partySize !== settings.partySize)) {
            this.stop('Pausado: caçada, tier ou party diferente'); return state;
          }
          const observedId = h?.id || s.hunt?.id || settings.huntId;
          last = observedId ? { id: observedId, name: h?.name || s.hunt?.name || null,
            tier: Number.isInteger(h?.tier) ? h.tier : settings.tier } : null;
          remaining = Number.isFinite(s.huntSessionRemainingMs) ? s.huntSessionRemainingMs : null;
          duration = Number.isFinite(s.analyzer?.durationMs) ? s.analyzer.durationMs : null;
          lastActiveAt = now;
          if (!wasActive) reportBaseline = s.huntReport?.endedAt ?? null;
          wasActive = true; due = null; endCandidateAt = null; mismatchAt = null;
          if (s.staminaMs <= settings.minimum * 60000) resting = true;
          state = resting ? 'Caçando · limite de stamina atingido' : 'Caçando';
          return state;
        }
        if (s.hunt || s.staminaDraining) {
          mismatchAt ??= now;
          if (now - mismatchAt >= 90000) { this.stop('Pausado: estado inconsistente'); return state; }
          state = 'Aguardando confirmação da caçada'; return state;
        }
        mismatchAt = null;
        if (wasActive) {
          const report = s.huntReport;
          const reported = report?.huntId === last?.id && report.endedAt != null &&
            report.endedAt !== reportBaseline;
          const sessionLimit = (s.premium === true ? 12 : 4) * 3600000;
          const elapsedSinceReading = Number.isFinite(lastActiveAt) ? Math.max(0, now - lastActiveAt) : 0;
          const naturalTimer = (Number.isFinite(remaining) && remaining <= elapsedSinceReading + 15000) ||
            (Number.isFinite(duration) && duration >= sessionLimit - 15000) ||
            (Number.isFinite(report?.durationMs) && report.durationMs >= sessionLimit - 15000);
          const manualReason = ['left', 'manual', 'death', 'disconnect'].includes(report?.reason);
          if (reported && (manualReason || (report.reason !== 'session' && report.reason !== 'stamina' && !naturalTimer))) {
            this.stop('Pausado: caçada encerrada sem término natural'); return state;
          }
          if (!reported && (!Number.isFinite(remaining) || naturalTimer)) {
            endCandidateAt ??= now;
            if (now - endCandidateAt < 15000) {
              state = 'Aguardando motivo do fim da caçada'; return state;
            }
            if (!naturalTimer) { this.stop('Pausado: motivo do fim da caçada não confirmado'); return state; }
          }
          wasActive = false;
          if (!reported && !naturalTimer && remaining > 15000) { this.stop('Pausado: saída antecipada'); return state; }
          if (!last) { this.stop('Pausado: caçada não identificada'); return state; }
          if (reported && report.reason === 'stamina') resting = true;
          due = now + settings.delay * 1000;
        }
        if (s.staminaMs <= settings.minimum * 60000) resting = true;
        if (resting) {
          if (s.staminaMs < settings.recovery * 60000) { state = 'Descansando'; return state; }
          resting = false; due = last ? now + settings.delay * 1000 : null;
        }
        if (due !== null) {
          state = now >= due ? 'Pronto para reiniciar' : 'Aguardando reinício';
          return state;
        }
        state = last ? 'Aguardando entrada' : 'Aguardando início';
        return state;
      }
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = create;
  else root.createAutoHuntEngine = create;
})(typeof window !== 'undefined' ? window : globalThis);
