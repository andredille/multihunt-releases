// Captura de tela com dados falsos (plano pago): equipamento estilo inventário e painéis na barra lateral.
'use strict';
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
process.env.MULTIHUNT_TEST_PUBKEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mhv-'));
app.setPath('userData', userData);
const lic = (did) => { const p = { v: 1, sub: 'u', email: 'voce@email.com', plan: 'pro', planName: 'Registrado', maxAccounts: 4, features: ['tabs', 'grid', 'pip'], until: '2027-11-24T00:00:00Z', sid: 's', did, iat: Date.now(), exp: Date.now() + 7e6 };
  const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.sign(null, Buffer.from(b), privateKey).toString('base64url'); };
const BRIDGE = `(() => { if (window.__huntera) return;
  const ic = (col) => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = col; x.fillRect(6, 6, 20, 20); x.fillStyle = '#fff8'; x.fillRect(10, 10, 6, 6); return c.toDataURL(); };
  const n = document.title.includes('2') ? 'Druida Sombrio' : 'Elara';
  window.__huntera = { refreshBosses() { return true; }, async market(names) { const items = {}; for (const n of names) items[n] = { itemId: 9, name: n, icon: ic('#c93'), info: { slot: 'weapon', attack: 40, elementalDamage: 8, elementalType: 'ice', defense: 18, skillBonuses: { axe: 2 }, protection: { fire: 5 }, imbuementSlots: 2, classification: 3, weight: 7000, twoHanded: true }, buy: [{ price: 95000, qty: 2 }], sell: [{ price: 120000, qty: 1 }] }; return { ok: true, items, catalog: names }; }, snapshot() { return { ready: true, logged: true, at: Date.now(), name: n, vocation: 'Elder Druid', level: 105, health: 900, maxHealth: 1000, mana: 3000, maxMana: 3500,
    staminaMs: 9.5 * 3600e3, staminaDraining: true, experience: 5e6, experienceNeeded: 8e6, skills: { fist: 10, club: 10, sword: 12, axe: 10, distance: 10, shielding: 28 }, skillProgress: { sword: 21, shielding: 81 }, skillProgressNeeded: { fist: 100, club: 100, sword: 100, axe: 100, distance: 100, shielding: 100 }, magicLevel: 96, magicProgress: 77, magicProgressNeeded: 100, combat: {}, gold: 1000,
    equipment: { helmet: { name: 'batwing hat', itemId: 1, iconId: 1, tier: 0 }, armor: { name: 'focus cape', itemId: 2, iconId: 2, tier: 2, imbuementSlots: 2, imbuements: [{ slot: 0, category: 'mana' }] },
      legs: { name: 'plate legs', itemId: 3, iconId: 3 }, boots: { name: 'boots of haste', itemId: 4, iconId: 4, tier: 1 }, shield: { name: 'spellbook of mind control', itemId: 5, iconId: 5, imbuementSlots: 1, imbuements: [] },
      weapon: { name: 'wand of voodoo', itemId: 6, iconId: 6, tier: 3, elementalType: 'death', imbuementSlots: 3, imbuements: [{ slot: 0, category: 'damage' }, { slot: 1, category: 'life' }] }, backpack: { name: 'backpack', itemId: 7, iconId: 7 } },
    icons: { 1: ic('#7a5'), 2: ic('#57c'), 3: ic('#999'), 4: ic('#c84'), 5: ic('#a4a'), 6: ic('#4aa'), 7: ic('#963'), 3091: ic('#555'), 3055: ic('#555'), 25977: ic('#555') },
    placeholders: { amulet: 3055, ring: 3091, ammo: 25977 },
    actionBar: [{ kind: 'potion', id: 'strong-mana-potion' }, { kind: 'spell', id: 'death-strike' }, { kind: 'rune', id: 'stone-shower-rune' }, { kind: 'spell', id: 'intense-healing' }], knownSpells: ['death-strike'], hunt: { name: 'Orc Fortress', monsters: [{ name: 'Orc', elements: { earth: 110, death: 108, holy: 100, fire: 100, ice: 100, energy: 78, physical: 100 } }, { name: 'Orc Spearman', elements: { earth: 110, death: 108, energy: 78 } }] },
    actionIcons: { 'spell:death-strike': ic('#a33'), 'rune:stone-shower-rune': ic('#6a3'), 'potion:strong-mana-potion': ic('#33c') },
    lootIntel: { at: Date.now(), boost: { bossId: 'ab', endsAt: Date.now() + 5 * 3600e3, lootBonusPercent: 50 },
      hunts: [{ id: 'orc-fortress', name: 'Orc Fortress', tiers: [{ tier: 0, name: 'Pequena', monsterCount: 2, loot: [{ itemId: 3381, rarity: 'rare' }] }, { tier: 1, name: 'Média', monsterCount: 4, loot: [{ itemId: 3381, rarity: 'rare' }, { itemId: 3388, rarity: 'very-rare' }] }] },
        { id: 'cyclopolis', name: 'Cyclopolis', tiers: [{ tier: 0, name: 'Pequena', monsterCount: 3, loot: [{ itemId: 3319, rarity: 'semi-rare' }] }] }],
      quests: [{ id: 'annihilator', name: 'The Annihilator', minLevel: 100, staminaMin: 15, prizes: [3388, 3288, 3319], missions: 1 }, { id: 'soul', name: 'The Soul War', minLevel: 250, staminaMin: 30, prizes: [3381], missions: 3 }],
      items: { 3381: { name: 'crown armor', npc: 12000, auction: 25000 }, 3388: { name: 'demon armor', npc: 0, auction: 2500000 }, 3288: { name: 'magic sword', npc: 0, auction: 900000 }, 3319: { name: 'stonecutter axe', npc: 0, auction: 1200000 } } },
    actionIcons: Object.assign({ 'item:3388': ic('#a22'), 'item:3381': ic('#cc3'), 'item:3319': ic('#888'), 'item:3288': ic('#39c') }, {}),
    bossCatalog: [{ id: 'lice', name: 'The Lord of the Lice', minLevel: 150, staminaMin: 10, kills: { count: 2500, each: true, monsters: ['demon', 'vexclaw'] }, bosses: [] }, { id: 'plag', name: 'Plagirath', minLevel: 150, staminaMin: 10, kills: null, bosses: ['The Lord of the Lice'] }, { id: 'oberon', name: 'Grand Master Oberon', minLevel: 250, staminaMin: 10, kills: { count: 5000, each: false, monsters: ['falcon knight'] }, bosses: [] }, { id: 'ab', name: 'Abyssador', minLevel: 100, staminaMin: 10, kills: null, bosses: [] }], analyzer: { startedAt: Date.now() - 3600e3, durationMs: 3600e3, kills: 300, experience: 92000, rawExperience: 80000, lootValue: 60000, waste: 15000 }, huntInfo: { id: 'orc-fortress', name: 'Orc Fortress', tier: 1, tierName: 'Média', monsterCount: 4, partySize: 1, mode: 'solo' },
    bosses: [{ bossId: 'lice', name: 'The Lord of the Lice', minLevel: 150, kills: 0, killsRequired: 2500, species: [{ name: 'Demon', kills: 1200 }, { name: 'Vexclaw', kills: 2500 }], locked: 'level', bossesMissing: [] }, { bossId: 'plag', name: 'Plagirath', minLevel: 150, locked: 'bosses', bossesMissing: ['The Lord of the Lice'], species: [], killsRequired: 0 }, { bossId: 'ab', name: 'Abyssador', minLevel: 100, locked: null, species: [], killsRequired: 0, bossesMissing: [] }, { bossId: 'oberon', name: 'Grand Master Oberon', minLevel: 100, locked: 'cooldown', availableInMs: 7200e3, species: [], killsRequired: 0, bossesMissing: [] }], quests: [{ name: 'The Annihilator', minLevel: 100, completed: false, missions: [], prizes: [] }], bestiaryAll: [], look: {}, portrait: null }; } }; })();`;
const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
  const j = b ? JSON.parse(b) : {}; const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/api/app/version')) return send({ version: '1.0.0' });
  if (req.url === '/api/app/refresh' || req.url === '/api/app/login') return send({ refreshToken: 'r', sessionId: 's', license: lic(j.device.id), user: { email: 'voce@email.com' } });
  if (req.url === '/api/app/premium') return send({ code: BRIDGE });
  if (req.url === '/api/app/backup') { global.BACKUP = j.data; return send({ ok: true, at: new Date().toISOString(), size: JSON.stringify(j.data).length }); }
  if (req.url === '/api/app/restore') return global.BACKUP ? send({ ok: true, data: global.BACKUP, updated_at: new Date().toISOString(), device_name: 'PC-TESTE' }) : (res.writeHead(404), res.end('{}'));
  if (req.url === '/api/app/auction') {
    global.AUC = (global.AUC || []).concat([j.action + (j.offers ? ':' + j.offers.length : '') + (j.range ? ':' + j.range : '')]);
    if (j.action === 'history') {
      const now = Date.now(), H = 3600e3;
      const pts = j.range === '30d' ? Array.from({ length: 20 }, (_, i) => ({ d: new Date(now - (20 - i) * 864e5).toISOString().slice(0, 10), s: 50000 + i * 400, b: 41000 + i * 300, r: 46000, sMin: 48000, sMax: 56000 }))
        : Array.from({ length: j.range === '7d' ? 160 : 23 }, (_, i) => ({ t: Math.floor((now - ((j.range === '7d' ? 160 : 23) - i) * H) / H) * H, s: 52000 + Math.round(Math.sin(i / 3) * 3000), b: 43000 + Math.round(Math.cos(i / 4) * 2000), r: 47000 }));
      return send({ range: j.range, items: (j.names || []).map((n, k) => ({ id: 3000 + k, name: n, points: pts })) });
    }
    return send({ ok: true, saved: (j.offers || []).length, refsNeeded: false });
  }
  if (req.url === '/api/app/telegram') {
    global.TG = (global.TG || []).concat([j.action]);
    if (j.action === 'status') return send({ available: true, bot: 'MultiHuntAlertasBot', linked: true, username: 'andre', prefs: { kinds: { bestiary: false }, quietFrom: 23, quietTo: 7 } });
    if (j.action === 'notify') { global.TGN = (global.TGN || []).concat(j.items); return send({ sent: j.items.length }); }
    return send({ ok: true });
  }
  if (req.url === '/api/app/error-report') { global.ERRS = (global.ERRS || []).concat(j.reports); return send({ ok: true, saved: j.reports.length }); }
  if (req.url === '/api/app/hunt-samples') { global.SAMPLES = (global.SAMPLES || 0) + j.samples.length; return send({ ok: true, saved: j.samples.length }); }
  if (req.url === '/api/app/hunt-stats') return send({ at: Date.now(), rows: [
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 0, tier_name: 'Pequena', monster_count: 2, mode: 'solo', samples: 40, players: 12, hours: 55, avg_level: 90, min_level: 60, max_level: 130, avg_party: 1, xp_h: 70000, raw_xp_h: 60000, loot_h: 45000, waste_h: 12000, profit_h: 33000 },
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 1, tier_name: 'Média', monster_count: 4, mode: 'solo', samples: 25, players: 9, hours: 31, avg_level: 110, min_level: 80, max_level: 150, avg_party: 1, xp_h: 95000, raw_xp_h: 82000, loot_h: 61000, waste_h: 16000, profit_h: 45000 },
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 1, tier_name: 'Média', monster_count: 4, mode: 'party', samples: 14, players: 11, hours: 20, avg_level: 120, min_level: 90, max_level: 160, avg_party: 3.2, xp_h: 140000, raw_xp_h: 120000, loot_h: 52000, waste_h: 20000, profit_h: 32000 },
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 1, tier_name: 'Média', monster_count: 4, mode: 'party', samples: 1, players: 1, hours: 1, avg_level: 1, min_level: 1, max_level: 1, avg_party: 1, xp_h: 0, raw_xp_h: 0, loot_h: 0, waste_h: 0, profit_h: 0, _skip: true },
    { hunt_id: 'cyclopolis', hunt_name: 'Cyclopolis', tier: 0, tier_name: 'Pequena', monster_count: 3, mode: 'solo', samples: 30, players: 10, hours: 41, avg_level: 100, min_level: 70, max_level: 140, avg_party: 1, xp_h: 110000, raw_xp_h: 95000, loot_h: 80000, waste_h: 25000, profit_h: 55000 }
  ].filter((r) => !r._skip), party: [
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 1, tier_name: 'Média', party_vocs: 'DKSS', samples: 6, players: 5, avg_party_level: 130, xp_h: 160000, loot_h: 60000, profit_h: 35000 },
    { hunt_id: 'orc-fortress', hunt_name: 'Orc Fortress', tier: 1, tier_name: 'Média', party_vocs: 'DKP', samples: 4, players: 4, avg_party_level: 115, xp_h: 120000, loot_h: 50000, profit_h: 30000 }
  ] });
  if (req.url.startsWith('/game')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<title>' + req.url + '</title><body style="background:#223">jogo</body>'); }
  send({}); }); });
srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port; process.env.MULTIHUNT_API = `http://127.0.0.1:${port}`;
  const g = 'g1';
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ version: 1, groups: [{ id: g, name: 'Geral', color: '#f0a63a' }],
    accounts: [1, 2, 3, 4].map((i) => ({ id: 'a' + i, name: 'Conta ' + i, url: `http://127.0.0.1:${port}/game${i}`, groupId: g, zoom: 1 })), ui: { activeId: 'a1', mode: 'tabs' } }));
  require('../src/boot.js');
  (async () => {
    const { BrowserWindow } = require('electron'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let w; for (let i = 0; i < 100 && !w; i++) { w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'MultiHunt'); await sleep(100); }
    await sleep(1500);
    const js = (c) => w.webContents.executeJavaScript(c);
    await js(`(() => { const f = document.getElementById('gateLogin'); f.email.value='voce@email.com'; f.password.value='x'; f.requestSubmit(); })()`);
    await sleep(9000);
    await js(`document.querySelector('#tour [data-tour=next]').click(); document.querySelector('#tour [data-tour=next]').click()`); await sleep(400);
    console.log('tutorial aberto:', await js(`!document.getElementById('tour').hidden`));
    fs.writeFileSync('/tmp/mh-tour.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#tour [data-tour=skip]').click()`);
    console.log('sem barra de endereço:', await js(`!document.getElementById('urlBar') && !document.getElementById('btnBack')`));
    await js(`window.api.reportError({ kind: 'renderer', message: 'erro de teste', stack: 'at teste' })`);
    await js(`Tools.T().auction.items.push({ name: 'naga axe' }); document.getElementById('btnToolAuction').click()`);
    await sleep(1500);
    console.log('histórico da comunidade (24h):', await js(`(Tools.T().auction.items[0].shared || {})['24h'] ? Tools.T().auction.items[0].shared['24h'].points.length : 'nada'`));
    fs.writeFileSync('/tmp/mh-auction-shared.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.querySelector('[data-act=refreshAll]').click()`);
    await sleep(2000);
    fs.writeFileSync('/tmp/mh-auction.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.getElementById('btnToolHunt').click()`);
    await sleep(800);
    fs.writeFileSync('/tmp/mh-hunt.png', (await w.webContents.capturePage()).toPNG());
    fs.writeFileSync('/tmp/mh-hunt2.png', (await w.webContents.capturePage()).toPNG());
    await js(`Backup.save(true)`); await sleep(800);
    console.log('backup contas:', global.BACKUP && global.BACKUP.accounts.length, 'sem ícones:', !(global.BACKUP && global.BACKUP.tools && global.BACKUP.tools.icons));
    await js(`document.getElementById('btnToolChars').click()`);
    await js(`document.querySelector('#toolsBody').scrollTop = 0`); await sleep(1500);
    const img = await w.webContents.capturePage(); fs.writeFileSync('/tmp/mh-visual.png', img.toPNG());
    await js(`document.getElementById('btnToolsClose').click(); document.querySelector('#viewMode [data-mode=quad]').click()`); await sleep(600);
    fs.writeFileSync('/tmp/mh-quad.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#viewMode [data-mode=pip3]').click()`); await sleep(600);
    fs.writeFileSync('/tmp/mh-pip3.png', (await w.webContents.capturePage()).toPNG());
    const before = await js('cfg.ui.activeId');
    await js(`document.querySelector('.pane.thumb .pip-cover').click()`); await sleep(400);
    console.log('troca de foco 1+3:', before !== await js('cfg.ui.activeId'), 'miniaturas:', await js(`document.querySelectorAll('.pane.thumb').length`));
    await js(`document.querySelector('#viewMode [data-mode=pip1]').click()`); await sleep(600);
    fs.writeFileSync('/tmp/mh-pip1.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#viewMode [data-mode=tabs]').click(); document.getElementById('btnToolChars').click()`); await sleep(800);
    console.log('miniaturas 1+1:', await js(`document.querySelectorAll('.pane.thumb').length`), '2x2 visíveis:', 4);
    await js(`document.querySelector('#toolsBody .card:nth-of-type(3)').scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-visual2.png', (await w.webContents.capturePage()).toPNG());
    await js(`[...document.querySelectorAll('#toolsBody h4')].find((h) => h.textContent.includes('Loot')).scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-loot.png', (await w.webContents.capturePage()).toPNG());
    await js(`[...document.querySelectorAll('#toolsBody h4')].find((h) => h.textContent.includes('comunidade')).scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-compare.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.querySelector('.scrollbox').scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-visual3.png', (await w.webContents.capturePage()).toPNG());
    await js(`(() => { const t = Tools.T(); const n = Chars.record(cfg.ui.activeId).name; t.history[n].days[new Date(Date.now() - 86400000).toLocaleDateString('sv-SE')] = { lvl: 104, gain: 900000, loot: 400000, waste: 120000, huntMs: 5 * 3600e3, kills: 1500 };
      Extras.recordSession({ name: n, level: 104, analyzer: { startedAt: Date.now() - 30 * 3600e3, durationMs: 2 * 3600e3, experience: 240000, lootValue: 150000, waste: 30000, kills: 600 }, huntInfo: { name: 'Cyclopolis', tierName: 'Pequena', mode: 'solo' } }, Date.now() - 28 * 3600e3);
      Tools.T().dailyCustom = ['Recompensa diária']; Tools.render(); })()`); await sleep(400);
    await js(`[...document.querySelectorAll('#toolsBody h4')].filter((h) => h.textContent.includes('Lista diária')).pop().scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-daily.png', (await w.webContents.capturePage()).toPNG());
    await js(`[...document.querySelectorAll('#toolsBody h4')].find((h) => h.textContent.includes('Meta de nível')).scrollIntoView()`); await sleep(300);
    fs.writeFileSync('/tmp/mh-goal.png', (await w.webContents.capturePage()).toPNG());
    console.log('lista diária itens:', await js(`Extras.dailyItems(Chars.record(cfg.ui.activeId)).map((i) => i.key + (i.done ? '✓' : '')).join(', ')`));
    console.log('lucro real linhas:', await js(`Extras.profitRows(Chars.record(cfg.ui.activeId).name).map((r) => r.hunt + ' ' + Math.round(r.realH)).join(' | ')`));
    console.log('xp até lv 115:', await js(`Math.round(Extras.xpToLevel(Chars.record(cfg.ui.activeId), 115).total)`));
    await js(`showHelp(); 1`); await sleep(400);
    fs.writeFileSync('/tmp/mh-help.png', (await w.webContents.capturePage()).toPNG());
    await js(`document.getElementById('modalCancel').click(); handleShortcut('lite'); handleShortcut('focusAudio')`); await sleep(1500);
    console.log('modo leve/ som em foco:', await js(`[cfg.ui.lite, cfg.ui.focusAudio, [...panes.values()].filter((p) => p.liteKey).length, [...panes.entries()].filter(([id, p]) => p.wv && p.wv.isAudioMuted()).length]`));
    await js(`handleShortcut('mode3')`); await sleep(300); console.log('Ctrl+Shift+3 =', await js('cfg.ui.mode'));
    await js(`Tools.flushHunts()`); await sleep(800); console.log('amostras enviadas:', global.SAMPLES || 0);
    console.log(await js(`[document.querySelectorAll('.pd-slot').length, document.querySelectorAll('#sideInfo .sd-row').length, document.querySelectorAll('.pd-tier').length]`));
    await js(`Chars.pushAlert(cfg.ui.activeId, 'nivel', 'Elara subiu para o nível 106'); Chars.pushAlert(cfg.ui.activeId, 'bestiary', 'fase do bestiary'); document.getElementById('btnToolAlerts').click()`); await sleep(600);
    fs.writeFileSync('/tmp/mh-telegram.png', (await w.webContents.capturePage()).toPNG());
    await sleep(31000); console.log('leilão:', (global.AUC || []).join(',')); console.log('telegram ações:', (global.TG || []).join(','), '| enviados:', (global.TGN || []).map((x) => x.kind + ':' + x.text + '@' + x.account).join(' | ')); console.log('erros enviados:', (global.ERRS || []).map((e) => e.kind + ':' + e.message + ' ' + (e.stack || '').slice(0, 300)).join(' | '));
    app.exit(0);
  })().catch((e) => { console.error(e); app.exit(1); });
});
