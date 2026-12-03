'use strict';
// Resumo local do Auto Hunt. Registra apenas diferenças confirmadas pelas leituras do jogo.
(function (root) {
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const active = s => !!s?.hunt && s.staminaDraining === true;
  function create(startedAt = Date.now()) {
    const people = new Map(), events = [];
    let endedAt = null;
    function event(id, text, kind = 'info', at = Date.now()) {
      events.push({ id, text, kind, at });
      if (events.length > 150) events.shift();
    }
    function person(id, s, now) {
      let p = people.get(id);
      if (!p) {
        p = { id, name: s.name, startedAt: now, lastAt: now, activeMs: 0,
          sessionStartedAt: null, sessionElapsedMs: 0, sessionLimitMs: 4 * 3600000, sessionCount: 0,
          staminaMs: s.staminaMs ?? null, level: s.level ?? null,
          xpGained: 0, xpLost: 0, levelsGained: 0, levelsLost: 0,
          skills: {}, loot: {}, unitValues: {}, inventory: null, inventoryReads: 0, inventoryTypes: 0,
          waste: 0, huntXp: 0, kills: 0, deaths: 0,
          routes: { sell: 0, depot: 0, guild: 0 },
          last: null, analyzerKey: null, analyzer: null, hunting: false };
        people.set(id, p);
        event(id, `${s.name}: acompanhamento iniciado`, 'start', now);
      }
      return p;
    }
    function record(id, s, now = Date.now()) {
      if (!s?.logged || !s.name) return;
      const p = person(id, s, now), hunting = active(s), previous = p.last;
      if (typeof s.premium === 'boolean') p.sessionLimitMs = (s.premium ? 12 : 4) * 3600000;
      if (p.hunting && now > p.lastAt) p.activeMs += Math.min(now - p.lastAt, 30000);
      if (hunting && !p.hunting) {
        p.sessionCount++;
        const started = Number(s.analyzer?.startedAt);
        p.sessionStartedAt = finite(started) && started > now - p.sessionLimitMs && started <= now ? started : now;
        event(id, `${s.name}: entrou em ${s.hunt.name || 'caçada'}`, 'hunt', now);
      } else if (!hunting && p.hunting) {
        event(id, `${s.name}: saiu da caçada`, 'hunt', now);
      }
      p.hunting = hunting;
      if (hunting) {
        p.sessionElapsedMs = finite(s.huntSessionRemainingMs)
          ? Math.max(0, p.sessionLimitMs - s.huntSessionRemainingMs)
          : finite(s.analyzer?.durationMs) ? Math.max(0, s.analyzer.durationMs)
            : Math.max(0, now - p.sessionStartedAt);
      }
      if (finite(s.staminaMs)) p.staminaMs = s.staminaMs;
      if (finite(s.level)) p.level = s.level;
      if (previous && previous.name === s.name) {
        if (finite(s.level) && finite(previous.level) && s.level !== previous.level) {
          const change = s.level - previous.level;
          if (change > 0) { p.levelsGained += change; event(id, `${s.name}: nível ${previous.level} → ${s.level}`, 'level', now); }
          else { p.levelsLost += -change; event(id, `${s.name}: perdeu nível ${previous.level} → ${s.level}`, 'death', now); }
        }
        if (finite(s.experience) && finite(previous.experience)) {
          let delta = null;
          if (s.level === previous.level) delta = s.experience - previous.experience;
          else if (s.level === previous.level + 1 && finite(previous.experienceNeeded))
            delta = previous.experienceNeeded - previous.experience + s.experience;
          if (finite(delta)) {
            if (delta >= 0) p.xpGained += delta;
            else p.xpLost += -delta;
          }
        }
        const currentSkills = { ...(s.skills || {}), magic: s.magicLevel };
        const oldSkills = { ...(previous.skills || {}), magic: previous.magicLevel };
        for (const [key, value] of Object.entries(currentSkills)) {
          if (!finite(value) || !finite(oldSkills[key]) || value === oldSkills[key]) continue;
          const delta = value - oldSkills[key];
          p.skills[key] = (p.skills[key] || 0) + delta;
          event(id, `${s.name}: ${key} ${oldSkills[key]} → ${value}`, 'skill', now);
        }
        if (s.dead && !previous.dead) {
          p.deaths++;
          event(id, `${s.name}: morte registrada${p.xpLost ? ` · ${Math.round(p.xpLost)} XP perdido desde o início` : ''}`, 'death', now);
        }
      }
      const an = s.analyzer;
      if (an && hunting) {
        const key = String(an.startedAt ?? p.sessionStartedAt);
        if (p.analyzerKey !== key) {
          p.analyzerKey = key; p.analyzer = { waste: 0, experience: 0, kills: 0 };
        }
        const prev = p.analyzer;
        updateUnitValues(p, an);
        if (finite(an.waste) && an.waste >= prev.waste) {
          p.waste += an.waste - prev.waste; prev.waste = an.waste;
        }
        if (finite(an.experience) && an.experience >= prev.experience) {
          p.huntXp += an.experience - prev.experience; prev.experience = an.experience;
        }
        if (finite(an.kills) && an.kills >= prev.kills) {
          p.kills += an.kills - prev.kills; prev.kills = an.kills;
        }
      }
      p.last = { name: s.name, level: s.level, experience: s.experience,
        experienceNeeded: s.experienceNeeded, skills: s.skills ? { ...s.skills } : null,
        magicLevel: s.magicLevel, dead: !!s.dead };
      p.lastAt = now;
    }
    function updateUnitValues(p, data) {
      const rows = (data.loot || []).filter(x => x?.id != null && finite(x.v) && finite(Number(x.c)) && Number(x.c) > 0);
      if (!rows.length || !finite(data.lootValue)) return;
      const totalRows = rows.reduce((sum, x) => sum + x.v, 0);
      const unitRows = rows.reduce((sum, x) => sum + x.v * Number(x.c), 0);
      const tolerance = Math.max(1, Math.abs(data.lootValue) * 0.001);
      const aggregate = Math.abs(totalRows - data.lootValue) <= tolerance;
      const perUnit = !aggregate && Math.abs(unitRows - data.lootValue) <= tolerance;
      if (!aggregate && !perUnit) return;
      for (const row of rows) p.unitValues[String(row.id)] = aggregate ? row.v / Number(row.c) : row.v;
    }
    function recordInventory(id, carried) {
      const p = people.get(id);
      if (!p || !Array.isArray(carried?.items)) return;
      const current = new Map();
      for (const item of carried.items) {
        if (item?.id == null || !finite(Number(item.count)) || Number(item.count) < 0) continue;
        const key = String(item.id), old = current.get(key);
        current.set(key, { id: item.id, name: item.name || key,
          count: (old?.count || 0) + Number(item.count) });
      }
      if (p.inventory && p.hunting) for (const [key, item] of current) {
        const delta = item.count - (p.inventory.get(key)?.count || 0);
        if (delta <= 0) continue;
        const row = p.loot[key] || (p.loot[key] = { id: item.id, name: item.name, count: 0 });
        row.count += delta;
      }
      p.inventory = current;
      p.inventoryReads++;
      p.inventoryTypes = current.size;
    }
    function setRoutes(id, dispatch) {
      const p = people.get(id);
      if (!p || !Array.isArray(dispatch)) return;
      const routes = { sell: 0, depot: 0, guild: 0 };
      for (const row of dispatch) if (row && row.route in routes) routes[row.route]++;
      p.routes = routes;
    }
    function setMembership(id, premium) {
      const p = people.get(id);
      if (p && typeof premium === 'boolean') p.sessionLimitMs = (premium ? 12 : 4) * 3600000;
    }
    function finish(id, report) {
      const p = people.get(id);
      if (!p || !report || report.endedAt == null || report.endedAt === p.lastReportAt) return;
      p.lastReportAt = report.endedAt;
      const prev = p.analyzer || { waste: 0, experience: 0, kills: 0 };
      updateUnitValues(p, report);
      for (const [field, target] of [['waste', 'waste'], ['experience', 'huntXp'], ['kills', 'kills']]) {
        if (finite(report[field]) && report[field] > prev[field]) {
          p[target] += report[field] - prev[field]; prev[field] = report[field];
        }
      }
      if (finite(report.durationMs)) p.sessionElapsedMs = Math.max(p.sessionElapsedMs, report.durationMs);
    }
    function view(now = Date.now()) {
      return { startedAt, endedAt, elapsedMs: Math.max(0, (endedAt || now) - startedAt),
        people: [...people.values()].map(p => ({ id: p.id, name: p.name, startedAt: p.startedAt,
          activeMs: p.activeMs + (p.hunting && !endedAt ? Math.min(Math.max(0, now - p.lastAt), 30000) : 0),
          sessionStartedAt: p.sessionStartedAt,
          sessionElapsedMs: p.sessionElapsedMs + (p.hunting && !endedAt ? Math.min(Math.max(0, now - p.lastAt), 30000) : 0),
          sessionLimitMs: p.sessionLimitMs, sessionCount: p.sessionCount, hunting: p.hunting, staminaMs: p.staminaMs,
          level: p.level, xpGained: Math.round(p.xpGained), xpLost: Math.round(p.xpLost),
          levelsGained: p.levelsGained, levelsLost: p.levelsLost, skills: { ...p.skills },
          loot: Object.values(p.loot).sort((a, b) => b.count - a.count),
          inventoryReads: p.inventoryReads, inventoryTypes: p.inventoryTypes,
          lootValue: Object.values(p.loot).every(row => finite(p.unitValues[String(row.id)]))
            ? Math.round(Object.values(p.loot).reduce((sum, row) => sum + row.count * p.unitValues[String(row.id)], 0))
            : null, waste: Math.round(p.waste),
          huntXp: Math.round(p.huntXp), kills: Math.round(p.kills), deaths: p.deaths,
          routes: { ...p.routes } })),
        events: events.slice().reverse() };
    }
    return { record, recordInventory, setRoutes, setMembership, finish, event, view, stop(now = Date.now()) { endedAt = now; } };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = create;
  else root.createAutoHuntReport = create;
})(typeof window !== 'undefined' ? window : globalThis);
