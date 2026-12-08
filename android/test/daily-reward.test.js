'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const command = require('../app/src/main/assets/tools/shared/autohunt-page.js');

function rewardScreen(vocation, weapon) {
  const clicked = [];
  const node = (text, tag = 'div', children = [], onClick = null) => {
    const el = { textContent: text, tag, children, parentElement: null, hidden: false, disabled: false,
      getAttribute: () => null, contains(other) { return children.some(c => c === other || c.contains(other)); },
      querySelectorAll(selector) {
        const all = children.flatMap(c => [c, ...c.querySelectorAll('*')]);
        if (selector === '*') return all;
        if (selector === '.daily-reward-card') return [];
        if (selector === 'button') return all.filter(c => c.tag === 'button');
        return all.filter(c => c.tag === 'button');
      },
      click() { if (onClick) onClick(); else this.parentElement?.click(); } };
    children.forEach(c => { c.parentElement = el; });
    return el;
  };
  const names = ['rod', 'wand', 'sword', 'axe', 'club', 'bow', 'shield'];
  const cards = names.map(name => node(`training ${name} sua vocação`, 'div',
    [node(`training ${name}`, 'span'), node('sua vocação', 'span')], () => { clicked.push(name); claim.disabled = false; }));
  const claim = node('🎁 Pegar a recompensa', 'button', [], () => clicked.push('claim'));
  claim.disabled = true;
  const dialog = node('Recompensa diária ' + names.map(x => `training ${x}`).join(' '), 'dialog', [...cards, claim]);
  const root = { __huntera: { state: { inventory: () => ({ equipment: { weapon } }), playerStats: () => ({ vocation }) } },
    document: { querySelectorAll: () => [dialog] } };
  return { root, clicked };
}

for (const [vocation, weapon, expected] of [
  ['Master Sorcerer', null, 'wand'], ['Elder Druid', null, 'rod'],
  ['Royal Paladin', null, 'bow'], ['Elite Knight', { kind: 'axe' }, 'axe'],
  ['Knight', { kind: 'sword' }, 'sword'], ['Knight', { category: 'club' }, 'club']
]) {
  test(`${vocation} recebe training ${expected} em cartão sem radio`, () => {
    const { root, clicked } = rewardScreen(vocation, weapon);
    assert.equal(command({ type: 'daily-reward' }, root).sent, 'recommended');
    assert.equal(command({ type: 'daily-reward' }, root).sent, 'claim');
    assert.deepEqual(clicked, [expected, 'claim']);
  });
}

test('Knight sem arma identificada não escolhe recompensa', () => {
  const { root, clicked } = rewardScreen('Knight', { name: 'arma sem categoria' });
  const result = command({ type: 'daily-reward' }, root);
  assert.equal(result.sent, undefined);
  assert.match(result.reason, /Arma equipada não identificada/);
  assert.deepEqual(clicked, []);
});
