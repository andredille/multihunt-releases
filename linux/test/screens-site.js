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
const OUT = '/tmp/shots-site'; fs.mkdirSync(OUT, { recursive: true });
const lic = (did) => { const p = { v: 1, sub: 'u', email: 'jogador@email.com', plan: 'pro', planName: 'Registrado', maxAccounts: 10, features: ['tabs', 'grid', 'pip'], until: '2027-11-24T00:00:00Z', sid: 's', did, iat: Date.now(), exp: Date.now() + 7e6 };
  const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.sign(null, Buffer.from(b), privateKey).toString('base64url'); };

// ---------------------------------------------------------------- dados REAIS lidos do jogo (nomes trocados)
// /tmp/realcap.json: leitura do estado do jogo de um personagem, com o nome substituído aqui.
// /tmp/real/g*.{png,jpg}: telas reais do jogo (o nome desenhado no mapa já foi trocado).
const CAP = JSON.parse(fs.readFileSync('/tmp/realcap.json', 'utf8'));
const REAL = CAP.D;
const CATALOG = Object.fromEntries(REAL.huntCatalog.map((h) => [h.name, h.monsters]));
const CHARS = [
  { name: 'Arkanis', voc: 'Elder Druid', lv: REAL.level, st: REAL.staminaMs / 3600e3, hunting: true, hunt: REAL.hunt.name, real: true, scene: 'g1m.png' },
  { name: 'Lyra Ventobravo', voc: 'Royal Paladin', lv: 97, st: 2.1, hunting: true, hunt: 'Cyclop Hills', scene: 'g3.jpg', xp: 205000, loot: 52000, waste: 21000 },
  { name: 'Torvak', voc: 'Elite Knight', lv: 131, st: 12, hunting: false, scene: 'g2.jpg' },
  { name: 'Selene Noctis', voc: 'Master Sorcerer', lv: 74, st: 7.4, hunting: true, hunt: 'Orc Fortress', scene: 'g4.jpg', xp: 120000, loot: 38000, waste: 24000 }
];
// loot possível (tabela do jogo) e progresso de quests para as imagens
{
  const li = REAL.lootIntel; const hunts = {};
  for (const h of li.hunts) {
    const ids = [3031, 3577]; const names = { 3031: 'gold coin', 3577: 'meat' };
    for (const t of h.tiers) for (const l of t.loot) { if (!ids.includes(l.itemId)) ids.push(l.itemId); names[l.itemId] = (li.items[l.itemId] || {}).name || 'item'; }
    const tiers = {}; for (const t of h.tiers) tiers[t.name] = [[0, 'common'], [1, 'uncommon'], ...t.loot.map((l) => [ids.indexOf(l.itemId), l.rarity])];
    hunts[h.name] = { items: ids.map((i) => [i, names[i]]), tiers };
  }
  REAL.lootTables = { hunts, bosses: {} };
  const q = REAL.quests;
  if (q[0]) Object.assign(q[0], { completed: true, prizeTaken: q[0].prizes[1] || q[0].prizes[0], missions: q[0].missions.map((m) => ({ ...m, done: true })) });
  if (q[1]) { q[1].missions = q[1].missions.length > 1 ? q[1].missions.map((m, i) => ({ ...m, done: i === 0 })) : [{ kind: 'kills', name: 'Caçar os guardiões', done: true, kills: 300, count: 300, species: ['Orc Warrior'], hunts: ['Orc Fortress'] }, { kind: 'run', name: 'Sala do chefe', done: false, locked: null }]; }
  if (q[2] && q[1]) q[2].missions = [{ kind: 'quest', name: 'Pré-requisito', quest: 'q1', questName: q[1].name, done: false }, ...q[2].missions];
}
const RENAME = (o) => JSON.parse(JSON.stringify(o).split(REAL.name).join('Arkanis'));
const SNAPS = CHARS.map((c, i) => {
  const base = RENAME(REAL);
  const s = Object.assign({}, base, { ready: true, logged: true, name: c.name, vocation: c.voc.split(' ').pop().toLowerCase(), level: c.lv, staminaMs: c.st * 3600e3, staminaDraining: c.hunting,
    icons: CAP.icons, actionIcons: CAP.actionIcons, placeholders: { helmet: 3351, armor: 3357, legs: 3557, boots: 3552, weapon: 3264, shield: 3410, amulet: 3055, ring: 3091, ammo: 25977 } });
  if (!c.real) {
    s.health = 600 + c.lv * 8; s.maxHealth = s.health; s.mana = 300 + c.lv * 12; s.maxMana = s.mana;
    s.experience = Math.round(base.experience * (0.3 + i * 0.15)); s.experienceNeeded = Math.round(base.experienceNeeded * c.lv / REAL.level);
    if (c.hunt) {
      const mons = CATALOG[c.hunt] || [];
      s.hunt = { id: c.hunt, name: c.hunt, pull: null, monsters: mons.map((m) => ({ name: m.name, elements: m.elements, kills: 800 })) };
      s.huntInfo = { id: c.hunt, name: c.hunt, tier: null, tierName: null, monsterCount: null, partySize: 1, mode: 'solo' };
      const h = 1.4 + i * 0.6;
      s.analyzer = { startedAt: Date.now() - h * 3600e3, durationMs: h * 3600e3, kills: Math.round(900 * h), experience: Math.round(c.xp * h), lootValue: Math.round(c.loot * h), waste: Math.round(c.waste * h) };
    } else { s.hunt = null; s.huntInfo = null; s.analyzer = null; }
  }
  return s;
});
const BRIDGE = `(() => { if (window.__huntera) return;
  const SNAPS = ${JSON.stringify(SNAPS)};
  const idx = Math.max(0, Number((document.title.match(/game(\\d)/) || [0, 1])[1]) - 1);
  const ICONS = SNAPS[0].icons;
  const PRICE = { 'elite draken helmet': 11689, 'yalahari mask': 8864, 'royal scale robe': 11687 };
  const REF = ${JSON.stringify(Object.fromEntries(Object.entries(REAL.lootIntel.items).map(([k, v]) => [v.name, v.auction])))};
  window.__huntera = { refreshBosses() { return true; }, auctionRefs() { return []; },
    async market(names) { const items = {}; for (const n of names) { const k = n.toLowerCase(); const v = REF[k] || 100000; const id = PRICE[k];
        items[n] = { itemId: id, name: k, icon: ICONS[id] || null, info: {}, buy: [{ price: Math.round(v * 0.86), qty: 2 }, { price: Math.round(v * 0.82), qty: 4 }], sell: [{ price: Math.round(v * 1.04), qty: 1 }, { price: Math.round(v * 1.09), qty: 2 }] }; }
      return { ok: true, items, catalog: names }; },
    snapshot() { return Object.assign({}, SNAPS[idx], { at: Date.now() }); } }; })();`;

// ---------------------------------------------------------------- tela do jogo: imagem real (nome trocado)
const GAME = (i) => `<!doctype html><title>game${i}</title><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}img{width:100%;height:100%;object-fit:cover;object-position:center top;display:block}</style><img src="/scene/${CHARS[i - 1].scene}">`;

const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
  const j = b ? JSON.parse(b) : {}; const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/api/app/version')) return send({ version: '1.0.0' });
  if (req.url === '/api/app/refresh' || req.url === '/api/app/login') return send({ refreshToken: 'r', sessionId: 's', license: lic(j.device.id), user: { email: 'jogador@email.com' } });
  if (req.url === '/api/app/premium') return send({ code: BRIDGE });
  if (req.url === '/api/app/auction') {
    if (j.action === 'history') {
      const now = Date.now(), H = 3600e3, base = Object.fromEntries(Object.values(REAL.lootIntel.items).map((v) => [v.name, v.auction]));
      return send({ range: j.range, items: (j.names || []).map((n, k) => { const v = base[n.toLowerCase()] || 100000; const N = j.range === '7d' ? 160 : 23;
        const pts = j.range === '30d' ? Array.from({ length: 28 }, (_, i) => ({ d: new Date(now - (28 - i) * 864e5).toISOString().slice(0, 10), s: Math.round(v * (1.08 - i * 0.004 + Math.sin(i / 2) * 0.03)), b: Math.round(v * (0.86 - i * 0.002)), r: Math.round(v * 0.95), sMin: Math.round(v * 0.98), sMax: Math.round(v * 1.15) }))
          : Array.from({ length: N }, (_, i) => ({ t: Math.floor((now - (N - i) * H) / H) * H, s: Math.round(v * (1.02 + Math.sin(i / 3 + k) * 0.05)), b: Math.round(v * (0.84 + Math.cos(i / 4 + k) * 0.03)), r: Math.round(v * 0.95) }));
        return { id: 100 + k, name: n, points: pts }; }) });
    }
    return send({ ok: true, saved: 0, refsNeeded: false });
  }
  if (req.url === '/api/app/drops') {
    const items = (REAL.lootTables.hunts['Rotworm Caves'] || { items: [] }).items;
    const hitsBy = { 3031: 0.62, 3577: 0.18 };
    const detail = j.kind === 'hunt' && j.key ? { kills: 48210, users: 7, mons: { Rotworm: 38100, 'Carrion Worm': 10110 }, items: items.filter((x, k) => k < 4).map(([id, n], k) => { const r = hitsBy[id] ?? [0.024, 0.011, 0.006, 0.0007][k % 4]; return { id, n, hits: Math.round(48210 * r), qty: Math.round(48210 * r * (id === 3031 ? 14.6 : 1)) }; }) } : null;
    return send({ list: [{ key: 'Rotworm Caves', kills: 48210, users: 7 }, { key: 'Cyclop Hills', kills: 21880, users: 4 }, { key: 'Orc Fortress', kills: 30410, users: 5 }], detail });
  }
  if (req.url === '/api/app/telegram') return send(j.action === 'status' ? { available: true, bot: 'MultiHuntAlertasBot', linked: true, username: 'arkanis', prefs: { kinds: {}, quietFrom: 23, quietTo: 7 } } : { ok: true, sent: 1 });
  if (req.url === '/api/app/hunt-stats') { const row = (h, mode, xp, loot, waste, lv, n) => ({ hunt_id: h, hunt_name: h, tier: null, tier_name: null, monster_count: null, mode, samples: n, players: Math.round(n / 2.5), hours: n * 1.8, avg_level: lv, min_level: lv - 25, max_level: lv + 30, avg_party: mode === 'party' ? 3.4 : 1, xp_h: xp, raw_xp_h: Math.round(xp * 0.85), loot_h: loot, waste_h: waste, profit_h: loot - waste });
    return send({ at: Date.now(), rows: [row('Rotworm Caves', 'solo', 155000, 21000, 27000, 105, 58), row('Cyclop Hills', 'solo', 210000, 61000, 22000, 112, 44), row('Orc Fortress', 'solo', 265000, 83000, 31000, 128, 39), row('Orc Fortress', 'party', 390000, 74000, 36000, 135, 21), row('Dwarf Mines', 'solo', 185000, 44000, 19000, 98, 51), row('Minotaur Maze', 'solo', 175000, 52000, 18000, 92, 33)],
      party: [{ hunt_id: 'Orc Fortress', hunt_name: 'Orc Fortress', tier: null, tier_name: null, party_vocs: 'DKPS', samples: 9, players: 12, avg_party_level: 138, xp_h: 420000, loot_h: 80000, profit_h: 42000 }] }); }
  const sc = req.url.match(/^\/scene\/([\w.]+)$/);
  if (sc) { res.writeHead(200, { 'content-type': sc[1].endsWith('.png') ? 'image/png' : 'image/jpeg' }); return res.end(fs.readFileSync('/tmp/real/' + sc[1])); }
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
      for (let d = 1; d <= 6; d++) { const h = t.history[c.name] || (t.history[c.name] = { days: {} }); h.days = h.days || {}; h.days[new Date(Date.now() - d * 864e5).toLocaleDateString('sv-SE')] = { lvl: c.level - Math.floor(d / 3), gain: 900000 + d * 60000, loot: 160000 + d * 9000, waste: 190000, huntMs: (4 + d % 3) * 3600e3, kills: 2400 }; }
      Extras.recordSession({ name: c.name, level: c.level, analyzer: { startedAt: Date.now() - 50 * 3600e3, durationMs: 3 * 3600e3, experience: 3 * 190000, lootValue: 3 * 52000, waste: 3 * 21000, kills: 1300 }, huntInfo: { name: 'Cyclop Hills', mode: 'solo' } }, Date.now() - 47 * 3600e3);
        Extras.recordSession({ name: c.name, level: c.level, analyzer: { startedAt: Date.now() - 30 * 3600e3, durationMs: 2.5 * 3600e3, experience: 2.5 * 150000, lootValue: 2.5 * 18000, waste: 2.5 * 26000, kills: 2100 }, huntInfo: { name: 'Rotworm Caves', mode: 'solo' } }, Date.now() - 27 * 3600e3); }
      t.drops = t.drops || { hunts: {} }; t.drops.hunts['Rotworm Caves'] = { name: 'Rotworm Caves', tier: '', kills: 5730, ms: 9130238, first: Date.now() - 864e5, last: Date.now(), mons: { Rotworm: 4580, 'Carrion Worm': 1150 }, items: { 3031: { n: 'gold coin', qty: 52300, hits: 3540, v: 1 }, 3577: { n: 'meat', qty: 1020, hits: 1020, v: 2 } } };
      t.dailyCustom = ['Coletar recompensa diária']; t.goals = { Arkanis: 130, 'Arkanis:from': 110 };
      Chars.pushAlert('a3', 'staminaCheia', 'Torvak está com a stamina cheia (12 h): hora de trocar e caçar com ele', true);
      Chars.pushAlert('a2', 'stamina', 'Lyra Ventobravo: restam 30 min de stamina', true);
      Chars.pushAlert('a4', 'leilao', 'yalahari mask: venda a 10.250.000, 8% abaixo da média de 7 dias', true);
      Chars.pushAlert('a4', 'cacada', 'Selene Noctis: a caçada Orc Fortress terminou', true);
      Chars.pushAlert('a1', 'bestiary', 'Arkanis: Rotworm completou a fase do bestiary');
      Chars.pushAlert('a1', 'nivel', 'Arkanis subiu para o nível 113');
      t.auction.items.push({ name: 'Elite draken helmet', range: '7d' }, { name: 'Yalahari mask', alertDropPct: 10 }, { name: 'Royal scale robe', range: '30d', alertSellBelow: 5000000 });
      return 'ok ' + cfg.accounts.map((a) => (Chars.record(a.id) || {}).name).join(','); } catch (e) { return 'ERRO ' + e.stack; } })()`));
    await shot('tabs');
    await js(`document.querySelector('#viewMode [data-mode=quad]').click()`); await shot('grid');
    await js(`document.querySelector('#viewMode [data-mode=pip3]').click()`); await shot('pip3');
    await js(`document.querySelector('#viewMode [data-mode=tabs]').click(); document.getElementById('btnToolHunt').click()`); await sleep(800); await js(`document.querySelector('#toolsBody').scrollTop = 0`); await shot('hunt');
    await js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].find((h) => /elemento/i.test(h.textContent)); h && h.closest('.card').scrollIntoView(); })()`); await shot('hunt2');
    await js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].find((h) => /Drops da caçada/.test(h.textContent)); h && h.closest('.card').scrollIntoView(); return !!h; })()`); await sleep(1500);
    await js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].find((h) => /Drops da caçada/.test(h.textContent)); h && h.closest('.card').scrollIntoView(); })()`); await shot('drops');
    await js(`document.getElementById('btnToolAuction').click()`); await sleep(500); await js(`document.querySelector('[data-act=refreshAll]').click()`); await sleep(3000); await shot('auction');
    await js(`document.querySelector('#toolsBody').scrollTop = 420`); await shot('auction2');
    await js(`document.getElementById('btnToolChars').click()`); await sleep(1500); await js(`document.querySelector('#toolsBody').scrollTop = 0`); await shot('accounts');
    const scrollTo = (txt) => js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].filter((h) => h.textContent.includes(${JSON.stringify(txt)})).pop(); if (h) h.closest('.card').scrollIntoView(); return !!h; })()`);
    for (const [txt, name] of [['Planejador', 'planner'], ['Lista diária', 'daily'], ['Lucro real', 'profit'], ['Meta de nível', 'goal'], ['Loot valioso', 'loot'], ['Bestiary', 'bestiary'], ['Bosses', 'bosses'], ['Equipamento', 'equip'], ['Magias', 'spells'], ['comunidade', 'compare']]) {
      console.log(name, await scrollTo(txt)); await shot(name);
    }
    console.log('quests', await js(`(() => { const h = [...document.querySelectorAll('#toolsBody h4')].find((h) => /quests/.test(h.textContent)); if (!h) return false; const card = h.closest('.card'); card.scrollIntoView(); const box = card.querySelector('.scrollbox'); const q = [...box.querySelectorAll('h5')].find((x) => /^Quests/.test(x.textContent)); const keep = () => { const c2 = [...document.querySelectorAll('#toolsBody h4')].find((h) => /quests/.test(h.textContent)); if (!c2) return; const b2 = c2.closest('.card').querySelector('.scrollbox'); const q2 = [...b2.querySelectorAll('h5')].find((x) => /^Quests/.test(x.textContent)); if (q2) b2.scrollTop = q2.offsetTop - b2.offsetTop - 4; }; keep(); window.__keepQ = setInterval(keep, 50); return !!q; })()`)); await shot('quests'); await js('clearInterval(window.__keepQ)');
    await js(`document.getElementById('btnToolAlerts').click()`); await sleep(800); await shot('alerts');
    await js(`document.getElementById('btnToolsClose').click()`); await shot('clean');
    app.exit(0);
  })().catch((e) => { console.error(e); app.exit(1); });
});
