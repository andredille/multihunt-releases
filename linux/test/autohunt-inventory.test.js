'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const collect = require('../src/autohunt-inventory.js');
const createReport = require('../src/autohunt-report.js');

test('leituras da mochila contam somente unidades adquiridas durante a caçada', () => {
  const report = createReport(1000), id = 'conta:Personagem';
  const state = { logged: true, name: 'Personagem', staminaDraining: true,
    hunt: { id: 'hunt', name: 'Hunt' }, staminaMs: 30000000 };
  report.record(id, state, 1000);
  const first = collect({ slots: [{ itemId: 1, name: 'Potion', count: 17, uid: 'a' }],
    satchel: [], equipment: {} });
  assert.equal(first.ok, true);
  report.recordInventory(id, first);
  assert.deepEqual(report.view(1000).people[0].loot, []);
  const second = collect({ slots: [{ itemId: 1, name: 'Potion', count: 21, uid: 'a' }],
    satchel: [], equipment: {} });
  report.recordInventory(id, second);
  assert.deepEqual(report.view(2000).people[0].loot,
    [{ id: 1, name: 'Potion', count: 4 }]);
  assert.equal(report.view(2000).people[0].inventoryReads, 2);
});

test('leitura indisponível não inventa loot', () => {
  assert.equal(collect(null).ok, false);
  assert.equal(collect({ slots: [], satchel: null }).ok, false);
});
