'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {statusRow,readCatalog,createSync}=require('../src/status-catalog-sync.js');

test('status envia só os campos conhecidos e calcula taxas da caçada',()=>{
  const row=statusRow('abc123',{logged:true,name:'Arkanis',vocation:'Knight',level:312,premium:true,
    hunt:{id:'grim-reaper-hunt',name:'Halls of the Reaper'},huntInfo:{tierName:'Reckless'},
    analyzer:{startedAt:1796200000000,durationMs:1800000,experience:2800000,lootValue:90000,waste:16000},
    staminaMs:31140000,huntSessionRemainingMs:null},1000,1000);
  assert.equal(row.key,'acc-abc123'); assert.equal(row.state,'hunting');
  assert.equal(row.xpH,5600000); assert.equal(row.profitH,148000);
  assert.equal(row.sessionLeftMs,null); assert.equal(row.huntStartedAt,1796200000000);
  const idle=statusRow('abc123',{logged:true,name:'Arkanis',staminaMs:null},1000,1000);
  assert.equal(idle.state,'idle'); assert.equal(idle.xpH,null); assert.equal(idle.staminaMs,null);
  const premium=statusRow('abc123',{logged:true,name:'Arkanis',premium:true,hunt:{id:'h'},
    huntSessionRemainingMs:0},1000,1000);
  assert.equal(premium.sessionLeftMs,null);
  const free=statusRow('abc123',{logged:true,name:'Arkanis',premium:false,hunt:{id:'h'},
    huntSessionRemainingMs:600000},1000,1000);
  assert.equal(free.sessionLeftMs,600000);
  const missing=statusRow('abc123',{logged:true,name:'Arkanis',premium:false,hunt:{id:'h'},
    huntSessionRemainingMs:0},1000,1000);
  assert.equal(missing.sessionLeftMs,null);
});

test('catálogo usa os campos reais do jogo sem inventar chance',()=>{
  const items=[{itemId:3268,name:'Hand Axe',category:17,attack:15,defense:8,armor:0,weight:1800,slot:'weapon',attackSkill:'axe'},
    {itemId:3052,name:'life ring',slot:'ring',weight:80,durationMs:1200000}];
  const monsters=[{id:'rat',name:'Rat',maxHealth:20,experience:5,loot:[{itemId:3052,rarity:'semi-rare'}]}];
  const state={cyclopediaCatalog:()=>({items,monsters}),npcSellPrices:()=>new Map([[3052,900]])};
  const page={__huntera:{ready:true,state}};
  const meta=readCatalog({type:'meta'},page);
  assert.equal(meta.items,2); assert.equal(meta.monsters,1); assert.equal(meta.lootEntries,1);
  const out=readCatalog({type:'items',start:0,count:500},page).items;
  assert.equal(out[0].weight,18); assert.equal(out[0].category,'Axes'); assert.equal(out[0].attributes.attack,15);
  assert.equal(out[1].category,'Rings'); assert.equal(out[1].weight,0.8);
  assert.equal(out[1].npcValue,900); assert.equal(out[1].attributes['duration ms'],1200000);
  const mon=readCatalog({type:'monsters',start:0,count:500},page).monsters[0];
  assert.equal(mon.id,null); assert.equal(mon.hp,20);
  assert.deepEqual(mon.loot,[{id:3052,name:'life ring',rarity:'semi-rare'}]);
});

test('catálogo solicita leitura se cyclopedia ainda não chegou',()=>{
  let requests=0;
  const page={__huntera:{ready:true,state:{cyclopediaCatalog:()=>null,requestCyclopedia:()=>requests++}}};
  assert.equal(readCatalog({type:'meta'},page).ready,false);
  assert.equal(requests,1);
});

test('intervalo next=300 e 429 impedem envio antecipado; 401 espera novo login',async()=>{
  let now=0,status=200,next=300,calls=0;
  const sync=createSync({now:()=>now,logged:()=>true,accounts:()=>[{id:'a1'}],reader:()=>null,
    api:{syncStatus:async()=>{calls++;return {status,data:{next}};},syncCatalog:async()=>({status:200,data:{need:false}})}});
  sync.record('a1',{logged:true,name:'Hero',hunt:null});
  now=10000;await sync.statusTick();assert.equal(calls,1);
  sync.record('a1',{logged:true,name:'Hero',hunt:{id:'h'}});
  now=11000;await sync.statusTick();assert.equal(calls,1);
  now=310000;status=429;await sync.statusTick();assert.equal(calls,2);
  now=500000;await sync.statusTick();assert.equal(calls,2);
  now=610000;status=401;await sync.statusTick();assert.equal(calls,3);
  now=900000;await sync.statusTick();assert.equal(calls,3);
  sync.loginChanged(false);sync.loginChanged(true);status=200;next=60;
  now=910000;await sync.statusTick();assert.equal(calls,4);
});

test('primeiro status espera a leitura das contas e início ou fim de caçada antecipa o próximo ciclo',async()=>{
  let now=0;
  const sent=[];
  const sync=createSync({now:()=>now,logged:()=>true,accounts:()=>[{id:'a1'},{id:'a2'}],reader:()=>null,
    api:{syncStatus:async chars=>{sent.push(chars);return {status:200,data:{next:60}};},
      syncCatalog:async()=>({status:200,data:{need:false}})}});
  sync.record('a1',{logged:true,name:'Primeiro',hunt:null});
  now=10000;await sync.statusTick();assert.equal(sent.length,0);
  sync.record('a2',{logged:true,name:'Segundo',hunt:null});
  now=15000;await sync.statusTick();assert.equal(sent.length,1);assert.equal(sent[0].length,2);
  sync.record('a1',{logged:true,name:'Primeiro',hunt:{id:'h1',name:'Caçada'}});
  now=16500;await sync.statusTick();assert.equal(sent.length,2);
  sync.record('a1',{logged:true,name:'Primeiro',hunt:null});
  now=18000;await sync.statusTick();assert.equal(sent.length,3);
});

test('biblioteca usa lotes de 500 e last apenas no último monstro',async()=>{
  let now=0;
  const sends=[];
  const sync=createSync({now:()=>now,logged:()=>true,accounts:()=>[],
    reader:()=>async c=>c.type==='meta'?{ready:true,version:'v1',items:501,monsters:501,lootEntries:1}
      :c.type==='items'?{ready:true,items:Array.from({length:Math.min(500,501-c.start)},(_,i)=>({id:c.start+i+1,name:'Item'}))}
      :{ready:true,monsters:Array.from({length:Math.min(500,501-c.start)},(_,i)=>({id:c.start+i+1,name:'Monster',loot:[]}))},
    api:{syncStatus:async()=>({status:200,data:{next:60}}),
      syncCatalog:async(action,data)=>{sends.push({action,data});return {status:200,data:{need:true,saved:500}};}}});
  now=120000;await sync.catalogTick();
  assert.deepEqual(sends.map(x=>x.action),['need','items','items','monsters','monsters']);
  assert.deepEqual(sends.filter(x=>x.action==='monsters').map(x=>x.data.last),[false,true]);
  assert.equal(Math.max(...sends.filter(x=>x.action==='items').map(x=>x.data.items.length)),500);
});
