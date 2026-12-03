// Gera as imagens da página inicial do site com dados fictícios (personagens, preços e caçadas inventados).
// Uso: xvfb-run -a -s "-screen 0 1600x1000x24" npx electron --no-sandbox test/screens.js  → /tmp/shots/*.png
'use strict';
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
process.env.MULTIHUNT_TEST_PUBKEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mhs-'));
app.setPath('userData', userData);
const OUT = '/tmp/shots'; fs.mkdirSync(OUT, { recursive: true });
const lic = (did) => { const p = { v: 1, sub: 'u', email: 'jogador@email.com', plan: 'pro', planName: 'Registrado', maxAccounts: 4, features: ['tabs', 'grid', 'pip'], until: '2027-11-24T00:00:00Z', sid: 's', did, iat: Date.now(), exp: Date.now() + 7e6 };
  const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.sign(null, Buffer.from(b), privateKey).toString('base64url'); };

// ---------------------------------------------------------------- personagens fictícios
const CHARS = [
  { name: 'Arkanis', voc: 'Elder Druid', lv: 214, st: 9.4, hunting: true, hunt: 'Covil dos Dragões', tier: 'Média', gold: 1.9e6 },
  { name: 'Lyra Ventobravo', voc: 'Royal Paladin', lv: 187, st: 2.2, hunting: true, hunt: 'Ruínas de Kael', tier: 'Grande', gold: 840000 },
  { name: 'Torvak', voc: 'Elite Knight', lv: 162, st: 12, hunting: false, gold: 410000 },
  { name: 'Selene Noctis', voc: 'Master Sorcerer', lv: 139, st: 7.6, hunting: true, hunt: 'Pântano Sombrio', tier: 'Pequena', gold: 265000 }
];
const MONSTERS = {
  'Covil dos Dragões': [['Dragão', { fire: 0, ice: 110, earth: 85, energy: 90, holy: 100, death: 100, physical: 100 }], ['Dragão Ancião', { fire: 0, ice: 110, earth: 80, energy: 95, death: 100, physical: 100 }], ['Draconato', { fire: 20, ice: 105, energy: 100, physical: 100 }]],
  'Ruínas de Kael': [['Guardião de Pedra', { physical: 70, earth: 60, energy: 115, ice: 100, fire: 100 }], ['Espectro', { physical: 0, holy: 125, death: 0, energy: 100 }], ['Gárgula', { physical: 80, earth: 60, fire: 100, ice: 110 }]],
  'Pântano Sombrio': [['Lodoso', { earth: 0, fire: 115, ice: 100, energy: 100, physical: 100 }], ['Bruxa do Brejo', { death: 80, holy: 110, earth: 50, fire: 100 }]]
};
const BRIDGE = `(() => { if (window.__huntera) return;
  const CH = ${JSON.stringify(CHARS)}, MON = ${JSON.stringify(MONSTERS)};
  const idx = Math.max(0, Number((document.title.match(/game(\\d)/) || [0, 1])[1]) - 1), c = CH[idx];
  const ic = (col, s) => { const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d'); const g = x.createLinearGradient(0, 0, 32, 32); g.addColorStop(0, col); g.addColorStop(1, '#0006'); x.fillStyle = g; x.beginPath(); x.roundRect(5, 5, 22, 22, 5); x.fill(); x.fillStyle = '#fff9'; x.fillRect(9, 9, 5, 5); if (s) { x.strokeStyle = '#fff6'; x.strokeRect(7, 7, 18, 18); } return cv.toDataURL(); };
  const huntMons = c.hunt ? MON[c.hunt].map(([n, e]) => ({ name: n, elements: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, 100 - v])), kills: 1200 })) : null;
  const best = [['Dragão', 2380, 2500, 0], ['Espectro', 4610, 5000, 1], ['Lodoso', 9420, 10000, 2], ['Guardião de Pedra', 19400, 20000, 3], ['Gárgula', 2500, 2500, 0], ['Bruxa do Brejo', 3100, 5000, 1], ['Draconato', 1480, 2500, 0]].map(([n, k, r, u], i) => ({ id: 'b' + i, name: n, kills: k, req: 2500, unlocked: u }));
  window.__huntera = { refreshBosses() { return true; }, auctionRefs() { return []; },
    async market(names) { const P = { 'coroa do dragão': [1850000, 1520000, '#d4a017'], 'arco élfico': [420000, 365000, '#3a9d5d'], 'armadura de escamas': [96000, 81000, '#4a7bd4'] };
      const items = {}; for (const n of names) { const p = P[n.toLowerCase()] || [50000, 40000, '#888']; items[n] = { itemId: 100 + Object.keys(items).length, name: n, icon: ic(p[2], true), info: { slot: 'helmet', armor: 9, protection: { fire: 8 }, imbuementSlots: 2, classification: 4, weight: 3200 }, buy: [{ price: p[1], qty: 3 }, { price: p[1] * 0.97, qty: 5 }], sell: [{ price: p[0], qty: 1 }, { price: p[0] * 1.04, qty: 2 }] }; }
      return { ok: true, items, catalog: names }; },
    snapshot() { return { ready: true, logged: true, at: Date.now(), name: c.name, vocation: c.voc, level: c.lv, health: 1900 + idx * 300, maxHealth: 2100 + idx * 300, mana: 5200 - idx * 900, maxMana: 6000 - idx * 900,
      staminaMs: c.st * 3600e3, staminaDraining: c.hunting, experience: 4.2e6 + idx * 1e6, experienceNeeded: 7.8e6 + idx * 1e6,
      skills: { fist: 12, club: 14, sword: 18, axe: 14, distance: idx === 1 ? 108 : 22, shielding: idx === 2 ? 102 : 31 }, skillProgress: { distance: 64, shielding: 41, sword: 12 }, skillProgressNeeded: { fist: 100, club: 100, sword: 100, axe: 100, distance: 100, shielding: 100 }, magicLevel: [98, 34, 12, 91][idx], magicProgress: 58, magicProgressNeeded: 100, combat: {}, gold: c.gold,
      equipment: { helmet: { name: 'elmo do vigia', itemId: 1, iconId: 1, tier: 2 }, armor: { name: 'manto arcano', itemId: 2, iconId: 2, tier: 3, imbuementSlots: 2, imbuements: [{ slot: 0, category: 'mana' }, { slot: 1, category: 'life' }] }, legs: { name: 'calças rúnicas', itemId: 3, iconId: 3, tier: 1 }, boots: { name: 'botas da brisa', itemId: 4, iconId: 4, tier: 2 }, shield: { name: 'tomo das marés', itemId: 5, iconId: 5, imbuementSlots: 1, imbuements: [{ slot: 0, category: 'damage' }] }, weapon: { name: 'cajado do eclipse', itemId: 6, iconId: 6, tier: 4, elementalType: 'ice', imbuementSlots: 3, imbuements: [{ slot: 0, category: 'damage' }, { slot: 1, category: 'life' }, { slot: 2, category: 'mana' }] }, amulet: { name: 'amuleto solar', itemId: 8, iconId: 8 }, ring: { name: 'anel da sorte', itemId: 9, iconId: 9 }, backpack: { name: 'mochila', itemId: 7, iconId: 7 } },
      icons: { 1: ic('#6a8f4a', 1), 2: ic('#4a63c9', 1), 3: ic('#8b8f9a', 1), 4: ic('#b77a3a', 1), 5: ic('#8a4ab7', 1), 6: ic('#36a7b5', 1), 7: ic('#8a6a3a'), 8: ic('#e0b33a', 1), 9: ic('#c94a6a', 1), 3091: ic('#444'), 3055: ic('#444'), 25977: ic('#444') },
      placeholders: { amulet: 3055, ring: 3091, ammo: 25977 },
      actionBar: [{ kind: 'potion', id: 'strong-mana-potion' }, { kind: 'spell', id: 'ice-strike' }, { kind: 'rune', id: 'avalanche-rune' }, { kind: 'spell', id: 'intense-healing' }], knownSpells: ['ice-strike'],
      actionIcons: { 'spell:ice-strike': ic('#3a8fd4'), 'rune:avalanche-rune': ic('#7ac7e8'), 'potion:strong-mana-potion': ic('#3344cc'), 'item:201': ic('#d4a017', 1), 'item:202': ic('#3a9d5d', 1), 'item:203': ic('#b33a3a', 1), 'item:204': ic('#7a4ab7', 1) },
      hunt: c.hunt ? { id: c.hunt, name: c.hunt, monsters: huntMons, pull: huntMons.map((m) => m.name) } : null,
      huntInfo: c.hunt ? { id: c.hunt, name: c.hunt, tier: 1, tierName: c.tier, monsterCount: 4, partySize: 1, mode: 'solo' } : null,
      analyzer: c.hunting ? { startedAt: Date.now() - (1.5 + idx) * 3600e3, durationMs: (1.5 + idx) * 3600e3, kills: 420 + idx * 90, experience: [1.38e6, 1.02e6, 0, 610000][idx] * (1.5 + idx), rawExperience: null, lootValue: [520000, 310000, 0, 180000][idx] * (1.5 + idx), waste: [140000, 95000, 0, 52000][idx] * (1.5 + idx) } : null,
      lootIntel: { at: Date.now(), boost: { bossId: 'gor', endsAt: Date.now() + 6 * 3600e3, lootBonusPercent: 50 },
        hunts: [{ id: 'covil', name: 'Covil dos Dragões', tiers: [{ tier: 1, name: 'Média', monsterCount: 4, loot: [{ itemId: 201, rarity: 'very-rare' }, { itemId: 203, rarity: 'rare' }] }] }, { id: 'kael', name: 'Ruínas de Kael', tiers: [{ tier: 2, name: 'Grande', monsterCount: 6, loot: [{ itemId: 202, rarity: 'rare' }, { itemId: 204, rarity: 'semi-rare' }] }] }],
        quests: [{ id: 'q1', name: 'O Tesouro de Valdur', minLevel: 150, staminaMin: 20, prizes: [201, 204], missions: 3 }, { id: 'q2', name: 'Lâminas do Norte', minLevel: 120, staminaMin: 15, prizes: [203], missions: 2 }],
        items: { 201: { name: 'coroa do dragão', npc: 0, auction: 1800000 }, 202: { name: 'arco élfico', npc: 40000, auction: 410000 }, 203: { name: 'escudo rubro', npc: 22000, auction: 250000 }, 204: { name: 'grimório antigo', npc: 0, auction: 690000 } } },
      bossCatalog: [{ id: 'gor', name: 'Gorthak, o Devorador', minLevel: 100, staminaMin: 10, kills: null, bosses: [] }, { id: 'ves', name: 'Vespera', minLevel: 150, staminaMin: 10, kills: { count: 2500, each: true, monsters: ['espectro', 'gárgula'] }, bosses: [] }, { id: 'mor', name: 'Rainha Morwen', minLevel: 200, staminaMin: 15, kills: null, bosses: ['Vespera'] }, { id: 'kal', name: 'Kal-Zarith', minLevel: 120, staminaMin: 10, kills: null, bosses: [] }],
      bosses: [{ bossId: 'gor', name: 'Gorthak, o Devorador', minLevel: 100, locked: null, species: [], killsRequired: 0, bossesMissing: [] }, { bossId: 'kal', name: 'Kal-Zarith', minLevel: 120, locked: 'cooldown', availableInMs: 5.5 * 3600e3, species: [], killsRequired: 0, bossesMissing: [] }, { bossId: 'ves', name: 'Vespera', minLevel: 150, kills: 0, killsRequired: 2500, species: [{ name: 'Espectro', kills: 1840 }, { name: 'Gárgula', kills: 2500 }], locked: 'kills', bossesMissing: [] }, { bossId: 'mor', name: 'Rainha Morwen', minLevel: 200, locked: 'bosses', bossesMissing: ['Vespera'], species: [], killsRequired: 0 }],
      quests: [{ name: 'O Tesouro de Valdur', minLevel: 150, completed: false, missions: [{ kind: 'kill', name: 'Derrote os guardiões', done: true }, { kind: 'item', name: 'Chave de bronze', done: false }], prizes: ['coroa do dragão', 'grimório antigo'] }, { name: 'Lâminas do Norte', minLevel: 120, completed: false, availableInMs: 0, missions: [], prizes: ['escudo rubro'] }],
      bestiary: { completed: 41, total: 120, killsRequired: 2500 }, bestiaryAll: best, look: {}, portrait: null }; } }; })();`;

// ---------------------------------------------------------------- tela do jogo fictícia (desenhada, sem imagens do jogo)
const GAME = (i) => `<!doctype html><title>game${i}</title><style>html,body{margin:0;height:100%;background:#0d1117;overflow:hidden;font:12px system-ui;color:#cdd}#hud{position:fixed;left:12px;top:10px;right:12px;display:flex;gap:10px;align-items:center}.b{height:8px;width:160px;border-radius:4px;background:#222}.b i{display:block;height:100%;border-radius:4px}#chat{position:fixed;left:12px;bottom:10px;width:46%;height:70px;background:#0008;border:1px solid #fff2;border-radius:6px;padding:6px;line-height:1.5;color:#9ab}#side{position:fixed;right:12px;top:40px;width:120px;bottom:90px;background:#0007;border:1px solid #fff1;border-radius:6px}</style>
<canvas id=c></canvas><div id=hud><b>${CHARS[i - 1].name}</b><div class=b><i style="width:88%;background:#d64545"></i></div><div class=b><i style="width:${70 - i * 8}%;background:#3d7bd6"></i></div></div><div id=side></div>
<div id=chat>Você ganhou ${[1240, 980, 0, 610][i - 1]} de experiência.<br>Loot: ${['moedas de ouro, escama de dragão', 'flecha élfica, pedra rúnica', 'nada', 'erva do pântano, frasco'][i - 1]}.<br>${CHARS[i - 1].hunting ? 'Caçando em ' + CHARS[i - 1].hunt : 'Na cidade'}</div>
<script>const c=document.getElementById('c'),x=c.getContext('2d');let s=${i * 97};const r=()=>(s=(s*9301+49297)%233280)/233280;
function draw(){c.width=innerWidth;c.height=innerHeight;const T=36;const pal=${JSON.stringify([['#1f3a24', '#24432a', '#2b4d31'], ['#3a3328', '#443b2e', '#4d4434'], ['#2a2f3a', '#323845', '#3a4150'], ['#23332f', '#2a3d38', '#314741']])}[${i - 1}];s=${i * 97};
for(let y=0;y<c.height;y+=T)for(let X=0;X<c.width;X+=T){x.fillStyle=pal[Math.floor(r()*3)];x.fillRect(X,y,T,T);if(r()<.06){x.fillStyle='#0005';x.fillRect(X+6,y+6,T-12,T-12)}}
for(let k=0;k<7;k++){const X=80+r()*(c.width-300),y=60+r()*(c.height-200);x.fillStyle=['#c0392b','#8e44ad','#16a085','#d35400'][k%4];x.beginPath();x.arc(X,y,11,0,7);x.fill();x.fillStyle='#000a';x.fillRect(X-14,y-22,28,4);x.fillStyle='#e74c3c';x.fillRect(X-14,y-22,28*r(),4)}
x.fillStyle='#f0c36a';x.beginPath();x.arc(c.width/2-60,c.height/2,13,0,7);x.fill();x.strokeStyle='#fff';x.lineWidth=2;x.stroke()}draw();addEventListener('resize',draw)</script>`;

const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
  const j = b ? JSON.parse(b) : {}; const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/api/app/version')) return send({ version: '1.0.0' });
  if (req.url === '/api/app/refresh' || req.url === '/api/app/login') return send({ refreshToken: 'r', sessionId: 's', license: lic(j.device.id), user: { email: 'jogador@email.com' } });
  if (req.url === '/api/app/premium') return send({ code: BRIDGE });
  if (req.url === '/api/app/auction') {
    if (j.action === 'history') {
      const now = Date.now(), H = 3600e3, base = { 'coroa do dragão': 1850000, 'arco élfico': 420000, 'armadura de escamas': 96000 };
      return send({ range: j.range, items: (j.names || []).map((n, k) => { const v = base[n.toLowerCase()] || 50000; const N = j.range === '7d' ? 160 : 23;
        const pts = j.range === '30d' ? Array.from({ length: 28 }, (_, i) => ({ d: new Date(now - (28 - i) * 864e5).toISOString().slice(0, 10), s: Math.round(v * (1.08 - i * 0.004 + Math.sin(i / 2) * 0.03)), b: Math.round(v * (0.86 - i * 0.002)), r: Math.round(v * 0.95), sMin: Math.round(v * 0.98), sMax: Math.round(v * 1.15) }))
          : Array.from({ length: N }, (_, i) => ({ t: Math.floor((now - (N - i) * H) / H) * H, s: Math.round(v * (1.02 + Math.sin(i / 3 + k) * 0.05)), b: Math.round(v * (0.84 + Math.cos(i / 4 + k) * 0.03)), r: Math.round(v * 0.95) }));
        return { id: 100 + k, name: n, points: pts }; }) });
    }
    return send({ ok: true, saved: 0, refsNeeded: false });
  }
  if (req.url === '/api/app/telegram') return send(j.action === 'status' ? { available: true, bot: 'MultiHuntAlertasBot', linked: true, username: 'arkanis', prefs: { kinds: {}, quietFrom: 23, quietTo: 7 } } : { ok: true, sent: 1 });
  if (req.url === '/api/app/hunt-stats') return send({ at: Date.now(), rows: [
    { hunt_id: 'Covil dos Dragões', hunt_name: 'Covil dos Dragões', tier: 1, tier_name: 'Média', monster_count: 4, mode: 'solo', samples: 64, players: 23, hours: 120, avg_level: 205, min_level: 170, max_level: 260, avg_party: 1, xp_h: 1250000, raw_xp_h: 1100000, loot_h: 480000, waste_h: 150000, profit_h: 330000 },
    { hunt_id: 'Covil dos Dragões', hunt_name: 'Covil dos Dragões', tier: 1, tier_name: 'Média', monster_count: 4, mode: 'party', samples: 31, players: 27, hours: 60, avg_level: 220, min_level: 180, max_level: 280, avg_party: 3.6, xp_h: 1900000, raw_xp_h: 1650000, loot_h: 420000, waste_h: 190000, profit_h: 230000 },
    { hunt_id: 'Ruínas de Kael', hunt_name: 'Ruínas de Kael', tier: 2, tier_name: 'Grande', monster_count: 6, mode: 'solo', samples: 48, players: 19, hours: 90, avg_level: 180, min_level: 150, max_level: 230, avg_party: 1, xp_h: 980000, raw_xp_h: 860000, loot_h: 350000, waste_h: 110000, profit_h: 240000 },
    { hunt_id: 'Pântano Sombrio', hunt_name: 'Pântano Sombrio', tier: 0, tier_name: 'Pequena', monster_count: 3, mode: 'solo', samples: 72, players: 30, hours: 140, avg_level: 130, min_level: 100, max_level: 170, avg_party: 1, xp_h: 560000, raw_xp_h: 500000, loot_h: 190000, waste_h: 60000, profit_h: 130000 }
  ], party: [{ hunt_id: 'Covil dos Dragões', hunt_name: 'Covil dos Dragões', tier: 1, tier_name: 'Média', party_vocs: 'DKPS', samples: 12, players: 14, avg_party_level: 225, xp_h: 2100000, loot_h: 450000, profit_h: 250000 }] });
  const m = req.url.match(/^\/game(\d)/); if (m) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(GAME(Number(m[1]))); }
  send({ ok: true }); }); });

srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port; process.env.MULTIHUNT_API = `http://127.0.0.1:${port}`;
  const groups = [{ id: 'g1', name: 'Principais', color: '#f0a63a' }, { id: 'g2', name: 'Makers', color: '#4cc38a' }];
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ version: 1, groups,
    accounts: CHARS.map((c, i) => ({ id: 'a' + (i + 1), name: c.name.split(' ')[0], color: ['#f0a63a', '#5aa9e6', '#e65a8a', '#9b6ae6'][i], url: `http://127.0.0.1:${port}/game${i + 1}`, groupId: i < 3 ? 'g1' : 'g2', zoom: 1 })),
    ui: { activeId: 'a1', mode: 'tabs', tourDone: true, gridScope: 'all' } }));
  require('../src/boot.js');
  (async () => {
    const { BrowserWindow } = require('electron'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let w; for (let i = 0; i < 100 && !w; i++) { w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'MultiHunt'); await sleep(100); }
    w.setContentSize(1440, 900);
    const js = (c) => w.webContents.executeJavaScript(c);
    const shot = async (name) => { await sleep(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await w.webContents.capturePage()).toPNG()); console.log('ok', name); };
    await sleep(1500);
    await js(`(() => { const f = document.getElementById('gateLogin'); f.email.value='jogador@email.com'; f.password.value='x'; f.requestSubmit(); })()`);
    await sleep(9000);
    // histórico local para lucro real / gráficos
    console.log('setup:', await js(`(() => { try { const t = Tools.T(); t.history = t.history || {}; for (const a of cfg.accounts) { const c = Chars.record(a.id); if (!c || !c.name) continue;
      for (let d = 1; d <= 6; d++) { const h = t.history[c.name] || (t.history[c.name] = { days: {} }); h.days = h.days || {}; h.days[new Date(Date.now() - d * 864e5).toLocaleDateString('sv-SE')] = { lvl: c.level - Math.floor(d / 3), gain: 2.1e6 + d * 2e5, loot: 900000 + d * 50000, waste: 260000, huntMs: (4 + d % 3) * 3600e3, kills: 1800 }; }
      Extras.recordSession({ name: c.name, level: c.level, analyzer: { startedAt: Date.now() - 50 * 3600e3, durationMs: 3 * 3600e3, experience: 3.4e6, lootValue: 1.4e6, waste: 420000, kills: 1300 }, huntInfo: { name: 'Ruínas de Kael', tierName: 'Grande', mode: 'solo' } }, Date.now() - 47 * 3600e3); }
      t.dailyCustom = ['Coletar recompensa diária']; t.goals = { Arkanis: 230, 'Arkanis:from': 214 };
      Chars.pushAlert('a3', 'staminaCheia', 'Torvak está com a stamina cheia (12 h): hora de trocar e caçar com ele', true);
      Chars.pushAlert('a2', 'stamina', 'Lyra Ventobravo: restam 30 min de stamina', true);
      Chars.pushAlert('a1', 'boss', 'Arkanis: boss Gorthak, o Devorador disponível');
      Chars.pushAlert('a4', 'leilao', 'Coroa do dragão: venda a 1.690.000, 9% abaixo da média de 7 dias', true);
      Chars.pushAlert('a1', 'nivel', 'Arkanis subiu para o nível 214');
      Chars.pushAlert('a4', 'cacada', 'Selene Noctis: a caçada Pântano Sombrio terminou', true);
      t.auction.items.push({ name: 'Coroa do dragão', range: '7d' }, { name: 'Arco élfico' }, { name: 'Armadura de escamas', range: '30d', alertDropPct: 15, alertSellBelow: 90000 });
      return 'ok ' + cfg.accounts.map((a) => (Chars.record(a.id) || {}).name).join(','); } catch (e) { return 'ERRO ' + e.stack; } })()`));
    await shot('tabs');
    await js(`document.querySelector('#viewMode [data-mode=quad]').click()`); await shot('grid');
    await js(`document.querySelector('#viewMode [data-mode=pip3]').click()`); await shot('pip3');
    await js(`document.querySelector('#viewMode [data-mode=tabs]').click(); document.getElementById('btnToolHunt').click()`); await sleep(800); await js(`document.querySelector('#toolsBody').scrollTop = 0`); await shot('hunt');
    await js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].find((h) => /elemento/i.test(h.textContent)); h && h.closest('.card').scrollIntoView(); })()`); await shot('hunt2');
    await js(`document.getElementById('btnToolAuction').click()`); await sleep(500); await js(`document.querySelector('[data-act=refreshAll]').click()`); await sleep(3000); await shot('auction');
    await js(`document.querySelector('#toolsBody').scrollTop = 420`); await shot('auction2');
    await js(`document.getElementById('btnToolChars').click()`); await sleep(1500); await js(`document.querySelector('#toolsBody').scrollTop = 0`); await shot('accounts');
    const scrollTo = (txt) => js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].filter((h) => h.textContent.includes(${JSON.stringify(txt)})).pop(); if (h) h.closest('.card').scrollIntoView(); return !!h; })()`);
    for (const [txt, name] of [['Planejador', 'planner'], ['Lista diária', 'daily'], ['Lucro real', 'profit'], ['Meta de nível', 'goal'], ['Loot valioso', 'loot'], ['Bestiary', 'bestiary'], ['Bosses', 'bosses'], ['Equipamento', 'equip'], ['Magias', 'spells'], ['comunidade', 'compare']]) {
      console.log(name, await scrollTo(txt)); await shot(name);
    }
    await js(`document.getElementById('btnToolAlerts').click()`); await sleep(800); await shot('alerts');
    await js(`document.getElementById('btnToolsClose').click()`); await shot('clean');
    app.exit(0);
  })().catch((e) => { console.error(e); app.exit(1); });
});
