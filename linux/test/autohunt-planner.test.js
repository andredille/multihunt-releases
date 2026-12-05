'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseBestiaryHunt, phaseTarget, planAttacks } = require('../src/autohunt-planner.js');
const db = require('../src/data/spells.json');

test('bestiário mantém a caçada até todos os monstros e personagens alcançarem 2.500', () => {
  const hunts = [
    { id: 'rats', name: 'Rats', monsters: [{ id: 'r1', name: 'Rat', req: 2500 }, { id: 'r2', name: 'Cave Rat', req: 2500 }] },
    { id: 'spiders', name: 'Spiders', monsters: [{ id: 's1', name: 'Spider', req: 2500 }] }
  ];
  const progress = [
    { character: 'Leader', kills: { r1: 2500, r2: 2499, s1: 0 } },
    { character: 'Follower', kills: { r1: 2500, r2: 2500, s1: 0 } }
  ];
  const first = chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats');
  assert.equal(first.hunt.id,'rats'); assert.equal(first.left.length,1);
  progress[0].kills.r2=2500;
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats').hunt.id,'spiders');
  progress.forEach(p=>{p.kills.s1=2500;});
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'spiders').complete,true);
});

test('primeira fase acima de 2.500 também precisa terminar', () => {
  const h=[{id:'boss',name:'Boss',monsters:[{id:'b',name:'Boss',req:5000}]}];
  assert.equal(chooseBestiaryHunt(['boss'],h,[{character:'A',kills:{b:3000}}],'boss').left[0].target,5000);
});

test('meta da fase atual fica fixa ao ultrapassar o limite', () => {
  const hunts=[{id:'rats',name:'Rats',monsters:[{id:'rat',name:'Rat',req:2500}]},
    {id:'spiders',name:'Spiders',monsters:[{id:'spider',name:'Spider',req:1000}]}];
  const progress=[{character:'A',kills:{rat:2499,spider:0},stages:{rat:0}}], targets=new Map();
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats',targets).left[0].target,2500);
  progress[0].kills.rat=2501;
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats',targets).hunt.id,'spiders');
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats',targets).left[0].target,1000);
});

test('personagem já na segunda fase termina essa fase antes de trocar', () => {
  const hunts=[{id:'rats',name:'Rats',monsters:[{id:'rat',name:'Rat',req:2500}]},
    {id:'spiders',name:'Spiders',monsters:[{id:'spider',name:'Spider',req:1000}]}];
  const progress=[{character:'A',kills:{rat:3000,spider:0},stages:{rat:0}}],targets=new Map();
  assert.deepEqual(phaseTarget(hunts[0].monsters[0],3000,0),{phase:1,target:7500});
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats',targets).left[0].target,7500);
  progress[0].kills.rat=7501;
  assert.equal(chooseBestiaryHunt(['rats','spiders'],hunts,progress,'rats',targets).hunt.id,'spiders');
});

test('fase desbloqueada pelo jogo prevalece quando está adiante dos abates', () => {
  const monster={id:'rat',name:'Rat',req:2500};
  assert.deepEqual(phaseTarget(monster,3000,1),{phase:2,target:17500});
  assert.deepEqual(phaseTarget(monster,2500,0),{phase:0,target:2500});
});

test('sem requisito real do monstro, bestiário não presume 2.500', () => {
  const hunts=[{id:'unknown',name:'Unknown',monsters:[{id:'x',name:'X',req:null}]}];
  assert.match(chooseBestiaryHunt(['unknown'],hunts,[{character:'A',kills:{}}],'unknown').error,/catálogo/i);
});

test('ajuste só troca ataque depois do sexto slot e preserva defesa', () => {
  const slots = Array.from({length:10},()=>null);
  slots[0]={spellId:'flame-strike',conditions:[{subject:'target'}]};
  slots[5]={spellId:'intense-healing',conditions:[{subject:'player'}]};
  slots[6]={spellId:'magic-shield',conditions:[{subject:'player'}]};
  slots[7]={spellId:'flame-strike',conditions:[{subject:'target'}]};
  slots[8]={runeId:'fireball-rune',conditions:[{subject:'target'}]};
  const plan=planAttacks(slots,db,{fogo:60,gelo:130},
    {vocation:'D',level:80,magicLevel:20,knownSpells:['flame-strike','ice-strike'],availableRunes:['fireball-rune','icicle-rune']});
  assert.deepEqual(plan.changes.map(x=>[x.slot,x.to]),[[7,'ice-strike'],[8,'icicle-rune']]);
  assert.ok(plan.changes.every(x=>x.slot>=6));
  assert.ok(!plan.changes.some(x=>x.slot===6));
});
