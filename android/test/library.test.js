'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'tools', 'shared', 'library.js'), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('biblioteca consulta a licença, navega e escapa dados recebidos', async () => {
  const calls = [];
  const ctx = {
    console, Date, Map, Number, String, Object, Array, Math, Promise, Intl,
    window: { api: { lic: { library: async (action, extra) => {
      calls.push([action, extra]);
      if (action === 'search') return { total: 1, categories: ['Rings'], items: [{ id: 3052, name: '<life ring>', category: 'Rings', drops: 2, sell: 1000, buy: 800 }] };
      if (action === 'item') return { paid: true, item: { id: 3052, name: 'life ring', catalog: { category: 'Rings', weight: 0.8 }, attributesFormatted: [{ label: 'Duração', value: '20 min' }], now: { sell: 1000, buy: 800 }, daily: [{ d: '2026-12-01', s: 1000, b: 800 }], hunts: [{ key: 'rat', name: 'Rat Cellars', kills: 50, hits: 1, pct: 2 }], bosses: [], monsters: [] } };
      if (action === 'hunt') return { hunt: { name: 'Rat Cellars', kills: 50, hours: 1, users: 1, mons: [{ name: 'Rat', kills: 50 }], items: [{ id: 3052, name: 'life ring', hits: 1, qty: 1, pct: 2 }] } };
      return { paid: true, total: 0, hunts: [] };
    } } } },
  };
  vm.createContext(ctx);
  vm.runInContext(source + '\nthis.Library = Library;', ctx);
  ctx.Library.open(); await tick();
  assert.equal(calls[0][0], 'search');
  assert.match(ctx.Library.html(), /&lt;life ring&gt;/);
  assert.doesNotMatch(ctx.Library.html(), /<life ring>/);
  ctx.Library.click({ dataset: { lib: 'item', id: '3052' } }); await tick();
  assert.equal(calls[1][0], 'item');
  assert.match(ctx.Library.html(), /Duração/);
  assert.match(ctx.Library.html(), /20 min/);
  ctx.Library.click({ dataset: { lib: 'hunt', key: 'rat' } }); await tick();
  assert.equal(calls[2][0], 'hunt');
  assert.match(ctx.Library.html(), /Rat Cellars/);
});
