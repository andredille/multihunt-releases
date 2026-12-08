'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createParty = require('../app/src/main/assets/tools/shared/autohunt-party.js');
const page = require('../app/src/main/assets/tools/shared/autohunt-page.js');

test('forma party com quatro contas, seguindo a ordem e aceitando o rateio antes da hunt', async () => {
  let time = 1_000_000, active = 'leader';
  const names = ['Leader', 'One', 'Two', 'Three'];
  const members = [{ id: 1, name: 'Leader' }];
  const acceptedCosts = new Set(), actions = [], stopped = [];
  const party = () => ({ leaderId: 1, members: members.slice(),
    sharedCosts: acceptedCosts.size === 3 });
  const statuses = names.map((character, index) => ({ ok: true, character, playerId: index + 1,
    party: index ? null : party(), partyInvite: null, partyCostsOffer: null }));
  const r = { leaderId: 'leader', followers: ['one', 'two', 'three'], following: new Set(),
    inviteAt: new Map(), inviteTries: new Map() };
  const ids = ['leader', 'one', 'two', 'three'];
  const coordinator = createParty({ now: () => time, activeId: () => active,
    focus: id => { active = id; actions.push(['focus', id]); },
    say() {}, stop: (_r, reason) => stopped.push(reason),
    game: async (id, command) => {
      actions.push([command.type, id]);
      const index = ids.indexOf(id);
      if (command.type === 'party-invite') {
        statuses[names.indexOf(command.name)].partyInvite = { fromName: 'Leader' };
      } else if (command.type === 'party-accept') {
        statuses[index].partyInvite = null;
        members.push({ id: index + 1, name: names[index] });
        statuses[index].party = party();
      } else if (command.type === 'party-costs-offer') {
        for (const follower of statuses.slice(1))
          follower.partyCostsOffer = { kind: 'on', fromName: 'Leader' };
      } else if (command.type === 'party-costs-accept') {
        acceptedCosts.add(id);
        statuses[index].partyCostsOffer = null;
      }
      return { ok: true, sent: true };
    } });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    statuses[0].party = party();
    for (const follower of statuses.slice(1)) if (follower.party) follower.party = party();
    ready = await coordinator.prepare(r, statuses);
    time += 1000;
  }
  assert.equal(ready, true);
  assert.equal(active, 'leader');
  assert.deepEqual(stopped, []);
  assert.deepEqual(actions.filter(([action]) => action !== 'focus'), [
    ['party-invite', 'leader'], ['party-accept', 'one'], ['party-follow-leader', 'one'],
    ['party-invite', 'leader'], ['party-accept', 'two'], ['party-follow-leader', 'two'],
    ['party-invite', 'leader'], ['party-accept', 'three'], ['party-follow-leader', 'three'],
    ['party-costs-offer', 'leader'], ['party-costs-accept', 'one'],
    ['party-costs-accept', 'two'], ['party-costs-accept', 'three']
  ]);
});

test('convite sem resposta é repetido sem desligar o Auto Hunt', async () => {
  let time = 1_000_000, active = 'leader';
  const actions = [], stopped = [];
  const r = { leaderId: 'leader', followers: ['one'], following: new Set(),
    inviteAt: new Map(), inviteTries: new Map() };
  const statuses = [{ character: 'Leader', playerId: 1, party: null },
    { character: 'One', playerId: 2, party: null, partyInvite: null }];
  const coordinator = createParty({ now: () => time, activeId: () => active,
    focus: id => { active = id; }, say() {}, stop: (_r, reason) => stopped.push(reason),
    game: async (id, command) => { actions.push([command.type, id]); return { ok: true }; } });
  for (let i = 0; i < 150; i++) { await coordinator.prepare(r, statuses); time += 1000; }
  assert.ok(actions.filter(([action]) => action === 'party-invite').length >= 4);
  assert.deepEqual(stopped, []);
});

test('comandos de convite e rateio conferem o líder e a proposta do jogo', () => {
  const sent = [], members = [{ id: 1, name: 'Leader' }, { id: 2, name: 'One' }];
  const state = {
    myPlayerId: () => 2, creature: () => ({ name: 'One' }), playerStats: () => ({}),
    party: () => ({ leaderId: 1, members, sharedCosts: false }),
    partyCostsOffer: () => ({ kind: 'on', fromName: 'Leader' }),
    respondToPartyCosts: answer => sent.push(['accept-costs', answer])
  };
  const root = { __huntera: { ready: true, state } };
  assert.equal(page({ type: 'party-costs-accept', leaderName: 'Other' }, root).ok, false);
  assert.equal(page({ type: 'party-costs-accept', leaderName: 'Leader' }, root).sent, true);
  state.myPlayerId = () => 1;
  state.creature = () => ({ name: 'Leader' });
  state.offerPartyCosts = () => sent.push(['offer-costs']);
  assert.equal(page({ type: 'party-costs-offer' }, root).sent, true);
  state.partyInviteConfirm = () => ({ targetName: 'One' });
  state.resolvePartyInviteConfirm = answer => sent.push(['confirm-invite', answer]);
  assert.equal(page({ type: 'party-invite-confirm', name: 'Other' }, root).ok, false);
  assert.equal(page({ type: 'party-invite-confirm', name: 'One' }, root).sent, true);
  assert.deepEqual(sent, [['accept-costs', true], ['offer-costs'], ['confirm-invite', true]]);
});
