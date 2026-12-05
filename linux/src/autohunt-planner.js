'use strict';
// Decisões puras: não acessa DOM, rede nem estado do jogo.
(function (root) {
  const slug = (name, rune = false) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + (rune ? '-rune' : '');
  function phaseTarget(monster, kills, stages = 0) {
    const base = Number(monster.req);
    if (!Number.isFinite(base) || base <= 0) return null;
    const count = Math.max(0, Math.floor(Number(kills) || 0));
    const unlocked = Math.max(0, Math.floor(Number(stages) || 0));
    // O jogo mostra a fase seguinte quando já passou do primeiro limite.
    // No limite exato, a fase anterior acabou e pode ser trocada.
    let phase = count <= base ? 0 : Math.max(1, unlocked + 1);
    let end = base * (2 ** (phase + 1) - 1);
    while (count > end && Number.isFinite(end)) {
      phase++;
      end = base * (2 ** (phase + 1) - 1);
    }
    return Number.isFinite(end) ? { phase, target: end } : null;
  }
  function chooseBestiaryHunt(queue, catalog, progress, currentId = null, targets = new Map()) {
    const ordered = queue.map(id => catalog.find(h => h.id === id)).filter(Boolean);
    if (!ordered.length) return { error: 'Selecione ao menos uma caçada de bestiário' };
    const remaining = hunt => {
      if (!hunt.monsters?.length || hunt.monsters.some(m => !m.id)) return null;
      const left = [];
      for (const person of progress) for (const monster of hunt.monsters) {
        const kills = Number(person.kills?.[monster.id] || 0);
        const key = JSON.stringify([hunt.id, person.character, monster.id]);
        let goal = targets.get(key);
        if (!goal) {
          goal = phaseTarget(monster, kills, person.stages?.[monster.id]);
          if (!goal) return null;
          targets.set(key, goal);
        }
        if (kills < goal.target) left.push({ character: person.character, monster: monster.name,
          kills, target: goal.target, phase: goal.phase + 1, left: goal.target - kills });
      }
      return left;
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
  const api = { chooseBestiaryHunt, phaseTarget, planAttacks, slug };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AutoHuntPlanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
