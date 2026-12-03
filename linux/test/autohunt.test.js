'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const create = require('../src/autohunt-engine.js');

const hunt = { id: 'amazon-hunt', name: 'Amazon Camp', tier: 2, partySize: 1 };
const active = (remaining = 5000, overrides = {}) => ({
  logged: true, name: 'Diagnostic character', health: 470, dead: false,
  staminaMs: 8 * 3600000, staminaDraining: true,
  hunt: { id: hunt.id }, huntInfo: { ...hunt }, huntSessionRemainingMs: remaining,
  ...overrides
});
const idle = (overrides = {}) => ({
  logged: true, name: 'Diagnostic character', health: 470, dead: false,
  staminaMs: 8 * 3600000, staminaDraining: false,
  hunt: null, huntInfo: null, huntSessionRemainingMs: null,
  ...overrides
});

test('fim natural prepara reinício', () => {
  const engine = create(); engine.start();
  assert.equal(engine.tick(active(5000), 1000), 'Caçando');
  assert.equal(engine.tick(idle(), 6000), 'Aguardando motivo do fim da caçada');
  assert.equal(engine.tick(idle(), 20999), 'Aguardando motivo do fim da caçada');
  assert.equal(engine.tick(idle(), 21000), 'Aguardando reinício');
  assert.equal(engine.tick(idle(), 31000), 'Pronto para reiniciar');
  assert.equal(engine.restartDue, true);
  assert.equal(engine.acknowledgeRestart(), true);
  assert.equal(engine.state, 'Aguardando entrada');
});

test('saída antecipada pausa e não indica reinício', () => {
  const engine = create(); engine.start();
  assert.equal(engine.tick(active(14398936), 1000), 'Caçando');
  assert.equal(engine.tick(idle(), 6000), 'Pausado: saída antecipada');
  assert.equal(engine.tick(idle(), 20000), 'Pausado: saída antecipada');
  assert.equal(engine.enabled, false);
});

test('stamina baixa espera recuperação após o fim da caçada', () => {
  const engine = create(); engine.start();
  assert.match(engine.tick(active(0, { staminaMs: 60 * 60000 }), 1000), /limite de stamina/i);
  assert.equal(engine.tick(idle({ staminaMs: 60 * 60000 }), 6000), 'Aguardando motivo do fim da caçada');
  assert.equal(engine.tick(idle({ staminaMs: 60 * 60000 }), 21000), 'Descansando');
  assert.equal(engine.tick(idle({ staminaMs: 720 * 60000 }), 22000), 'Aguardando reinício');
});

test('morte, desconexão e troca de personagem pausam', () => {
  for (const [snapshot, expected] of [
    [active(5000, { dead: true }), 'Pausado: morte'],
    [active(5000, { logged: false }), 'Pausado: desconexão']
  ]) { const engine = create(); engine.start(); assert.equal(engine.tick(snapshot), expected); }
  const engine = create(); engine.start(); engine.tick(active());
  assert.equal(engine.tick(idle({ name: 'Another character' })), 'Pausado: personagem alterado ou desconhecido');
});

test('party ou tier diferente impedem indicação de reinício', () => {
  for (const info of [{ ...hunt, partySize: 2 }, { ...hunt, tier: 1 }]) {
    const engine = create({ tier: 2 }); engine.start();
    assert.equal(engine.tick(active(5000, { huntInfo: info }), 1000), 'Pausado: caçada, tier ou party diferente');
    assert.equal(engine.tick(idle(), 6000), 'Pausado: caçada, tier ou party diferente');
  }
});

test('tier indisponível após reconexão não interrompe caçada escolhida', () => {
  const engine = create({ huntId: 'amazon-hunt', tier: 2, partySize: 2 }); engine.start();
  assert.equal(engine.tick(active(null, { huntInfo: { ...hunt, tier: null, partySize: 2 },
    huntSessionRemainingMs: null }), 1000), 'Caçando');
});

test('líder em party reconhece fim natural e prepara nova caçada', () => {
  const engine = create({ huntId: 'amazon-hunt', tier: 2, partySize: 2 }); engine.start();
  assert.equal(engine.tick(active(5000, { huntInfo: { ...hunt, partySize: 2 } }), 1000), 'Caçando');
  assert.equal(engine.tick(idle(), 6000), 'Aguardando motivo do fim da caçada');
  assert.equal(engine.tick(idle(), 21000), 'Aguardando reinício');
  assert.equal(engine.tick(idle(), 31000), 'Pronto para reiniciar');
});

test('relatório de sessão de 4 h reinicia Free mesmo sem último contador', () => {
  const engine = create(); engine.start();
  engine.tick(active(null, { huntSessionRemainingMs: null }), 1000);
  const report = { huntId: hunt.id, reason: null, durationMs: 4 * 3600000 - 1000, endedAt: 5000 };
  assert.equal(engine.tick(idle({ premium: false, huntReport: report }), 6000), 'Aguardando reinício');
  assert.equal(engine.tick(idle({ premium: false, huntReport: report }), 16000), 'Pronto para reiniciar');
});

test('saída manual não reinicia mesmo perto do limite', () => {
  const engine = create(); engine.start();
  engine.tick(active(1000), 1000);
  const report = { huntId: hunt.id, reason: 'left', durationMs: 4 * 3600000, endedAt: 5000 };
  assert.equal(engine.tick(idle({ huntReport: report }), 6000), 'Pausado: caçada encerrada sem término natural');
});

test('saída natural reinicia quando a janela minimizada atrasa a leitura final', () => {
  const engine = create(); engine.start();
  assert.equal(engine.tick(active(75000), 1000), 'Caçando');
  assert.equal(engine.tick(idle(), 81000), 'Aguardando motivo do fim da caçada');
  assert.equal(engine.tick(idle(), 96000), 'Aguardando reinício');
  assert.equal(engine.tick(idle(), 106000), 'Pronto para reiniciar');
});

test('party sem contador permanece caçando e reinicia após relatório de fim da sessão', () => {
  const engine = create({ huntId: 'amazon-hunt', tier: 2, partySize: 2 }); engine.start();
  const partyHunt = active(null, { huntInfo: { ...hunt, partySize: 2 },
    huntSessionRemainingMs: null });
  assert.equal(engine.tick(partyHunt, 1000), 'Caçando');
  assert.equal(engine.tick(partyHunt, 5000), 'Caçando');
  assert.equal(engine.tick(idle(), 6000), 'Aguardando motivo do fim da caçada');
  const ended = idle({ huntReport: { huntId: 'amazon-hunt', reason: 'session',
    endedAt: new Date(7000).toISOString() } });
  assert.equal(engine.tick(ended, 8000), 'Aguardando reinício');
  assert.equal(engine.tick(ended, 18000), 'Pronto para reiniciar');
});

test('relatório de saída manual não reinicia party sem contador', () => {
  const engine = create({ huntId: 'amazon-hunt', tier: 2, partySize: 2 }); engine.start();
  engine.tick(active(null, { huntInfo: { ...hunt, partySize: 2 },
    huntSessionRemainingMs: null }), 1000);
  const left = idle({ huntReport: { huntId: 'amazon-hunt', reason: 'left',
    endedAt: new Date(7000).toISOString() } });
  assert.equal(engine.tick(left, 8000), 'Pausado: caçada encerrada sem término natural');
  assert.equal(engine.enabled, false);
});

test('relatório antigo não confirma o fim da caçada atual', () => {
  const engine = create({ huntId: 'amazon-hunt', tier: 2, partySize: 2 }); engine.start();
  const oldReport = { huntId: 'amazon-hunt', reason: 'session', endedAt: 123456 };
  engine.tick(active(null, { huntInfo: { ...hunt, partySize: 2 },
    huntSessionRemainingMs: null, huntReport: oldReport }), 1000);
  assert.equal(engine.tick(idle({ huntReport: oldReport }), 6000), 'Aguardando motivo do fim da caçada');
  const current = { huntId: 'amazon-hunt', reason: 'session', endedAt: 123457 };
  assert.equal(engine.tick(idle({ huntReport: current }), 8000), 'Aguardando reinício');
});

const logPath = process.env.MULTIHUNT_DIAGNOSTIC_LOG;
if (logPath) test('replay do diagnóstico real pausa após saída antecipada', () => {
  const rows = JSON.parse(fs.readFileSync(logPath, 'utf8')).rows;
  assert.ok(rows.length > 0, 'log vazio');
  const engine = create(); engine.start();
  const states = rows.map(row => engine.tick({
    logged: row.logged, name: 'Diagnostic character', health: row.health,
    dead: row.dead, staminaMs: row.staminaMs, staminaDraining: row.draining,
    hunt: row.hunt ? { id: row.hunt.id } : null,
    huntInfo: row.hunt ? { ...row.hunt, partySize: row.hunt.partySize ?? 1 } : null,
    huntSessionRemainingMs: row.remainingMs
  }, Date.parse(row.at)));
  assert.ok(states.includes('Caçando'), 'caçada ativa não capturada');
  assert.ok(states.includes('Pausado: saída antecipada'), 'saída antecipada não capturada');
  assert.ok(!states.includes('Pronto para reiniciar'));
  assert.equal(engine.enabled, false);
});
