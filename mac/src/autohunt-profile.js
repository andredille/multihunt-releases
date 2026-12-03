'use strict';
// Configuração independente por conta. Perfis antigos são migrados sem perder a caçada escolhida.
(function (root) {
  function normalize(p) {
    p.characters ||= {};
    p.selectedAccounts ||= p.mode === 'party'
      ? [p.leaderId, ...(p.followers || [])].filter(Boolean)
      : [p.leaderId].filter(Boolean);
    p.selectedAccounts = [...new Set(p.selectedAccounts.filter(Boolean))];
    p.accountPlans ||= {};
    for (const id of p.selectedAccounts) {
      const old = p.characters[id] || {};
      const defaults = {
        primary: old.primary || '', alternate: old.alternate || '',
        huntId: p.huntId || null, tier: Number.isInteger(p.tier) ? p.tier : 0,
        altHuntId: p.altHuntId || p.huntId || null,
        altTier: Number.isInteger(p.altTier) ? p.altTier : 0,
        afterStamina: p.afterStamina || 'pause', trainingSkill: p.trainingSkill || 'auto'
      };
      p.accountPlans[id] = { ...defaults, ...(p.accountPlans[id] || {}) };
    }
    if (p.mode === 'party') {
      if (!p.selectedAccounts.includes(p.leaderId)) p.leaderId = p.selectedAccounts[0] || null;
      p.followers = p.selectedAccounts.filter(id => id !== p.leaderId);
    }
    return p;
  }
  function plan(p, id) { return normalize(p).accountPlans[id]; }
  function specs(p) {
    normalize(p);
    if (p.mode === 'solo') return p.selectedAccounts.map(id => {
      const x = plan(p, id);
      return { id: `${p.id}@${id}`, profileId: p.id, ids: [id], leaderId: id,
        huntId: x.huntId, tier: x.tier, altHuntId: x.altHuntId, altTier: x.altTier,
        afterStamina: x.afterStamina, trainingSkill: x.trainingSkill };
    });
    return [{ id: p.id, profileId: p.id,
      ids: [p.leaderId, ...p.followers].filter(Boolean), leaderId: p.leaderId,
      huntId: p.huntId, tier: p.tier,
      altHuntId: p.altHuntId, altTier: p.altTier,
      afterStamina: p.afterStamina, trainingSkill: p.trainingSkill,
      accountPlans: p.accountPlans }];
  }
  const api = { normalize, plan, specs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AutoHuntProfile = api;
})(typeof window !== 'undefined' ? window : globalThis);
