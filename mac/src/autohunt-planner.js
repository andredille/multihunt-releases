'use strict';
// Decisões puras: não acessa DOM, rede nem estado do jogo.
(function (root) {
  const slug = (name, rune = false) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + (rune ? '-rune' : '');
  const target = monster => Math.max(2500, Number(monster.req) || 2500);
  function chooseBestiaryHunt(queue, catalog, progress, currentId = null) {
    const ordered = queue.map(id => catalog.find(h => h.id === id)).filter(Boolean);
    if (!ordered.length) return { error: 'Selecione ao menos uma caçada de bestiário' };
    const remaining = hunt => {
      if (!hunt.monsters?.length || hunt.monsters.some(m => !m.id)) return null;
      return progress.flatMap(person => hunt.monsters.flatMap(monster => {
        const kills = Number(person.kills?.[monster.id] || 0), need = target(monster);
        return kills < need ? [{ character: person.character, monster: monster.name, kills, target: need, left: need - kills }] : [];
      }));
    };
    const valid = ordered.map(hunt => ({ hunt, left: remaining(hunt) }));
    if (valid.some(x => x.left === null)) return { error: 'O catálogo não identificou todos os monstros das caçadas escolhidas' };
    const current = valid.find(x => x.hunt.id === currentId);
    if (current?.left.length) return { hunt: current.hunt, left: current.left, changed: false };
    const next = valid.find(x => x.left.length);
    return next ? { hunt: next.hunt, left: next.left, changed: next.hunt.id !== currentId } : { complete: true, left: [] };
  }
  function planAttacks(slots, db, scores, profile) {
    const attacks = (db?.ataque || []).map(x => ({ ...x, id: slug(x.nome), kind: 'spell' }));
    const runes = (db?.runas || []).map(x => ({ ...x, id: slug(x.nome, true), kind: 'rune' }));
    const all = [...attacks, ...runes], byKey = new Map(all.map(x => [`${x.kind}:${x.id}`, x]));
    const known = new Set(profile.knownSpells || []), availableRunes = new Set(profile.availableRunes || []);
    const used = new Set(slots.filter(Boolean).map(s => s.spellId ? `spell:${s.spellId}` : s.runeId ? `rune:${s.runeId}` : '').filter(Boolean));
    const changes = [], eligible = [];
    for (let slot = 6; slot < slots.length; slot++) {
      const rule = slots[slot]; if (!rule || rule.enabled === false) continue;
      const kind = rule.spellId ? 'spell' : rule.runeId ? 'rune' : null;
      const id = kind === 'spell' ? rule.spellId : rule?.runeId;
      const old = byKey.get(`${kind}:${id}`);
      if (!old) continue; // cura, defesa, suporte, item ou ação desconhecida
      eligible.push(slot);
      used.delete(`${kind}:${id}`);
      const choices = (kind === 'spell' ? attacks : runes).filter(x =>
        x.alvo === old.alvo && String(x.voc || '').includes(profile.vocation) &&
        Number(x.nivel || 0) <= profile.level && Number(x.ml || 0) <= profile.magicLevel &&
        (kind === 'spell' ? known.has(x.id) : availableRunes.has(x.id)) &&
        !used.has(`${kind}:${x.id}`));
      choices.sort((a,b) => (scores[b.el] ?? 100) - (scores[a.el] ?? 100) || Number(b.nivel || 0) - Number(a.nivel || 0));
      const best = choices[0], improvement = best ? (scores[best.el] ?? 100) - (scores[old.el] ?? 100) : 0;
      if (best && best.id !== id && improvement >= 5) {
        changes.push({ slot, kind, from: id, to: best.id, element: best.el, improvement });
        used.add(`${kind}:${best.id}`);
      } else used.add(`${kind}:${id}`);
    }
    return { changes, eligible };
  }
  const api = { chooseBestiaryHunt, planAttacks, slug };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AutoHuntPlanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
