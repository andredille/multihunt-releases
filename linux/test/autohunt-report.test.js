'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('../src/autohunt-report.js');

const sample = (overrides = {}) => ({ logged: true, name: 'Hero', level: 100,
  experience: 100, experienceNeeded: 1000, skills: { axe: 50 }, magicLevel: 10,
  staminaMs: 12 * 3600000, staminaDraining: false, hunt: null,
  analyzer: null, dead: false, ...overrides });

test('separa tempo do Auto Hunt, sessão de 4 h e stamina de 12 h', () => {
  const report = create(1000);
  report.record('a', sample(), 1000);
  report.record('a', sample({ hunt: { id: 'hunt', name: 'Hunt' }, staminaDraining: true,
    staminaMs: 11 * 3600000, huntSessionRemainingMs: 3 * 3600000 }), 2000);
  const view = report.view(12000), p = view.people[0];
  assert.equal(view.elapsedMs, 11000);
  assert.equal(p.sessionElapsedMs, 3600000 + 10000);
  assert.equal(p.staminaMs, 11 * 3600000);
  assert.equal(p.sessionCount, 1);
  assert.equal(p.sessionLimitMs, 4 * 3600000);
});

test('conta Premium mostra limite de 12 h e calcula o contador da sessão', () => {
  const report = create(1000);
  report.record('a', sample({ hunt: { id: 'hunt', name: 'Hunt' }, staminaDraining: true,
    huntSessionRemainingMs: 11 * 3600000 }), 2000);
  report.setMembership('a', true);
  report.record('a', sample({ hunt: { id: 'hunt', name: 'Hunt' }, staminaDraining: true,
    huntSessionRemainingMs: 11 * 3600000 }), 3000);
  const p = report.view(3000).people[0];
  assert.equal(p.sessionLimitMs, 12 * 3600000);
  assert.equal(p.sessionElapsedMs, 3600000);
});

test('registra XP, nível, skill e morte; loot exige aumento no inventário', () => {
  const report = create(1000);
  report.record('a', sample(), 1000);
  const hunting = { hunt: { id: 'hunt', name: 'Hunt' }, staminaDraining: true,
    analyzer: { startedAt: 2000, durationMs: 1000, lootValue: 500, waste: 100,
      loot: [{ id: 1, n: 'Loot', c: 2, v: 500 }] } };
  report.record('a', sample({ ...hunting, level: 101, experience: 50,
    skills: { axe: 51 }, magicLevel: 11 }), 3000);
  report.recordInventory('a', { items: [] });
  report.record('a', sample({ ...hunting, level: 101, experience: 40,
    skills: { axe: 51 }, magicLevel: 11, dead: true }), 5000);
  report.recordInventory('a', { items: [{ id: 1, name: 'Loot', count: 1 }] });
  const p = report.view(5000).people[0];
  assert.equal(p.xpGained, 950);
  assert.equal(p.xpLost, 10);
  assert.equal(p.levelsGained, 1);
  assert.equal(p.skills.axe, 1);
  assert.equal(p.skills.magic, 1);
  assert.equal(p.deaths, 1);
  assert.equal(p.loot[0].count, 1);
  assert.equal(p.lootValue, 250);
  assert.equal(p.waste, 100);
  report.finish('a', { endedAt: 9000, durationMs: 6000, experience: 500, kills: 10,
    lootValue: 750, waste: 120, loot: [{ id: 1, n: 'Loot', c: 3, v: 750 }] });
  const final = report.view(9000).people[0];
  assert.equal(final.huntXp, 500);
  assert.equal(final.kills, 10);
  assert.equal(final.lootValue, 250);
  assert.equal(final.waste, 120);
  assert.equal(final.loot[0].count, 1);
  report.setRoutes('a', [{ id: 1, route: 'depot' }, { id: 2, route: 'sell' }]);
  assert.deepEqual(report.view(5000).people[0].routes, { sell: 1, depot: 1, guild: 0 });
});

test('relatório final fecha XP e abates sem transformar drops em coleta', () => {
  const report = create(1000);
  report.record('a', sample(), 1000);
  report.finish('a', { endedAt: 9000, durationMs: 8000, experience: 1200,
    kills: 8, lootValue: 400, waste: 50, loot: [{ id: 7, n: 'Moeda', c: 4, v: 400 }] });
  const p = report.view(9000).people[0];
  assert.equal(p.huntXp, 1200);
  assert.deepEqual(p.loot, []);
  assert.equal(p.lootValue, 0);
  assert.equal(p.sessionElapsedMs, 8000);
});

test('drop não coletado fica fora e mover entre mochila e bolsa não duplica', () => {
  const report = create(1000);
  const hunting = sample({ hunt: { id: 'hunt', name: 'Hunt' }, staminaDraining: true,
    analyzer: { startedAt: 2000, lootValue: 500, loot: [{ id: 1, n: 'Loot', c: 5, v: 500 }] } });
  report.record('a', hunting, 2000);
  report.recordInventory('a', { items: [{ id: 1, name: 'Loot', count: 2 }] });
  report.record('a', sample({ ...hunting, analyzer: { startedAt: 2000, lootValue: 1000,
    loot: [{ id: 1, n: 'Loot', c: 10, v: 1000 }] } }), 3000);
  report.recordInventory('a', { items: [{ id: 1, name: 'Loot', count: 2 }] });
  assert.deepEqual(report.view(3000).people[0].loot, []);
  report.recordInventory('a', { items: [{ id: 1, name: 'Loot', count: 1 }, { id: 1, name: 'Loot', count: 2 }] });
  assert.equal(report.view(4000).people[0].loot[0].count, 1);
  report.recordInventory('a', { items: [{ id: 1, name: 'Loot', count: 3 }] });
  assert.equal(report.view(5000).people[0].loot[0].count, 1);
  report.finish('a', { endedAt: 6000, lootValue: 1200,
    loot: [{ id: 1, n: 'Loot', c: 12, v: 1200 }] });
  assert.equal(report.view(6000).people[0].loot[0].count, 1);
  assert.equal(report.view(6000).people[0].lootValue, 100);
});
