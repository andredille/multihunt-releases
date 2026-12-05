'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCacheMaintenance, LIMIT_BYTES, CHECK_EVERY_MS } = require('../src/cache-maintenance');

test('limpa só cache HTTP acima do limite e preserva os dados da conta', async () => {
  let time = 0;
  const calls = [];
  const sessions = new Map([
    ['persist:acc-one', { getCacheSize: async () => LIMIT_BYTES + 1, clearCache: async () => calls.push('one') }],
    ['persist:acc-two', { getCacheSize: async () => LIMIT_BYTES - 1, clearCache: async () => calls.push('two') }]
  ]);
  const manager = createCacheMaintenance({ accounts: () => [{id:'one'}, {id:'two'}],
    sessionFor: id => sessions.get(id), isActive: () => true, now: () => time });
  assert.equal((await manager.tick()).cleared, true);
  assert.equal((await manager.tick()).cleared, false);
  assert.deepEqual(calls, ['one']);
  assert.equal(await manager.tick(), null);
  time = CHECK_EVERY_MS;
  assert.equal((await manager.tick()).cleared, false);
  assert.equal((await manager.tick()).cleared, true);
  assert.deepEqual(calls, ['one', 'one']);
});

test('não cria sessão de conta pausada nem limpa sessão sem webview', async () => {
  let opened = 0;
  const manager = createCacheMaintenance({ accounts: () => [{id:'paused',suspended:true},{id:'active'}],
    sessionFor: () => { opened++; return {}; }, isActive: () => false, now: () => 0 });
  assert.equal(await manager.tick(), null);
  assert.equal(opened, 1);
});
