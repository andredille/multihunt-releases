'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/autohunt-profile.js');

test('perfil antigo mantém caçada e personagem na migração', () => {
  const p = { id: 'p', mode: 'solo', leaderId: 'a', huntId: 'bonelord-hunt', tier: 1,
    characters: { a: { primary: 'Hero', alternate: 'Hero Two' } }, afterStamina: 'rotate' };
  const [run] = config.specs(p);
  assert.deepEqual(p.selectedAccounts, ['a']);
  assert.equal(config.plan(p, 'a').primary, 'Hero');
  assert.equal(config.plan(p, 'a').alternate, 'Hero Two');
  assert.equal(run.huntId, 'bonelord-hunt');
  assert.equal(run.afterStamina, 'rotate');
});

test('contas solo geram caçadas independentes', () => {
  const p = { id: 'p', mode: 'solo', selectedAccounts: ['a', 'b'], accountPlans: {
    a: { primary: 'Knight', huntId: 'h1', tier: 0, afterStamina: 'train', trainingSkill: 'axe' },
    b: { primary: 'Mage', huntId: 'h2', tier: 2, afterStamina: 'rotate', alternate: 'Mage Two', altHuntId: 'h3', altTier: 1 }
  } };
  const runs = config.specs(p);
  assert.equal(runs.length, 2);
  assert.deepEqual(runs.map(r => [r.id, r.huntId, r.tier]), [['p@a', 'h1', 0], ['p@b', 'h2', 2]]);
  assert.equal(runs[0].trainingSkill, 'axe');
  assert.equal(runs[1].altHuntId, 'h3');
});

test('party mantém líder e seguidores escolhidos', () => {
  const p = { id: 'party', mode: 'party', leaderId: 'b', selectedAccounts: ['a', 'b', 'c'], huntId: 'h1', tier: 1 };
  const [run] = config.specs(p);
  assert.deepEqual(run.ids, ['b', 'a', 'c']);
  assert.deepEqual(p.followers, ['a', 'c']);
});
