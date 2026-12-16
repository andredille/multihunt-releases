'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createEngine = require('../src/autohunt-engine.js');

const hunting = { logged: true, name: 'Tester', health: 100, staminaMs: 8 * 3600000,
  hunt: { id: 'test-hunt' }, staminaDraining: true, huntSessionRemainingMs: 3 * 3600000 };
const outside = { ...hunting, hunt: null, staminaDraining: false, huntSessionRemainingMs: null };

test('saída antecipada aguarda 10 segundos e depois retoma', () => {
  const engine = createEngine({ huntId: 'test-hunt' }); engine.start();
  engine.tick(hunting, 1000);
  assert.match(engine.tick(outside, 2000), /Saída antecipada/);
  assert.equal(engine.pendingExit.remainingMs, 3 * 3600000);
  assert.equal(engine.tick(outside, 12000), 'Pronto para reiniciar');
});

test('volta do jogo durante a confirmação cancela a saída', () => {
  const engine = createEngine({ huntId: 'test-hunt' }); engine.start();
  engine.tick(hunting, 1000); engine.tick(outside, 2000);
  assert.equal(engine.tick(hunting, 3000), 'Caçando');
  assert.equal(engine.pendingExit, null);
});
