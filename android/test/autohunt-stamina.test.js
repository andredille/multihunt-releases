'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createEngine = require('../app/src/main/assets/tools/shared/autohunt-engine.js');

const HOUR = 3600000;
const MINUTE = 60000;
function character(staminaMs, inHunt = true, reason = null) {
  return {
    logged: true, name: 'BombeiroCivil', health: 100, staminaMs, premium: false,
    hunt: inHunt ? { id: 'free-hunt' } : null,
    staminaDraining: inHunt,
    huntSessionRemainingMs: inHunt ? 1000 : null,
    huntReport: reason ? { huntId: 'free-hunt', endedAt: 1, reason } : null,
  };
}

test('fim de sessão grátis reinicia a mesma caçada se restarem mais de 30 minutos', () => {
  const engine = createEngine({ huntId: 'free-hunt' });
  engine.start();
  assert.equal(engine.tick(character(4 * HOUR), 0), 'Caçando');
  assert.equal(engine.tick(character(4 * HOUR, false, 'session'), 2000), 'Aguardando reinício');
  assert.equal(engine.tick(character(4 * HOUR, false, 'session'), 12000), 'Pronto para reiniciar');
  assert.equal(engine.restartDue, true);
});

test('treino só começa abaixo de 30 minutos e a caçada volta quando a stamina recupera', () => {
  const engine = createEngine({ huntId: 'free-hunt' });
  engine.start();
  assert.equal(engine.settings.minimum, 30);
  assert.equal(engine.tick(character(20 * MINUTE), 0), 'Caçando · limite de stamina atingido');
  assert.equal(engine.tick(character(20 * MINUTE, false, 'stamina'), 2000), 'Descansando');
  assert.equal(engine.tick(character(30 * MINUTE, false, 'stamina'), 3000), 'Aguardando reinício');
  assert.equal(engine.tick(character(30 * MINUTE, false, 'stamina'), 13000), 'Pronto para reiniciar');
});

test('saída antecipada abre confirmação e retoma após 10 segundos', () => {
  const engine = createEngine({ huntId: 'free-hunt' });
  engine.start();
  const hunting = { ...character(4 * HOUR), huntSessionRemainingMs: 3 * HOUR };
  engine.tick(hunting, 1000);
  assert.match(engine.tick(character(4 * HOUR, false), 2000), /Saída antecipada/);
  assert.equal(engine.pendingExit.remainingMs, 3 * HOUR);
  assert.equal(engine.tick(character(4 * HOUR, false), 12000), 'Pronto para reiniciar');
});
