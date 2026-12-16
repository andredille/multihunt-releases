'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const command = require('../app/src/main/assets/tools/shared/autohunt-page.js');

test('lista personagens da conta autenticada sem credenciais no app', async () => {
  const root = { fetch: async (url, options) => {
    assert.equal(url, '/api/characters'); assert.equal(options.credentials, 'include');
    return { ok: true, json: async () => ({ characters: [
      { id: 'c1', name: 'Knight', level: 100, online: true },
      { id: 'c2', name: 'Druid', level: 30, online: false }
    ] }) };
  } };
  const result = await command({ type: 'roster' }, root);
  assert.deepEqual(result.characters.map(c => c.name), ['Knight', 'Druid']);
});

test('lista parcial usa personagem conectado quando API falha', async () => {
  const { root } = game();
  root.fetch = async () => ({ ok: false, status: 403 });
  const out = await command({ type: 'roster' }, root);
  assert.equal(out.ok, true);
  assert.equal(out.partial, true);
  assert.equal(out.characters[0].name, 'Leader');
});

test('tela de personagens fornece lista quando API indisponível', async () => {
  const root={ location:{pathname:'/characters'}, fetch:async()=>({ok:false,status:403}),
    document:{querySelectorAll:()=>[
      {textContent:'Knight Lv 90',querySelectorAll:()=>[{textContent:'Knight'}]},
      {textContent:'Druid Lv 40',querySelectorAll:()=>[{textContent:'Druid'}]}
    ]} };
  const out=await command({type:'roster'},root);
  assert.equal(out.ok,true); assert.equal(out.partial,false);
  assert.deepEqual(out.characters.map(x=>x.name),['Knight','Druid']);
});

test('recompensa diária escolhe a arma equipada, mesmo com duas opções da vocação, e confirma', () => {
  let rod=0, wand=0, claimed=0;
  const choice=(name,click)=>({ textContent:`training ${name} sua vocação`, getAttribute:()=>null,
    matches:()=>false, querySelector:()=>null, click });
  const rodChoice=choice('rod',()=>rod++), wandChoice=choice('wand',()=>wand++);
  const claim={ textContent:'Pegar a recompensa', disabled:false, getAttribute:()=>null, click:()=>claimed++ };
  const dialog={ textContent:'Recompensa diária training rod training wand', getAttribute:()=>null,
    querySelectorAll:()=>[rodChoice,wandChoice,claim] };
  const root={ __huntera:{state:{inventory:()=>({equipment:{weapon:{kind:'rod',name:'tempest rod'}}})}},
    document:{querySelectorAll:()=>[dialog]} };
  assert.equal(command({type:'daily-reward'},root).sent,'recommended');
  assert.equal(command({type:'daily-reward'},root).sent,'claim');
  assert.equal(command({type:'daily-reward'},root).sent,undefined);
  assert.equal(rod,1); assert.equal(wand,0); assert.equal(claimed,1);
});

test('recompensa diária com arma desconhecida não escolhe outra recompensa', () => {
  let clicks=0;
  const item={textContent:'training rod sua vocação',getAttribute:()=>null,click:()=>clicks++};
  const dialog={textContent:'Recompensa diária',getAttribute:()=>null,querySelectorAll:()=>[item]};
  const root={document:{querySelectorAll:()=>[dialog]}};
  const out=command({type:'daily-reward'},root);
  assert.equal(out.present,true); assert.equal(out.sent,undefined); assert.equal(clicks,0);
});

test('recompensa diária encontra modal sem role e seleciona input dentro do cartão', () => {
  let selected=0, claimed=0;
  const radio={textContent:'',checked:false,getAttribute:()=>null,matches:()=>true,click(){selected++;this.checked=true}};
  const card={textContent:'training sword sua vocação',parentElement:null,querySelector:()=>radio};
  radio.parentElement=card;
  const claim={textContent:'Pegar a recompensa',disabled:false,click:()=>claimed++};
  const modal={textContent:'Recompensa diária training sword sua vocação',querySelectorAll:selector=>selector==='button'?[claim]:selector==='.daily-reward-card'?[]:[radio,claim],getAttribute:()=>null};
  const heading={textContent:'Recompensa diária',parentElement:modal,getAttribute:()=>null};
  const root={__huntera:{state:{inventory:()=>({equipment:{weapon:{kind:'sword'}}})}},
    document:{querySelectorAll:selector=>selector.includes('h1')?[heading]:[]}};
  assert.equal(command({type:'daily-reward'},root).sent,'recommended');
  assert.equal(command({type:'daily-reward'},root).sent,'claim');
  assert.equal(selected,1);assert.equal(claimed,1);
});

test('recompensa já selecionada no jogo é confirmada sem novo clique no cartão', () => {
  let choices=0, claims=0;
  const card={textContent:'training axe sua vocação',getAttribute:name=>name==='aria-pressed'?'true':null,
    click:()=>choices++};
  const claim={textContent:'Pegar a recompensa',disabled:false,click:()=>claims++};
  const dialog={textContent:'Recompensa diária training axe',getAttribute:()=>null,
    querySelectorAll:selector=>selector==='.daily-reward-card'?[card]:[card,claim]};
  const root={__huntera:{state:{inventory:()=>({equipment:{weapon:{kind:'axe'}}})}},
    document:{querySelectorAll:()=>[dialog]}};
  assert.equal(command({type:'daily-reward'},root).sent,'claim');
  assert.equal(choices,0);assert.equal(claims,1);
});

test('troca só escolhe e inicia o personagem de nome exato', () => {
  let chosen = 0, played = 0;
  const strong = { textContent: 'Druid' }, other = { textContent: 'Druid Two' };
  const choice = { querySelectorAll: () => [strong], click: () => chosen++ };
  const otherChoice = { querySelectorAll: () => [other], click: () => assert.fail('personagem errado') };
  const play = { textContent: 'Play', disabled: false, click: () => played++ };
  const heading = { textContent: 'Druid', parentElement: { parentElement: { querySelector: () => play } } };
  const root = { location: { pathname: '/characters' }, document: {
    querySelectorAll: selector => selector === 'li > button' ? [otherChoice, choice] : selector === 'h1' ? [heading] : []
  } };
  assert.equal(command({ type: 'character-select', name: 'Druid' }, root).ok, true);
  assert.equal(command({ type: 'character-play', name: 'Druid' }, root).ok, true);
  assert.equal(chosen, 1); assert.equal(played, 1);
  assert.equal(command({ type: 'character-play', name: 'Knight' }, root).ok, false);
});

function game(overrides = {}) {
  const sent = [];
  const state = {
    myPlayerId: () => 1,
    creature: () => ({ name: 'Leader' }),
    playerStats: () => ({ staminaMs: 30000000 }),
    party: () => null,
    instance: () => null,
    inCity: () => true,
    inHunt: () => false, inArena: () => false, inDailyBoss: () => false,
    inRaid: () => false, huntPending: () => null,
    huntCatalog: () => [{ id: 'amazon-hunt', name: 'Amazon Camp',
      tiers: [{ name: 'Cautious', monsterCount: 2 }, { name: 'Bold', monsterCount: 4 }] }],
    partyInvite: () => null, huntTeamInvite: () => null, leaderHuntInvite: () => null,
    huntReport: () => null, inTraining: () => false, inventory: () => ({ equipment: {} }),
    quickSellItemIds: () => new Set(), dispatchRoutes: () => new Map(),
    huntStartWarning: () => null, partyInviteConfirm: () => null,
    startHunt: (...args) => sent.push(['start', ...args]),
    partyInviteByName: name => sent.push(['invite', name]),
    respondToPartyInvite: (...args) => sent.push(['party-accept', ...args]),
    setPartyFollowLeader: on => sent.push(['party-follow-leader', on]),
    respondToHuntTeamInvite: accept => sent.push(['hunt-accept', accept]),
    respondToLeaderHuntInvite: accept => sent.push(['leader-accept', accept]),
    startTraining: (...args) => sent.push(['training', ...args]),
    ...overrides
  };
  return { root: { __huntera: { ready: true, state } }, sent };
}

test('catálogo retorna IDs e tiers do jogo', () => {
  const { root } = game();
  const result = command({ type: 'catalog' }, root);
  assert.equal(result.hunts[0].id, 'amazon-hunt');
  assert.equal(result.hunts[0].tiers[1].index, 1);
});

test('catálogo identifica monstros do bestiário e progresso por personagem', () => {
  const { root } = game({
    huntCatalog: () => [{ id:'rats',name:'Rats',tiers:[{name:'A'}],monsters:[{bestiaryId:'rat',name:'Rat',elements:{fire:-20}}] }],
    cyclopediaCatalog: () => ({ monsters:[{id:'rat',name:'Rat',killsRequired:2500}] }),
    bestiaryProgress: () => ({ kills:{rat:1100},stages:{rat:0},killsRequired:2500 })
  });
  assert.deepEqual(command({type:'catalog'},root).hunts[0].monsters[0],
    {id:'rat',name:'Rat',req:2500,elements:{fire:-20}});
  assert.deepEqual(command({type:'bestiary'},root).kills,{rat:1100});
  assert.deepEqual(command({type:'bestiary'},root).stages,{rat:0});
});

test('catálogo sem ciclopédia solicita leitura e não inventa meta de abates', () => {
  let requests=0;
  const {root}=game({huntCatalog:()=>[{id:'rats',name:'Rats',tiers:[{name:'A'}],monsters:[{bestiaryId:'rat',name:'Rat'}]}],
    requestCyclopedia:()=>requests++});
  assert.equal(command({type:'catalog'},root).hunts[0].monsters[0].req,null);
  assert.equal(requests,1);
});

test('saída por fase exige personagem, caçada e liderança confirmados', () => {
  const {root,sent}=game({instance:()=>({scenarioId:'rats'}),inHunt:()=>true,
    leaveHunt:()=>sent.push(['leave'])});
  assert.equal(command({type:'bestiary-leave',character:'Other',huntId:'rats'},root).ok,false);
  assert.equal(command({type:'bestiary-leave',character:'Leader',huntId:'spiders'},root).ok,false);
  assert.deepEqual(sent,[]);
  assert.equal(command({type:'bestiary-leave',character:'Leader',huntId:'rats'},root).sent,true);
  assert.deepEqual(sent,[['leave']]);
  const follower=game({instance:()=>({scenarioId:'rats'}),inHunt:()=>true,
    party:()=>({leaderId:2,members:[{id:1,name:'Leader'},{id:2,name:'Other'}]}),
    leaveHunt:()=>assert.fail('seguidor não pode sair')});
  assert.equal(command({type:'bestiary-leave',character:'Leader',huntId:'rats'},follower.root).ok,false);
});

test('ajuste da barra bloqueia slots defensivos e preserva condições dos ataques', () => {
  const slots=Array.from({length:8},()=>null), sent=[];
  slots[0]={spellId:'heal',conditions:[{subject:'player'}]};
  slots[6]={spellId:'flame-strike',conditions:[{subject:'target',attribute:'health',operator:'>',value:0,percent:true}]};
  const {root}=game({ actionSlots:()=>slots, setActionSlot:(slot,rule)=>sent.push({slot,rule}),
    playerStats:()=>({level:80,vocation:'druid',magicLevel:20,cooldowns:{spells:{'ice-strike':{}}}}) });
  assert.equal(command({type:'attack-tune',character:'Leader',changes:[{slot:0,kind:'spell',from:'heal',to:'ice-strike'}]},root).ok,false);
  assert.equal(sent.length,0);
  const out=command({type:'attack-tune',character:'Leader',changes:[{slot:6,kind:'spell',from:'flame-strike',to:'ice-strike'}]},root);
  assert.equal(out.ok,true);
  assert.equal(sent[0].slot,6);
  assert.deepEqual(sent[0].rule.conditions,slots[6].conditions);
  assert.equal(sent[0].rule.spellId,'ice-strike');
});

test('início solo aceita só ID e tier existentes, sem party alheia', () => {
  const { root, sent } = game();
  assert.equal(command({ type: 'start-hunt', huntId: 'unknown', tier: 0 }, root).ok, false);
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 9 }, root).ok, false);
  assert.equal(sent.length, 0);
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 1 }, root).ok, true);
  assert.deepEqual(sent, [['start', 'amazon-hunt', 1, false]]);
  const other = game({ party: () => ({ leaderId: 9, members: [{ id: 1, name: 'Leader' }, { id: 9, name: 'Other' }] }) });
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 1 }, other.root).ok, false);
});

test('instância da cidade não bloqueia caçada, mas aventura ativa bloqueia', () => {
  const city = game({ instance: () => ({ scenarioId: 'main-city' }) });
  assert.equal(command({ type: 'status' }, city.root).inHunt, false);
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 0 }, city.root).ok, true);
  assert.deepEqual(city.sent, [['start', 'amazon-hunt', 0, false]]);
  const hunting = game({ instance: () => ({ scenarioId: 'amazon-hunt' }), inHunt: () => true });
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 0 }, hunting.root).ok, false);
  assert.equal(hunting.sent.length, 0);
  const pending = game({ huntPending: () => ({ huntId: 'amazon-hunt' }) });
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 0 }, pending.root).ok, false);
  assert.equal(pending.sent.length, 0);
});

test('início em party confere líder e todos os membros antes de enviar', () => {
  const members = [{ id: 1, name: 'Leader' }, { id: 2, name: 'Follower' }];
  const { root, sent } = game({ party: () => ({ leaderId: 1, members }) });
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 0,
    withTeam: true, memberNames: ['Wrong'] }, root).ok, false);
  assert.equal(sent.length, 0);
  assert.equal(command({ type: 'start-hunt', huntId: 'amazon-hunt', tier: 0,
    withTeam: true, memberNames: ['Follower'] }, root).ok, true);
  assert.deepEqual(sent, [['start', 'amazon-hunt', 0, true]]);
});

test('convite de party é aceito só do líder escolhido', () => {
  const { root, sent } = game({ partyInvite: () => ({ fromName: 'Leader' }) });
  assert.equal(command({ type: 'party-accept', leaderName: 'Other' }, root).ok, false);
  assert.equal(sent.length, 0);
  assert.equal(command({ type: 'party-accept', leaderName: 'Leader' }, root).ok, true);
  assert.deepEqual(sent, [['party-accept', true, true]]);
});

test('seguidor acompanha somente o líder escolhido da party', () => {
  const members = [{ id: 1, name: 'Leader' }, { id: 2, name: 'Follower' }];
  const { root, sent } = game({
    creature: () => ({ name: 'Follower' }), myPlayerId: () => 2,
    party: () => ({ leaderId: 1, members })
  });
  assert.equal(command({ type: 'party-follow-leader', leaderId: 9, leaderName: 'Other' }, root).ok, false);
  assert.equal(sent.length, 0);
  assert.equal(command({ type: 'party-follow-leader', leaderId: 1, leaderName: 'Leader' }, root).ok, true);
  assert.deepEqual(sent, [['party-follow-leader', true]]);
});

test('convite de caçada é aceito só do líder e da caçada escolhidos', () => {
  const members = [{ id: 1, name: 'Leader' }, { id: 2, name: 'Follower' }];
  const { root, sent } = game({
    creature: () => ({ name: 'Follower' }), myPlayerId: () => 2,
    party: () => ({ leaderId: 1, members }),
    huntTeamInvite: () => ({ leaderName: 'Leader', huntId: 'amazon-hunt', canAnswer: true })
  });
  assert.equal(command({ type: 'hunt-accept', leaderName: 'Leader', huntId: 'wrong' }, root).ok, false);
  assert.equal(sent.length, 0);
  assert.equal(command({ type: 'hunt-accept', leaderName: 'Leader', huntId: 'amazon-hunt' }, root).ok, true);
  assert.deepEqual(sent, [['hunt-accept', true]]);
});

test('relatório de fim do jogo é lido do objeto report', () => {
  const { root } = game({ huntReport: () => ({ locked: false,
    report: { huntId: 'amazon-hunt', reason: 'session', endedAt: 12345 } }) });
  assert.deepEqual(command({ type: 'status' }, root).huntReport,
    { huntId: 'amazon-hunt', reason: 'session', endedAt: 12345,
      durationMs: null, experience: null, kills: null, lootValue: null, waste: null, loot: [] });
});

test('treino online usa skill da arma e só começa na cidade para o personagem certo', () => {
  const { root, sent } = game({ inventory: () => ({ equipment: { weapon: { name: 'Wand of Vortex' } } }) });
  assert.equal(command({ type: 'start-training', character: 'Other', skill: 'auto' }, root).ok, false);
  assert.equal(command({ type: 'start-training', character: 'Leader', skill: 'auto' }, root).ok, true);
  assert.deepEqual(sent, [['training', 'online', 'magic', false]]);
  const away = game({ inCity: () => false });
  assert.equal(command({ type: 'start-training', character: 'Leader', skill: 'axe' }, away.root).ok, false);
});

test('destinos configurados do loot aparecem sem afirmar venda concluída', () => {
  const { root } = game({ quickSellItemIds: () => new Set([1, 2]),
    dispatchRoutes: () => new Map([[1, 'depot'], [2, 'sell']]) });
  assert.deepEqual(command({ type: 'status' }, root).dispatch,
    [{ id: 1, route: 'depot' }, { id: 2, route: 'sell' }]);
});

test('despacho marca itens vendáveis e preserva depot e guild', () => {
  const marked = new Set(), routes = new Map([[2, 'depot'], [3, 'guild']]);
  const rows = [
    { item: { itemId: 1, name: 'Loot' }, counts: { sell: 3, depot: 3, guild: 0 }, unitPrice: 5 },
    { item: { itemId: 2, name: 'Material' }, counts: { sell: 0, depot: 2, guild: 0 }, unitPrice: null },
    { item: { itemId: 3, name: 'Produto' }, counts: { sell: 0, depot: 1, guild: 1 }, unitPrice: null }
  ];
  let prompt = false, confirmed = 0, cooldown = null;
  const { root } = game({ inHunt: () => true, inCity: () => false,
    premium: () => true, guild: () => ({ id: 1 }), dispatchReachable: () => true,
    quickSellRows: () => rows, quickSellItemIds: () => marked, dispatchRoutes: () => routes,
    huntQuickSellCooldown: () => cooldown, quickSellPromptOpen: () => prompt,
    configureQuickSellItem: (id, enabled, route) => { if (enabled) { marked.add(id); routes.set(id, route); } },
    openQuickSellPrompt: () => { prompt = true; },
    confirmQuickSell: () => { confirmed++; prompt = false; cooldown = { endsAt: Date.now() + 1800000 }; }
  });
  const selected = command({ type: 'dispatch-select', character: 'Leader' }, root);
  assert.deepEqual(selected.selected, [
    { id: 1, route: 'sell' }, { id: 2, route: 'depot' }, { id: 3, route: 'guild' }
  ]);
  assert.equal(command({ type: 'status' }, root).dispatchControl.premium, true);
  assert.equal(command({ type: 'dispatch-open', character: 'Leader', selected: selected.selected }, root).ok, true);
  assert.equal(command({ type: 'dispatch-confirm', character: 'Leader', selected: selected.selected }, root).ok, true);
  assert.equal(confirmed, 1);
  assert.ok(command({ type: 'status' }, root).dispatchControl.cooldownEndsAt > Date.now());
  assert.equal(command({ type: 'dispatch-confirm', character: 'Leader', selected: selected.selected }, root).ok, false);
});

test('despacho respeita uma seleção existente e não marca todo o inventário', () => {
  const marked = new Set([2]), routes = new Map([[2, 'depot']]), changed = [];
  const { root } = game({ inHunt: () => true, dispatchReachable: () => true,
    quickSellRows: () => [
      { item: { itemId: 1 }, counts: { sell: 2 }, unitPrice: 5 },
      { item: { itemId: 2 }, counts: { depot: 2 }, unitPrice: null }
    ], quickSellItemIds: () => marked, dispatchRoutes: () => routes,
    configureQuickSellItem: (...args) => changed.push(args) });
  const result = command({ type: 'dispatch-select', character: 'Leader' }, root);
  assert.deepEqual(result.selected, [{ id: 2, route: 'depot' }]);
  assert.deepEqual(changed, []);
});

test('inventário soma mochila, bolsa e equipamento sem repetir o mesmo item', () => {
  const sword = { uid: 'sword', itemId: 2, name: 'Sword', count: 1 };
  const { root } = game({ inventory: () => ({
    slots: [{ uid: 'a', itemId: 1, name: 'Loot', count: 2 }, sword],
    satchel: [{ uid: 'b', itemId: 1, name: 'Loot', count: 3 }],
    equipment: { weapon: sword }
  }) });
  assert.deepEqual(command({ type: 'status' }, root).carried.items,
    [{ id: 1, name: 'Loot', count: 5 }, { id: 2, name: 'Sword', count: 1 }]);
});

test('capacidade mede peso usado sem repetir equipamento listado na mochila', () => {
  const sword={ uid:'sword', itemId:2, weight:1000, count:1 };
  const { root }=game({ playerStats:()=>({capacity:10000}), inventory:()=>({
    slots:[{uid:'loot',itemId:1,weight:4000,count:2},sword], satchel:[],
    equipment:{weapon:sword}
  }) });
  assert.deepEqual(command({type:'status'},root).capacity,{used:9000,max:10000,ratio:0.9});
});

test('despacho na cidade preserva a rota de venda e depot', () => {
  let prompt=false,confirmed=0;
  const marked=new Set([1,2]), routes=new Map([[1,'sell'],[2,'depot']]);
  const rows=[
    {item:{itemId:1},counts:{sell:2,depot:2},unitPrice:5},
    {item:{itemId:2},counts:{sell:0,depot:1},unitPrice:null}
  ];
  const {root}=game({quickSellItemIds:()=>marked,dispatchRoutes:()=>routes,quickSellRows:()=>rows,
    openQuickSellPrompt:()=>{prompt=true},quickSellPromptOpen:()=>prompt,
    confirmQuickSell:()=>{prompt=false;confirmed++}});
  const selected=command({type:'dispatch-select',city:true,character:'Leader'},root).selected;
  assert.deepEqual(selected,[{id:1,route:'sell'},{id:2,route:'depot'}]);
  assert.equal(command({type:'dispatch-open',city:true,character:'Leader',selected},root).ok,true);
  assert.equal(command({type:'dispatch-confirm',city:true,character:'Leader',selected},root).ok,true);
  assert.equal(confirmed,1);
});

test('fallback transfere apenas loot marcado ao depot, nunca equipamento', () => {
  const moves=[];
  let depot=null, opened=0;
  const loot={uid:'loot',itemId:1,count:2,weight:500};
  const gear={uid:'gear',itemId:2,count:1,weight:500};
  let slots=[loot,gear];
  const {root}=game({inventory:()=>({slots,satchel:[],equipment:{weapon:gear}}),
    quickSellItemIds:()=>new Set([1,2]),dispatchRoutes:()=>new Map([[1,'sell'],[2,'depot']]),
    quickSellRows:()=>null,
    depot:()=>depot,openDepot:()=>{opened++},
    moveItem:(from,to)=>moves.push({from,to})});
  assert.equal(command({type:'city-depot-transfer',character:'Leader'},root).pending,'opening');
  assert.equal(opened,1);
  depot=[null,null];
  const out=command({type:'city-depot-transfer',character:'Leader'},root);
  assert.equal(out.sent,true); assert.equal(out.itemId,1);
  assert.deepEqual(moves,[{from:{container:'backpack',index:0},to:{container:'depot',index:0}}]);
  slots=[null,gear];
  assert.equal(command({type:'city-depot-transfer',character:'Leader'},root).empty,true);
});
