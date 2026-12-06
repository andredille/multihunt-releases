// Fase 3: resumo de cada conta/personagem (status, skills, equipamento, set e bosses).
// Lê o que o jogo mostra nas telas Personagem, Inventário, Bosses e Bosstiary.
// Somente leitura: nada é clicado nem enviado ao jogo.
'use strict';

const Chars = (() => {
  const VOCS = /^(Elder Druid|Druid|Elite Knight|Knight|Royal Paladin|Paladin|Master Sorcerer|Sorcerer|Exalted Monk|Monk)$/i;
  const VOC_LV = /^(Elder Druid|Druid|Elite Knight|Knight|Royal Paladin|Paladin|Master Sorcerer|Sorcerer|Exalted Monk|Monk)\s+LV\s*(\d+)$/i;
  const SKILLS = ['Fist Fighting', 'Club Fighting', 'Sword Fighting', 'Axe Fighting', 'Distance Fighting', 'Shielding', 'Magic Level'];
  const SLOTS = [
    ['capacete', 'Capacete'], ['armadura', 'Armadura'], ['calca', 'Calça'], ['bota', 'Bota'],
    ['escudo', 'Escudo'], ['arma', 'Arma'], ['colar', 'Colar'], ['anel', 'Anel']
  ];
  const vocCode = (v) => /knight/i.test(v) ? 'K' : /paladin/i.test(v) ? 'P' : /sorcerer/i.test(v) ? 'S' : /druid/i.test(v) ? 'D' : /monk/i.test(v) ? 'M' : null;
  const n = (s) => (s == null ? null : Number(String(s).replace(/\./g, '').replace(',', '.')));
  const esc2 = (s) => esc(s);
  let selected = null; // conta aberta no painel
  let lastEquipRaw = {};  // accountId -> saída bruta da leitura do inventário (para diagnóstico)
  let lastText = {};      // accountId -> último texto lido (para diagnóstico)

  function C() {
    const t = Tools.T();
    t.chars = t.chars || {};
    return t.chars;
  }
  const charOf = (accId) => (C()[accId] = C()[accId] || { bosses: {}, bossKills: {}, equip: {}, skills: {} });

  // ------------------------------------------------------------------ leitura das telas
  function parseChar(lines, flat) {
    const r = {};
    // Barra do topo: "WHITE WAY" / "ELDER DRUID LV 103" / "HP 660 / 660" / "MP 2533 / 3216"
    lines.forEach((l, i) => {
      const m = l.match(VOC_LV);
      if (m) {
        r.voc = titleCase(m[1]); r.level = Number(m[2]);
        const prev = lines[i - 1];
        if (prev && !/^(PREMIUM|HP|MP)$/i.test(prev) && prev.length <= 30) r.nameHud = prev;
      }
      // Tela Personagem: "White Way" / "Elder Druid" / "Level 103"
      if (VOCS.test(l) && /^Level\s+(\d+)$/i.test(lines[i + 1] || '')) {
        r.voc = titleCase(l); r.level = Number(lines[i + 1].match(/\d+/)[0]);
        if (lines[i - 1] && lines[i - 1].length <= 30) r.name = lines[i - 1];
      }
    });
    let m;
    if ((m = flat.match(/\bHP\s+([\d.]+)\s*\/\s*([\d.]+)/))) { r.hp = n(m[1]); r.hpMax = n(m[2]); }
    if ((m = flat.match(/\bMP\s+([\d.]+)\s*\/\s*([\d.]+)/))) { r.mp = n(m[1]); r.mpMax = n(m[2]); }
    if ((m = flat.match(/PREMIUM\s+(\d+)\s+DIAS RESTANTES/i))) r.premiumDays = Number(m[1]);
    if ((m = flat.match(/Stamina\s+(\d{1,2}):(\d{2})\s*h/i))) r.staminaMin = Number(m[1]) * 60 + Number(m[2]);
    if ((m = flat.match(/Vida máxima\s+([\d.]+)/i))) r.hpMax = n(m[1]);
    if ((m = flat.match(/Mana máxima\s+([\d.]+)/i))) r.mpMax = n(m[1]);
    if ((m = flat.match(/Velocidade\s+([\d.]+)/i))) r.speed = n(m[1]);
    if ((m = flat.match(/Capacidade\s+([\d.,]+)\s*oz/i))) r.cap = Number(m[1].replace(',', '.'));
    if ((m = flat.match(/Próximo level\s+(\d+)\s+(\d+(?:[.,]\d+)?)%/i))) r.xpPct = Number(m[2].replace(',', '.'));
    if ((m = flat.match(/faltam\s+([\d.]+)\s+de experiência/i))) r.xpLeft = n(m[1]);
    if ((m = flat.match(/Progresso no Bestiary\s+(\d+)\s*\/\s*(\d+)/i))) { r.bestDone = Number(m[1]); r.bestTotal = Number(m[2]); }
    if ((m = flat.match(/Bônus total de experiência\s+\+?(\d+)%/i))) r.xpBonus = Number(m[1]);
    if ((m = flat.match(/\bDano\s+(\d+\s*[–-]\s*\d+)/))) r.dano = m[1].replace(/\s/g, '');
    if ((m = flat.match(/Chance de crítico\s+(\d+)%/i))) r.crit = Number(m[1]);
    if ((m = flat.match(/Life Leech\s+(\d+)%/i))) r.lifeLeech = Number(m[1]);
    if ((m = flat.match(/Mana Leech\s+(\d+)%/i))) r.manaLeech = Number(m[1]);
    if ((m = flat.match(/XP\/h\s+([\d.,]+k?)/i))) r.xpH = m[1];
    if ((m = flat.match(/Saldo\/h\s+(-?[\d.,]+k?)/i))) r.saldoH = m[1];
    if ((m = flat.match(/\bSaldo\s+(-?[\d.,]+k?)/i))) r.saldo = m[1];
    const skills = {};
    for (const s of SKILLS) {
      const sm = flat.match(new RegExp(s + '\\s+(\\d+)\\s+(\\d+)%', 'i'));
      if (sm) skills[s] = { lv: Number(sm[1]), pct: Number(sm[2]) };
    }
    if (Object.keys(skills).length >= 4) r.skills = skills;
    const pi = flat.search(/Proteções/i);
    if (pi >= 0) {
      const block = flat.slice(pi, pi + 400), prot = {};
      const re = /(Físico|Fogo|Gelo|Terra|Energia|Morte|Sagrado)\s+(-?\d+)%/gi;
      let pm; while ((pm = re.exec(block))) prot[pm[1].toLowerCase()] = Number(pm[2]);
      if (Object.keys(prot).length >= 5) r.prot = prot;
    }
    return r;
  }

  function parseBoss(lines, flat) {
    const out = {};
    // Detalhe do boss (Aventuras → Bosses)
    const bi = lines.findIndex((l) => /^BOSS\b/i.test(l) && l.length < 30);
    if (bi >= 0 && /Antes de partir|Level mínimo/i.test(flat)) {
      const name = lines[bi + 1];
      const b = { name, tipo: titleCase(lines[bi]), t: Date.now() };
      b.liberado = !/Não liberado/i.test(flat);
      let m;
      if ((m = flat.match(/Level mínimo\s+(\d+)/i))) b.levelMin = Number(m[1]);
      if ((m = flat.match(/Stamina\s+(\d+)\s*min/i))) b.stamina = Number(m[1]);
      if ((m = flat.match(/Entrada diária\s+(Disponível|Indisponível|Usada|[^\s]+(?:\s[^\s]+)?)/i))) b.diaria = m[1];
      if ((m = flat.match(/Acesso\s+(Sozinho ou em grupo|Sozinho|Em grupo)/i))) b.acesso = m[1];
      const ki = lines.findIndex((l) => /^Abates necessários$/i.test(l));
      b.kills = [];
      if (ki >= 0) {
        for (let i = ki + 1; i < Math.min(lines.length, ki + 40); i++) {
          if (/^Acesso$/i.test(lines[i])) break;
          const one = lines[i].match(/^(.+?)\s+([\d.]+)\s*\/\s*([\d.]+)$/);
          const two = (lines[i + 1] || '').match(/^([\d.]+)\s*\/\s*([\d.]+)$/);
          if (one) b.kills.push({ mon: one[1], tem: n(one[2]), precisa: n(one[3]) });
          else if (two) { b.kills.push({ mon: lines[i], tem: n(two[1]), precisa: n(two[2]) }); i++; }
        }
      }
      out.boss = b;
    }
    // Bosstiary: "Abyssador" / "0 abates · faltam 5 kills para a próxima estrela"
    if (/BOSSTIARY|BOSSES DIÁRIOS/i.test(flat)) {
      const kills = {};
      lines.forEach((l, i) => {
        const m = l.match(/^(\d+)\s+abates?\b/i);
        if (m && lines[i - 1] && lines[i - 1].length <= 40) kills[lines[i - 1]] = Number(m[1]);
      });
      if (Object.keys(kills).length) out.bossKills = kills;
    }
    return out;
  }

  // Inventário: os itens são ícones, então lemos atributos (alt/title) e a posição de cada espaço.
  const EQUIP_JS = `(() => {
    const leaf = (re) => [...document.querySelectorAll('body *')].find(e => e.childElementCount === 0 && re.test(e.textContent.trim()));
    const h = leaf(/^Equipamentos$/i);
    if (!h) return null;
    let box = h.parentElement;
    for (let i = 0; i < 6 && box; i++) { if (box.querySelectorAll('img,canvas,[style*="background"]').length >= 6) break; box = box.parentElement; }
    if (!box) return null;
    const imb = leaf(/^Imbuements$/i);
    const limitX = imb ? imb.getBoundingClientRect().left - 4 : Infinity;
    const hr = h.getBoundingClientRect();
    const cap = leaf(/^Capacidade$/i);
    const limitY = cap ? cap.getBoundingClientRect().top : Infinity;
    const out = [];
    for (const el of box.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width < 14 || r.height < 14 || r.width > 140 || r.left >= limitX || r.top < hr.bottom - 2 || r.top >= limitY) continue;
      const bg = getComputedStyle(el).backgroundImage;
      const src = el.tagName === 'IMG' ? (el.currentSrc || el.getAttribute('src') || '') : (bg && bg !== 'none' ? bg : '');
      const attr = (a) => el.getAttribute(a) || '';
      const label = attr('alt') || attr('title') || attr('aria-label') || attr('data-item') || attr('data-name') || attr('data-tooltip') || '';
      if (!src && !label && el.tagName !== 'CANVAS') continue;
      out.push({ tag: el.tagName, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), label, src: String(src).slice(0, 300), cls: String(el.className || '').slice(0, 80) });
    }
    return out;
  })()`;

  function nameFromSrc(src) {
    const m = String(src).match(/([^/\\("']+?)\.(png|gif|webp|jpg|svg)/i);
    if (!m) return '';
    let s = decodeURIComponent(m[1]).replace(/[_-]+/g, ' ').trim();
    if (/^\d+$/.test(s)) return '#' + s;
    if (/^(empty|slot|placeholder|blank|none)\b/i.test(s) || /\b(slot|empty|silhouette)\b/i.test(s)) return '';
    return s;
  }

  function slotByName(name) {
    const s = name.toLowerCase();
    if (/\bring\b/.test(s)) return 'anel';
    if (/amulet|necklace|pendant|pendulet|scarf|collar|choker|\bcross\b/.test(s)) return 'colar';
    if (/helmet|helm\b|\bhat\b|\bcap\b|mask|hood|coif|crown|tiara|cowl|headband|diadem/.test(s)) return 'capacete';
    if (/legs|trousers|kilt|greaves|pants|leggings|cuisses|skirt/.test(s)) return 'calca';
    if (/boots|shoes|sandals|slippers|treads|sabatons/.test(s)) return 'bota';
    if (/armor|armour|robe|coat|\bmail\b|plate|tunic|jacket|vest|dress|cape|cloak|garb|mantle|doublet/.test(s)) return 'armadura';
    if (/shield|spellbook|\bbook\b|tome|quiver|lexicon|grimoire|codex/.test(s)) return 'escudo';
    if (/wand|rod|bow|crossbow|sword|axe|club|mace|hammer|staff|spear|blade|sabre|saber|dagger|katana|lance|halberd|morning star|scythe|whip|claw|knife|throwing|star\b|arbalest/.test(s)) return 'arma';
    if (/backpack|\bbag\b/.test(s)) return 'mochila';
    return null;
  }

  // Organiza os ícones em 3 colunas (layout do Tibia): colar/arma/anel · capacete/armadura/calça/bota · mochila/escudo/munição
  function classifyEquip(raw) {
    if (!Array.isArray(raw) || !raw.length) return null;
    const items = [];
    for (const r of raw) {
      const name = (r.label || nameFromSrc(r.src)).trim();
      const dup = items.find((x) => Math.abs(x.x - r.x) < 10 && Math.abs(x.y - r.y) < 10);
      if (dup) { if (!dup.name && name) dup.name = name; continue; }
      items.push({ x: r.x, y: r.y, w: r.w, name });
    }
    const equip = {};
    // 1) pelo nome do item
    for (const it of items) {
      const s = it.name && slotByName(it.name);
      if (s && s !== 'mochila' && !equip[s]) { equip[s] = it.name; it.used = true; }
    }
    // 2) pela posição, para o que ficou sem classificação
    const xs = [...new Set(items.map((i) => i.x))].sort((a, b) => a - b);
    const cols = [];
    for (const x of xs) { const c = cols.find((c) => Math.abs(c.x - x) < 25); if (c) c.xs.push(x); else cols.push({ x, xs: [x] }); }
    if (cols.length === 3) {
      const colItems = cols.map((c) => items.filter((i) => c.xs.includes(i.x)).sort((a, b) => a.y - b.y));
      const map = [['colar', 'arma', 'anel'], ['capacete', 'armadura', 'calca', 'bota'], ['mochila', 'escudo', 'municao']];
      colItems.forEach((list, ci) => {
        if (list.length !== map[ci].length) return;
        list.forEach((it, k) => {
          const slot = map[ci][k];
          if (!it.used && it.name && !equip[slot] && slot !== 'mochila') equip[slot] = it.name;
        });
      });
    }
    return equip;
  }

  // ------------------------------------------------------------------ elemento da arma
  const WEAPON_EL = {
    'wand of vortex': 'energia', 'wand of dragonbreath': 'fogo', 'wand of decay': 'morte', 'wand of draconia': 'fogo',
    'wand of cosmic energy': 'energia', 'wand of inferno': 'fogo', 'wand of starstorm': 'energia', 'wand of voodoo': 'morte',
    'wand of everblazing': 'fogo', 'wand of defiance': 'energia', 'wand of dimensions': 'morte',
    'snakebite rod': 'terra', 'moonlight rod': 'gelo', 'necrotic rod': 'terra', 'northwind rod': 'gelo', 'terra rod': 'terra',
    'hailstorm rod': 'gelo', 'springsprout rod': 'terra', 'underworld rod': 'morte', 'glacial rod': 'gelo', 'muck rod': 'terra',
    'dream blossom staff': 'terra', 'lightning pendant': null
  };
  function weaponElement(name) {
    if (!name) return null;
    const s = name.toLowerCase();
    if (s in WEAPON_EL) return WEAPON_EL[s];
    if (/fire|flame|blaz|inferno|burn|dragon/.test(s)) return 'fogo';
    if (/ice|frost|glacia|hail|north|moon|frozen|cold/.test(s)) return 'gelo';
    if (/terra|snake|muck|sprout|necrotic|earth|poison|venom/.test(s)) return 'terra';
    if (/energy|vortex|storm|lightning|spark|thunder|volt/.test(s)) return 'energia';
    if (/death|decay|voodoo|underworld|necro|soul/.test(s)) return 'morte';
    if (/holy|divine|sacred|blessed/.test(s)) return 'sagrado';
    if (/wand|rod/.test(s)) return null;
    return 'fisico';
  }

  // ------------------------------------------------------------------ varredura
  async function scan(accId, wv, text) {
    lastText[accId] = text;
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const flat = lines.join(' ');
    const c = charOf(accId);
    // Com a leitura direta do jogo (plano pago), o texto da tela não é usado para o personagem:
    // em salas de caçada/party a tela mostra outros jogadores (nome, nível, stamina) e o app
    // confundia um deles com o seu personagem.
    if (c.src === 'jogo' || (typeof Tools !== 'undefined' && Tools._db() && Tools._db().bridge)) return;
    let changed = false;
    const set = (k, v) => { if (v !== undefined && v !== null && JSON.stringify(c[k]) !== JSON.stringify(v)) { c[k] = v; changed = true; } };

    const r = parseChar(lines, flat);
    // a tela é de outro personagem (perfil de outro jogador, sala, party): ignora tudo
    const seenName = r.name || r.nameHud;
    if (c.name && seenName && seenName.toUpperCase() !== c.name.toUpperCase()) return;
    for (const [k, v] of Object.entries(r)) {
      if (k === 'staminaMin') { set('staminaMin', v); set('staminaAt', Date.now()); continue; }
      set(k, v);
    }
    if (r.name || r.nameHud) {
      const nm = r.name || (c.name && c.name.toUpperCase() === r.nameHud.toUpperCase() ? c.name : titleCase(r.nameHud));
      set('name', nm);
    }
    if (Object.keys(r).length) set('updated', Date.now());

    const b = parseBoss(lines, flat);
    if (b.boss) { c.bosses[b.boss.name] = b.boss; changed = true; }
    if (b.bossKills) { for (const [k, v] of Object.entries(b.bossKills)) if (c.bossKills[k] !== v) { c.bossKills[k] = v; changed = true; } }

    if (/\bEquipamentos\b/.test(text)) {
      try {
        const raw = await wv.executeJavaScript(EQUIP_JS);
        lastEquipRaw[accId] = raw;
        const eq = classifyEquip(raw);
        if (eq && Object.keys(eq).length) { set('equip', eq); set('equipAt', Date.now()); }
      } catch {}
    }

    // mantém o grupo do painel ⚔ Caçada em dia com a conta
    if (c.voc || c.level) {
      for (const p of Tools.T().party) {
        if (p.accountId !== accId) continue;
        const code = vocCode(c.voc || '');
        if (code && code !== 'M' && p.voc !== code) { p.voc = code; changed = true; }
        if (c.level && p.level !== c.level) { p.level = c.level; changed = true; }
        const ml = c.skills?.['Magic Level']?.lv;
        if (ml && p.ml !== ml) { p.ml = ml; changed = true; }
        if (c.name && p.name !== c.name) { p.name = c.name; changed = true; }
      }
    }
    if (changed) {
      save();
      const a = cfg.accounts.find((x) => x.id === accId);
      if (a) updatePaneHead(a);
      syncToolbar();
      if (Tools.tab) Tools.render();
    }
  }

  // ------------------------------------------------------------------ dados diretos do jogo (ponte)
  const PROMO = { druid: 'Elder Druid', knight: 'Elite Knight', paladin: 'Royal Paladin', sorcerer: 'Master Sorcerer', monk: 'Exalted Monk' };
  const SKILL_KEYS = { fist: 'Fist Fighting', club: 'Club Fighting', sword: 'Sword Fighting', axe: 'Axe Fighting', distance: 'Distance Fighting', shielding: 'Shielding' };
  const EQ_KEYS = { helmet: 'capacete', armor: 'armadura', legs: 'calca', boots: 'bota', shield: 'escudo', weapon: 'arma', amulet: 'colar', ring: 'anel', ammo: 'municao' };
  const PROT = { physical: 'físico', fire: 'fogo', earth: 'terra', energy: 'energia', ice: 'gelo', holy: 'sagrado', death: 'morte' };

  function archive(c) {
    const t = Tools.T();
    t.charsByName = t.charsByName || {};
    // guarda só personagens confirmados pelo jogo (evita salvar outro jogador lido da tela)
    if (c && c.name && c.bridgeName === c.name) t.charsByName[c.name] = JSON.parse(JSON.stringify(c));
    for (const [k, x] of Object.entries(t.charsByName)) if (x && x.bridgeName && x.bridgeName !== x.name) delete t.charsByName[k];
  }

  function applySnapshot(accId, s) {
    const all = C();
    let c = all[accId];
    if (c && c.name && c.name !== s.name) { archive(c); c = null; }
    if (!c) {
      const known = (Tools.T().charsByName || {})[s.name];
      c = all[accId] = known ? JSON.parse(JSON.stringify(known)) : { bosses: {}, bossKills: {}, equip: {}, skills: {} };
    }
    const before = JSON.stringify([c.name, c.level, c.hp, c.mp, c.staminaMin, c.equip, c.huntName, Object.keys(c.bosses || {}).length, c.actionBar]);
    const now = Date.now();
    const prev = { fresh: !c.updated || now - c.updated > 120000, level: c.level, hunt: c.huntName, stamina: c.staminaMin, dead: c.dead,
      session: c.stam ? c.stam.sessionMs ?? null : null,
      bossKnown: Object.keys(c.bosses || {}),
      bossOpen: Object.values(c.bosses || {}).filter((b) => b.liberado && (!b.availableAt || b.availableAt <= now)).map((b) => b.name),
      stages: Object.fromEntries((c.bestAll || []).map((b) => [b.id, b.stage])) };
    c.src = 'jogo';
    c.name = s.name;
    c.bridgeName = s.name; // nome confirmado pela leitura direta do jogo (é mesmo seu)
    c.voc = (s.premium && PROMO[s.vocation]) || titleCase(s.vocation || '');
    c.level = s.level;
    c.hp = s.health; c.hpMax = s.maxHealth; c.mp = s.mana; c.mpMax = s.maxMana;
    if (s.staminaMs != null) { c.staminaMin = Math.floor(s.staminaMs / 60000); c.staminaAt = now; }
    if (s.experienceNeeded) { c.xpPct = Math.floor((s.experience / s.experienceNeeded) * 1000) / 10; c.xpLeft = Math.max(0, s.experienceNeeded - s.experience); }
    c.bonus = s.bonus;
    c.xpBonus = Object.values(s.bonus || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    if (s.bestiary) { c.bestDone = s.bestiary.completed; c.bestTotal = s.bestiary.total; }
    c.premiumDays = s.premium && s.premiumEndsAt ? Math.max(0, Math.ceil((s.premiumEndsAt - now) / 86400000)) : null;
    const cb = s.combat || {};
    if (cb.attackMax != null) c.dano = `${cb.attackMin}–${cb.attackMax}`;
    c.crit = cb.criticalChance; c.lifeLeech = cb.lifeLeech; c.manaLeech = cb.manaLeech;
    c.cap = s.capacity != null ? s.capacity / 100 : c.cap;
    c.speed = s.speed; c.gold = s.gold;
    const sk = {};
    for (const [k, label] of Object.entries(SKILL_KEYS)) {
      if (s.skills && s.skills[k] != null) sk[label] = { lv: s.skills[k], pct: s.skillProgressNeeded && s.skillProgressNeeded[k] ? Math.floor((s.skillProgress[k] / s.skillProgressNeeded[k]) * 100) : 0 };
    }
    if (s.magicLevel != null) sk['Magic Level'] = { lv: s.magicLevel, pct: s.magicProgressNeeded ? Math.floor((s.magicProgress / s.magicProgressNeeded) * 100) : 0 };
    c.skills = sk;
    const prot = {};
    for (const [k, v] of Object.entries(cb.protection || {})) prot[PROT[k] || k] = v;
    c.prot = prot;
    // no celular o equipamento só vem quando muda (sem ele no resumo, mantém o que já tinha)
    if (s.equipment) {
      const eq = {}, eqEl = {};
      for (const [k, it] of Object.entries(s.equipment)) {
        const slot = EQ_KEYS[k];
        if (!slot) continue;
        eq[slot] = it ? it.name : null;
        if (it && it.elementalType) eqEl[slot] = it.elementalType;
      }
      c.equip = eq; c.equipEl = eqEl; c.equipRaw = s.equipment;
    }
    c.equipAt = now;
    if (s.icons && Object.keys(s.icons).length) {
      const t = Tools.T();
      t.icons = t.icons || {};
      Object.assign(t.icons, s.icons);
      const keys = Object.keys(t.icons);
      if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete t.icons[k];
    }
    if (s.placeholders) Tools.T().iconPlaceholders = s.placeholders;
    if (s.actionIcons && Object.keys(s.actionIcons).length) {
      const t = Tools.T();
      t.actionIcons = Object.assign(t.actionIcons || {}, s.actionIcons);
    }
    if (s.bossCatalog && s.bossCatalog.length) Tools.T().bossCatalog = s.bossCatalog;
    if (s.lootIntel && s.lootIntel.hunts && s.lootIntel.hunts.length) {
      const t = Tools.T();
      const prev = t.lootIntel || {};
      t.lootIntel = { ...s.lootIntel, items: { ...(prev.items || {}), ...s.lootIntel.items } };
    }
    c.actionBar = s.actionBar || [];
    c.knownSpells = [...new Set([...(s.knownSpells || []), ...c.actionBar.map((x) => x.id).filter(Boolean)])];
    c.huntName = s.hunt ? s.hunt.name : null;
    c.huntMonsters = s.hunt ? s.hunt.monsters.map((m) => m.name) : null;
    c.huntKills = s.hunt ? Object.fromEntries(s.hunt.monsters.map((m) => [m.name, m.kills])) : null;
    if (s.analyzer && s.analyzer.durationMs > 60000) {
      const h = s.analyzer.durationMs / 3600000;
      c.xpH = fmt(Math.round(s.analyzer.experience / h));
      c.saldoH = fmt(Math.round((s.analyzer.lootValue - s.analyzer.waste) / h));
      c.anEst = !!s.analyzer.estimated;
    }
    if (s.bosses && s.bosses.length) {
      c.bosses = {};
      for (const b of s.bosses) {
        c.bosses[b.name] = {
          name: b.name, tipo: 'Boss diário', liberado: !b.locked, locked: b.locked, levelMin: b.minLevel, stars: b.stars,
          availableAt: b.availableInMs != null ? (s.at || now) + b.availableInMs : null,
          kills: (b.species || []).map((sp) => ({ mon: sp.name, tem: sp.kills, precisa: b.killsRequired })), t: now,
          bossesMissing: b.bossesMissing || [], key: b.key || null
        };
      }
      c.bossesAt = now;
    }
    if (s.bosstiary) {
      c.bossKills = Object.fromEntries(s.bosstiary.bosses.map((b) => [b.name, b.kills]));
      c.bossPoints = s.bosstiary.points;
    }
    c.stam = { cost: s.staminaRefillCost, left: s.staminaRefillsLeft, gainMs: s.staminaRefillGainMs, draining: !!s.staminaDraining, sessionMs: s.huntSessionRemainingMs };
    c.accId = accId;
    if (s.look) c.look = s.look;
    if (s.portrait && s.portrait !== c.portrait) { c.portrait = s.portrait; setTimeout(() => { try { renderSidebar(); } catch {} }, 0); }
    c.accName = (cfg.accounts.find((x) => x.id === accId) || {}).name || null;
    learnStamina(c, s, now);
    c.dead = !!s.dead;
    if (s.analyzer) c.an = { ...s.analyzer, at: now };
    if (s.huntInfo) c.huntInfo = s.huntInfo;
    recordHistory(s, now);
    if (typeof Extras !== 'undefined') Extras.recordSession(s, now);
    if (typeof Drops !== 'undefined') Drops.record(accId, s);
    if (s.quests && s.quests.length) c.quests = s.quests;
    if (s.arenas && s.arenas.length) c.arenas = s.arenas;
    if (s.bestiaryAll) {
      c.rate = c.rate || {};
      c.bestAll = s.bestiaryAll.map((b) => {
        const st = bestStage(b.req, b.kills, b.unlocked);
        const r = c.rate[b.id];
        if (!r || now - r.t0 > 20 * 60000 || b.kills < r.k0) c.rate[b.id] = { t0: now, k0: b.kills };
        const rr = c.rate[b.id];
        const perMin = now - rr.t0 > 60000 ? (b.kills - rr.k0) / ((now - rr.t0) / 60000) : (r && r.perMin) || 0;
        rr.perMin = perMin;
        return { id: b.id, name: b.name, kills: b.kills, req: b.req, unlocked: b.unlocked, perMin, ...st, cost: st.ready ? bestCost(b.req, c.level || 1, st.stage) : null };
      });
    }
    // ---- alertas
    if (!prev.fresh) {
      const who = c.name;
      if (prev.level && c.level > prev.level) pushAlert(accId, 'nivel', `${who} subiu para o nível ${c.level}`);
      // conta grátis do Huntera: a caçada tem limite de sessão (≈4 h); quando acaba o personagem volta para a cidade.
      // Avisa antes, na hora e de novo a cada 15 min enquanto ele continuar parado (a pessoa volta para a caçada).
      const sess = s.huntSessionRemainingMs ?? null;
      if (prev.session != null && sess != null && prev.session > 10 * 60000 && sess <= 10 * 60000 && sess > 0) pushAlert(accId, 'cacada', `${who}: a sessão grátis da caçada acaba em ${Math.ceil(sess / 60000)} min`, true);
      if (prev.hunt && !c.huntName && !s.inBossFight) {
        const freeEnd = prev.session != null && prev.session < 5 * 60000;
        logHuntEnd(c, now, freeEnd ? 'sessão grátis acabou' : c.dead ? 'morreu' : c.staminaMin != null && c.staminaMin <= 0 ? 'stamina acabou' : 'saiu da caçada');
        if (freeEnd) {
          c.freeIdle = { since: now, hunt: prev.hunt, last: now, n: 0 };
          pushAlert(accId, 'cacada', `${who}: acabou a sessão grátis da caçada ${prev.hunt} e o personagem voltou para a cidade. Toque para abrir a conta e entrar de novo na caçada.`, true);
        } else pushAlert(accId, 'cacada', `${who}: a caçada ${prev.hunt} terminou`, true);
      }
    }
    if (!prev.hunt && c.huntName && !s.inBossFight) logHuntStart(c, now, c.huntName);
    if (prev.hunt && !c.huntName && !s.inBossFight) logHuntEnd(c, now, 'saiu da caçada'); // sem efeito se já foi registrado acima
    if (c.huntName) c.freeIdle = null;
    else if (c.freeIdle && now - c.freeIdle.last >= 15 * 60000 && c.freeIdle.n < 16) {
      c.freeIdle.last = now; c.freeIdle.n++;
      const min = Math.round((now - c.freeIdle.since) / 60000);
      pushAlert(accId, 'cacada', `${c.name} continua parado na cidade há ${min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : min + ' min'}, desde o fim da sessão grátis em ${c.freeIdle.hunt}. Toque para abrir a conta.`, true);
    }
    if (!prev.fresh) {
      const who = c.name;
      if (prev.stamina != null && c.staminaMin != null) {
        if (prev.stamina > 30 && c.staminaMin <= 30 && c.staminaMin > 0) pushAlert(accId, 'stamina', `${who}: restam ${c.staminaMin} min de stamina`, true);
        if (prev.stamina > 0 && c.staminaMin <= 0) pushAlert(accId, 'stamina', `${who} ficou sem stamina`, true);
      }
      if (!prev.dead && c.dead) pushAlert(accId, 'morte', `${who} morreu`, true);
      for (const b of Object.values(c.bosses || {})) {
        if (prev.bossKnown.includes(b.name) && b.liberado && (!b.availableAt || b.availableAt <= now) && !prev.bossOpen.includes(b.name)) pushAlert(accId, 'boss', `${who}: boss ${b.name} disponível`);
      }
      for (const b of c.bestAll || []) {
        if (prev.stages[b.id] !== undefined && b.stage > prev.stages[b.id]) pushAlert(accId, 'bestiary', `${who}: fase ${b.stage} de ${b.name} concluída (+1% ${b.stage % 4 === 0 ? 'de dano' : 'de XP'})`);
      }
    }
    c.updated = now;
    archive(c);
    const after = JSON.stringify([c.name, c.level, c.hp, c.mp, c.staminaMin, c.equip, c.huntName, Object.keys(c.bosses || {}).length, c.actionBar]);
    const a = cfg.accounts.find((x) => x.id === accId);
    if (a) updatePaneHead(a);
    if (accId === cfg.ui.activeId) syncToolbar();
    if (before !== after) {
      save();
      if (Tools.tab === 'accounts' && !document.activeElement?.closest?.('#tools')) Tools.render();
    }
  }

  const record = (accId) => C()[accId] || null;
  const portrait = (accId) => (C()[accId] || {}).portrait || null;
  const pimg = (url, cls = 'portrait') => url ? `<img class="${cls}" src="${url}" alt="">` : '';

  // ---------- stamina por personagem (inclusive os que não estão logados)
  // Regra do Huntera: gasta caçando, recarrega em qualquer outro lugar. Máximo: 12h.
  // A velocidade de recarga é aprendida observando personagens parados.
  // Regra do Huntera (código do jogo): fora de caçada a stamina recarrega na MESMA velocidade em que gasta
  // (1 min por minuto, inclusive deslogado), até o máximo de 12 h.
  const REGEN = 1;
  const STAMINA_MAX_MS = 12 * 3600000;
  function stamCfg() {
    const t = Tools.T();
    t.stamina = t.stamina || {};
    t.stamina.maxMs = STAMINA_MAX_MS;
    delete t.stamina.regen; // valor aprendido em versões antigas não é mais usado
    return t.stamina;
  }
  function learnStamina(c, s, now) {
    const sc = stamCfg();
    const prev = c.stTrack;
    const ms = s.staminaMs;
    if (ms == null) return;
    if (prev && prev.name === s.name && !prev.draining && !s.staminaDraining && ms > prev.ms && ms < sc.maxMs - 60000) {
      const dt = now - prev.at;
      if (dt >= 3 * 60000) {
        c.stTrack = { name: s.name, ms, at: now, draining: !!s.staminaDraining };
      }
    } else if (!prev || prev.name !== s.name || prev.draining !== !!s.staminaDraining || now - prev.at > 30 * 60000 || ms <= prev.ms) {
      c.stTrack = { name: s.name, ms, at: now, draining: !!s.staminaDraining };
    }
    c.stamLast = { ms, at: now, draining: !!s.staminaDraining, sessionMs: s.huntSessionRemainingMs ?? null };
  }
  // Estimativa para um personagem que não está logado agora.
  function estimateStamina(x, now) {
    const sc = stamCfg();
    const last = x.stamLast || (x.staminaMin != null ? { ms: x.staminaMin * 60000, at: x.staminaAt || x.updated, draining: false } : null);
    if (!last || !last.at) return null;
    const rate = REGEN;
    const max = sc.maxMs || 12 * 3600000;
    const el = Math.max(0, now - last.at);
    const regen = (from, t) => Math.min(max, from + t * rate);
    const parado = regen(last.ms, el);
    let caçando = null;
    if (last.draining) {
      // se saiu com "continuar caçando": gasta até acabar a stamina ou a sessão (até 12h), depois recarrega
      const huntFor = Math.min(last.ms, last.sessionMs ?? 12 * 3600000);
      caçando = el <= huntFor ? Math.max(0, last.ms - el) : regen(Math.max(0, last.ms - huntFor), el - huntFor);
    }
    const fullAt = parado >= max ? null : now + (max - parado) / rate;
    return { ms: parado, huntingMs: caçando, fullAt, lastAt: last.at };
  }

  // Regras do Bestiary do Huntera: fase n (0, 1, 2…) termina em F·(2^(n+1)−1) abates; a cada 4 fases, a recompensa é dano.
  const bStart = (F, n) => F * (2 ** Math.max(0, n) - 1);
  function bestStage(F, kills, unlocked) {
    const stage = F > 0 && kills >= F ? Math.max(0, unlocked) + 1 : 0;
    const start = bStart(F, stage), end = bStart(F, stage + 1);
    return { stage, start, end, left: Math.max(0, end - kills), size: end - start, progress: Math.max(0, kills - start), ready: stage >= 1 && kills >= end, reward: (stage + 1) % 4 === 0 ? 'dano' : 'xp' };
  }
  const bestCost = (F, level, stage) => Math.max(100, Math.round((F * 2 ** Math.max(1, stage) * Math.max(40, level) * 0.05) / 100) * 100);

  // ---------- central de alertas
  const unreadAcc = new Set();
  function alerts() { const t = Tools.T(); t.alerts = t.alerts || []; return t.alerts; }
  // ------------------------------------------------------------------ diário das caçadas (resumo da noite)
  function logHuntStart(c, now, hunt) {
    const L = (c.huntLog = c.huntLog || []);
    const last = L[L.length - 1];
    if (last && !last.end && last.hunt === hunt) return;
    if (last && !last.end) last.end = now;
    L.push({ hunt, start: now, end: null, why: null });
    while (L.length && now - (L[0].end || L[0].start) > 48 * 3600000) L.shift();
  }
  function logHuntEnd(c, now, why) {
    const L = c.huntLog || [];
    const last = L[L.length - 1];
    if (last && !last.end) { last.end = now; last.why = why; }
  }
  const hhmm = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dur = (ms) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`; };
  /** Linhas de entrada e saída das caçadas de cada personagem desde `from` (com os intervalos parado). */
  function huntSummary(from, to = Date.now()) {
    const out = [];
    for (const a of cfg.accounts) {
      const c = C()[a.id];
      if (!c || !c.huntLog) continue;
      const L = c.huntLog.filter((x) => (x.end || to) >= from && x.start <= to);
      if (!L.length) continue;
      const lines = [];
      L.forEach((x, i) => {
        const end = x.end || null;
        lines.push(`${x.hunt}: entrou ${hhmm(x.start)}, ${end ? 'saiu ' + hhmm(end) + ` (${dur(end - x.start)})` + (x.why ? ' · ' + x.why : '') : `ainda caçando (${dur(to - x.start)})`}`);
        const nx = L[i + 1];
        if (end && (nx ? nx.start - end : to - end) > 10 * 60000) lines.push(`parado ${hhmm(end)} → ${nx ? hhmm(nx.start) : 'agora'} (${dur((nx ? nx.start : to) - end)})`);
      });
      out.push({ accId: a.id, name: c.name || a.name, lines });
    }
    return out;
  }
  function summaryHtml() {
    const rows = huntSummary(Date.now() - 14 * 3600000);
    if (!rows.length) return '';
    return `<div class="card"><h4>🌙 Resumo das caçadas <span class="hint">· últimas 14 h</span></h4>` + rows.map((r) =>
      `<div class="alert-row" data-act="goAcc" data-id="${esc2(r.accId)}"><span>⚔</span><div class="grow"><b>${esc2(r.name)}</b>${r.lines.map((l) => `<div class="hint${/^parado/.test(l) ? ' warn' : ''}">${esc2(l)}</div>`).join('')}</div></div>`).join('') +
      '<div class="hint">Às 7 h o app manda este resumo da noite como aviso (e no Telegram, se estiver ligado).</div></div>';
  }
  /** Uma vez por dia, a partir das 7 h: resumo da noite (das 20 h de ontem até agora). */
  function nightSummaryTick() {
    const now = new Date();
    if (now.getHours() < 7 || now.getHours() >= 12) return;
    const t = Tools.T();
    const day = now.toISOString().slice(0, 10);
    if (t.nightSummaryDay === day) return;
    const from = new Date(now); from.setDate(from.getDate() - 1); from.setHours(20, 0, 0, 0);
    const rows = huntSummary(from.getTime());
    t.nightSummaryDay = day;
    if (!rows.length) return;
    const text = '🌙 Resumo da noite\n' + rows.map((r) => `${r.name}\n` + r.lines.map((l) => '  • ' + l).join('\n')).join('\n');
    pushAlert(null, 'cacada', text.slice(0, 1500), false);
  }
  setInterval(() => { try { nightSummaryTick(); } catch {} }, 60000);

  function playAlertSound() {
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const audio = new Context(), oscillator = audio.createOscillator(), gain = audio.createGain();
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(740, audio.currentTime);
      oscillator.frequency.setValueAtTime(980, audio.currentTime + 0.13);
      gain.gain.setValueAtTime(0.08, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.28);
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start(); oscillator.stop(audio.currentTime + 0.28);
      oscillator.onended = () => audio.close().catch(() => {});
    } catch {}
  }

  function pushAlert(accId, kind, text, important) {
    const list = alerts();
    list.unshift({ t: Date.now(), accId, kind, text, read: false });
    if (list.length > 60) list.length = 60;
    if (accId && accId !== cfg.ui.activeId) unreadAcc.add(accId);
    try {
      const audible = !!important && cfg.ui.notificationSound !== false;
      const n = new Notification('MultiHunt', { body: text, silent: !audible, tag: accId ? 'acc:' + accId : undefined });
      if (audible) playAlertSound();
      if (accId) n.onclick = () => { try { window.api.focusWindow && window.api.focusWindow(); activate(accId); } catch {} };
    } catch {}
    if (typeof Telegram !== 'undefined') Telegram.queue(kind, text, accId);
    updateBell();
    try { renderSidebar(); } catch {}
    save();
  }
  function updateBell() {
    const n = alerts().filter((a) => !a.read).length;
    const b = document.getElementById('btnToolAlerts');
    if (b) { b.textContent = n ? `🔔 ${n}` : '🔔'; b.classList.toggle('ring', n > 0); }
  }
  const unread = (accId) => unreadAcc.has(accId);
  function markRead(accId) {
    if (!unreadAcc.delete(accId)) return;
    for (const a of alerts()) if (a.accId === accId) a.read = true;
    updateBell();
    try { renderSidebar(); } catch {}
  }
  const KIND_ICON = { resumo: '🌙', nivel: '⬆', cacada: '🏁', stamina: '⏱', staminaCheia: '🔋', morte: '💀', boss: '👑', bestiary: '📖', leilao: '💰' };
  function alertsHtml() {
    const list = alerts();
    for (const a of list) a.read = true;
    unreadAcc.clear();
    setTimeout(() => { updateBell(); try { renderSidebar(); } catch {} }, 0);
    const tgCard = (typeof Telegram !== 'undefined' ? Telegram.html() : '') + summaryHtml();
    if (!list.length) return tgCard + '<div class="hint">Nenhum alerta ainda. Avisos aparecem aqui quando uma caçada termina, a stamina acaba, um boss fica disponível, uma fase do bestiary é concluída ou um preço do leilão é atingido.</div>';
    return tgCard + `<div class="row"><span class="grow hint">${list.length} alertas</span><button data-act="clearAlerts">Limpar</button></div>` +
      list.map((a) => {
        const acc = cfg.accounts.find((x) => x.id === a.accId);
        return `<div class="alert-row" ${acc ? `data-act="goAcc" data-id="${esc2(acc.id)}"` : ''}><span>${KIND_ICON[a.kind] || '•'}</span><div class="grow"><div>${esc2(a.text)}</div><div class="hint">${new Date(a.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${acc ? ' · ' + esc2(acc.name) : ''}</div></div></div>`;
      }).join('');
  }

  // Barra de ações do jogo -> elemento de cada magia/runa, para comparar com a caçada
  // ------------------------------------------------------------------ ícones de magias, runas e poções (vêm do jogo)
  const slugify = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function spellKey(sp, isRune) {
    const n = slugify(sp.nome);
    if (isRune || n.endsWith('-rune')) return 'rune:' + (n.endsWith('-rune') ? n : n + '-rune');
    return 'spell:' + n;
  }
  const barKey = (x) => `${x.kind === 'other' ? 'spell' : x.kind}:${x.id}`;
  function iconHtml(key, cls = 'ic32') {
    const url = (Tools.T().actionIcons || {})[key];
    const kind = key.split(':')[0];
    return url ? `<img class="${cls}" src="${url}" alt="">` : `<span class="${cls} ic-ph">${kind === 'potion' ? '🧪' : kind === 'rune' ? '🪨' : '✨'}</span>`;
  }
  /** Ícones que o app ainda não tem para esta conta (pedidos ao jogo no próximo resumo). */
  function wantIcons(accId) {
    const have = Tools.T().actionIcons || {};
    const keys = new Set();
    const c = C()[accId];
    for (const x of (c && c.actionBar) || []) if (x.id) keys.add(barKey(x));
    const auto = Tools.autoSet(accId);
    if (auto) {
      const r = auto.r;
      if (r.unico) keys.add(spellKey(r.unico));
      if (r.area) keys.add(spellKey(r.area));
      if (r.runa) keys.add(spellKey(r.runa, true));
      for (const d of r.def || []) keys.add(spellKey(d));
    }
    for (const id of lootIconIds(accId)) keys.add('item:' + id);
    return [...keys].filter((k) => !(k in have)).slice(0, 30);
  }

  function actionBarHtml(c, an) {
    const bar = c.actionBar || [];
    if (!bar.length) return '<div class="hint">Nenhum item na barra de ações.</div>';
    const db = Tools._db();
    const find = (id) => {
      for (const s of db.spells.ataque) if (Tools.slug(s, false) === id) return s;
      for (const s of db.spells.runas) if (Tools.slug(s, true) === id) return s;
      return null;
    };
    return `<div class="ab-row">${bar.map((x) => {
      const label = titleCase(String(x.id || '').replace(/-/g, ' '));
      const sp = find(x.id);
      let tag = '';
      if (sp && an && an.ms.length) {
        const m = Math.round(an.score[sp.el] ?? 100);
        tag = `<span class="ab-tag ${m > 100 ? 'good' : m < 90 ? 'bad' : ''}">${Tools.EL_ICON[sp.el]}${m}%</span>`;
      }
      return `<div class="ab-slot" title="${esc2(label)}${sp && an && an.ms.length ? ` · ${Tools.EL_NAME[sp.el]} ${Math.round(an.score[sp.el] ?? 100)}%` : ''}">${iconHtml(barKey(x))}${tag}<small>${esc2(label)}</small></div>`;
    }).join('')}</div>`;
  }

  // ------------------------------------------------------------------ cálculos
  const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase());
  const pct = (a, b) => (a != null && b ? Math.round((a / b) * 100) : null);
  const fmt = (v) => Tools.fmt(v);
  const ago = (t) => {
    if (!t) return 'nunca';
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `há ${s}s` : s < 3600 ? `há ${Math.round(s / 60)} min` : s < 86400 ? `há ${Math.round(s / 3600)} h` : new Date(t).toLocaleDateString('pt-BR');
  };
  const stamina = (m) => (m == null ? '—' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}h`);

  function bossStatus(c) {
    const list = Object.values(c.bosses || {});
    const lib = [], prox = [];
    for (const b of list) {
      const faltas = [];
      if (b.levelMin && c.level && c.level < b.levelMin) faltas.push(`nível ${b.levelMin} (faltam ${b.levelMin - c.level})`);
      for (const k of b.kills || []) if (k.tem < k.precisa) faltas.push(`${fmt(k.precisa - k.tem)} ${k.mon}`);
      const okKills = (b.kills || []).reduce((a, k) => a + Math.min(1, k.tem / (k.precisa || 1)), 0);
      const totalKills = (b.kills || []).length;
      const progLevel = b.levelMin && c.level ? Math.min(1, c.level / b.levelMin) : 1;
      const prog = ((totalKills ? okKills / totalKills : 1) + progLevel) / 2;
      if (b.locked && b.locked !== 'level' && b.locked !== 'kills') faltas.push(LOCK[b.locked] || String(b.locked));
      if (b.liberado && !faltas.length) lib.push({ ...b, faltas });
      else prox.push({ ...b, faltas, prog });
    }
    prox.sort((a, b) => b.prog - a.prog);
    return { lib, prox };
  }

  function headLabel(accId) {
    const c = C()[accId];
    if (!c || !c.level) return '';
    const parts = [`Lv ${c.level}`];
    if (c.hpMax) parts.push(`❤ ${pct(c.hp ?? c.hpMax, c.hpMax)}%`);
    if (c.mpMax) parts.push(`💧 ${pct(c.mp ?? c.mpMax, c.mpMax)}%`);
    if (c.staminaMin != null) parts.push(`⏱ ${stamina(c.staminaMin)}`);
    return parts.join(' · ');
  }

  // ------------------------------------------------------------------ interface
  function bar(label, a, b, color) {
    const p = pct(a, b);
    return `<div class="sbar"><span>${label}</span><span class="bar"><i style="width:${p ?? 0}%;background:${color}"></i></span><span>${a != null ? fmt(a) : '—'}${b ? ' / ' + fmt(b) : ''}</span></div>`;
  }

  const hm = (min) => (min == null ? '—' : `${Math.floor(min / 60)}:${String(Math.max(0, min) % 60).padStart(2, '0')}h`);
  const clock = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function perHour(c) {
    const a = c.an;
    if (!a || !a.durationMs || a.durationMs < 60000) return null;
    const h = a.durationMs / 3600000;
    return { xp: a.experience / h, lucro: (a.lootValue - a.waste) / h, gasto: a.waste / h, loot: a.lootValue / h, horas: h };
  }

  // Item 1: stamina de todos os personagens (logados e não logados)
  function staminaRows() {
    const now = Date.now();
    const sc = stamCfg();
    const rows = [];
    const seen = new Set();
    for (const a of cfg.accounts) {
      const c = C()[a.id];
      if (!c || !c.name || (c.bridgeName && c.bridgeName !== c.name)) continue;
      const live = now - (c.updated || 0) < 60000;
      if (!live) continue;
      seen.add(c.name);
      const min = c.staminaMin;
      rows.push({ name: c.name, voc: c.voc, level: c.level, accId: a.id, accName: a.name, live: true, min, hunting: !!c.huntName, portrait: c.portrait,
        ends: c.stam && c.stam.draining && min > 0 ? now + min * 60000 : null,
        fullAt: !c.stam?.draining && min != null ? now + Math.max(0, sc.maxMs - min * 60000) / REGEN : null, stam: c.stam });
    }
    for (const x of Object.values(Tools.T().charsByName || {})) {
      if (!x.name || seen.has(x.name)) continue;
      if (x.bridgeName !== x.name) continue; // só personagens confirmados como seus pelo jogo
      const e = estimateStamina(x, now);
      rows.push({ name: x.name, voc: x.voc, level: x.level, accId: x.accId, accName: x.accName, live: false, portrait: x.portrait,
        min: e ? Math.floor(e.ms / 60000) : null, huntingMin: e && e.huntingMs != null ? Math.floor(e.huntingMs / 60000) : null,
        fullAt: e && e.fullAt, lastAt: e && e.lastAt });
    }
    rows.sort((a, b) => (b.min ?? -1) - (a.min ?? -1));
    return rows;
  }

  function staminaCard() {
    const sc = stamCfg();
    const rows = staminaRows();
    if (!rows.length) return '';
    const best = rows.filter((r) => !r.hunting && (r.min ?? 0) >= 60).sort((a, b) => (b.level || 0) - (a.level || 0))[0];
    const max = sc.maxMs || 12 * 3600000;
    const body = rows.map((r) => {
      const pctv = r.min != null ? Math.min(100, (r.min * 60000 / max) * 100) : 0;
      let st;
      if (r.live) st = r.hunting ? `<span class="tag good">caçando</span>${r.ends ? ` <span class="hint">acaba ${clock(r.ends)}</span>` : ''}`
        : `<span class="tag">parado</span>${r.fullAt && r.min * 60000 < max ? ` <span class="hint">cheia ${clockDay(r.fullAt)}</span>` : ''}`;
      else st = `<span class="hint">≈ estimada · visto ${ago(r.lastAt)}${r.fullAt ? ' · cheia ' + clockDay(r.fullAt) : ' · cheia'}</span>`;
      const alt = r.huntingMin != null ? `<div class="hint">Saiu caçando: se continuou caçando offline, ≈ ${hm(r.huntingMin)}</div>` : '';
      const refill = r.stam && r.stam.left != null ? `<div class="hint">${r.stam.left} recargas hoje${r.stam.cost ? ` · ${fmt(r.stam.cost)} gold para encher` : ''}</div>` : '';
      return `<div class="stam-row ${r.min != null && r.min <= 30 ? 'low' : ''} ${r.live ? '' : 'off'}" ${r.accId && cfg.accounts.some((a) => a.id === r.accId) ? `data-act="selAcc" data-id="${esc2(r.accId)}"` : ''}>
        ${r.portrait ? pimg(r.portrait, 'portrait sm') : '<span class="portrait sm empty"></span>'}
        <div class="grow"><b>${esc2(r.name)}</b> <span class="hint">${esc2(r.voc || '')} ${r.level ? 'Lv ' + r.level : ''}${r.accName ? ' · ' + esc2(r.accName) : ''}</span>
          <div class="sbar-mini"><i style="width:${pctv}%"></i></div>${refill}${alt}</div>
        <div class="stam-val">${r.live ? '' : '≈'}${hm(r.min)}<div>${st}</div></div></div>`;
    }).join('');
    const learn = 'Fora de caçada (cidade, treino, arena ou deslogado) a stamina recarrega 1 min por minuto, como no jogo.';
    return `<div class="card"><h4>Stamina dos personagens ${best ? `<span class="tag good">jogar agora: ${esc2(best.name)}</span>` : ''}</h4>${body}
      <div class="hint">Cada personagem precisa ser aberto uma vez; depois a stamina é estimada mesmo sem entrar nele. Máximo: ${hm(Math.round(max / 60000))}. ${learn}</div>
      ${rows.some((r) => !r.live) ? '<div class="row"><button data-act="forgetChars">Esquecer personagens não logados</button></div>' : ''}</div>`;
  }
  const clockDay = (t) => { const d = new Date(t); const today = new Date(); const same = d.toDateString() === today.toDateString(); return (same ? '' : d.toLocaleDateString('pt-BR', { weekday: 'short' }) + ' ') + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };

  // ------------------------------------------------------------------ barra lateral (abaixo das contas)
  const kfmt = (v) => (v == null ? '—' : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)));
  function sideHtml() {
    const ui = cfg.ui.side = cfg.ui.side || { contas: true, stamina: true };
    // Todas as contas (compacto)
    const tot = { xp: 0, lucro: 0 };
    const accRows = cfg.accounts.map((a) => {
      const c = C()[a.id];
      if (!c || !c.name) return '';
      const ph = perHour(c);
      if (ph) { tot.xp += ph.xp; tot.lucro += ph.lucro; }
      const st = c.staminaMin;
      return `<div class="sd-row${a.id === cfg.ui.activeId ? ' sel' : ''}" data-side-acc="${esc2(a.id)}" title="${esc2(a.name)}${c.huntName ? ' · ' + esc2(c.huntName) : ''}">
        ${c.portrait ? `<img class="sd-pic" src="${c.portrait}" alt="">` : `<span class="sd-pic dot" style="background:${esc2(a.color)}"></span>`}
        <div class="sd-main"><b>${esc2(c.name)}</b><span>Lv ${c.level ?? '—'}${c.xpPct != null ? ` · ${c.xpPct}%` : ''}</span></div>
        <div class="sd-num"><span class="${st != null && st <= 30 ? 'w' : ''}">⏱ ${stamina(st)}</span><span>${ph ? `${kfmt(ph.xp)} xp · <i class="${ph.lucro < 0 ? 'w' : 'r'}">${kfmt(ph.lucro)}</i>` : '—'}</span></div></div>`;
    }).join('');
    const contas = accRows ? `<details class="sd-card" data-side="contas" ${ui.contas ? 'open' : ''}><summary>Todas as contas
        <span class="sd-tot">${kfmt(tot.xp)} xp/h · <i class="${tot.lucro < 0 ? 'w' : 'r'}">${kfmt(tot.lucro)}</i>/h</span></summary>${accRows}</details>` : '';
    // Stamina de todos os personagens (compacto)
    const max = stamCfg().maxMs || 12 * 3600000;
    const sRows = staminaRows().map((r) => {
      const pctv = r.min != null ? Math.min(100, (r.min * 60000 / max) * 100) : 0;
      const st = r.live ? (r.hunting ? '<i class="r">caçando</i>' : 'parado') : `≈ visto ${ago(r.lastAt)}`;
      return `<div class="sd-row st${r.live ? '' : ' off'}${r.min != null && r.min <= 30 ? ' low' : ''}" ${r.accId && cfg.accounts.some((a) => a.id === r.accId) ? `data-side-acc="${esc2(r.accId)}"` : ''}>
        ${r.portrait ? `<img class="sd-pic" src="${r.portrait}" alt="">` : '<span class="sd-pic dot"></span>'}
        <div class="sd-main"><b>${esc2(r.name)}</b><span>${st}</span><div class="sd-bar"><i style="width:${pctv}%"></i></div></div>
        <div class="sd-num"><span>${r.live ? '' : '≈'}${hm(r.min)}</span></div></div>`;
    }).join('');
    const pl = planStamina().map((p) => p.nowPick).filter(Boolean).sort((a, b) => b.level - a.level)[0];
    const stam = sRows ? `<details class="sd-card" data-side="stamina" ${ui.stamina ? 'open' : ''}><summary>Stamina dos personagens${pl ? `<span class="sd-tot">jogar: <i class="r">${esc2(pl.name)}</i></span>` : ''}</summary>${sRows}</details>` : '';
    return stam + contas; // de baixo para cima: "Todas as contas" fica no fundo
  }

  function renderSide() {
    const el = document.getElementById('sideInfo');
    if (!el || !cfg) return;
    if (el.contains(document.activeElement)) return;
    el.innerHTML = Lic.pro ? sideHtml() : '';
  }

  function bindSide() {
    const el = document.getElementById('sideInfo');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('click', (e) => {
      const r = e.target.closest('[data-side-acc]');
      if (r) { activate(r.dataset.sideAcc); selected = r.dataset.sideAcc; renderSide(); if (Tools.tab === 'accounts') Tools.render(); }
    });
    el.addEventListener('toggle', (e) => {
      const d = e.target.closest('details[data-side]');
      if (!d) return;
      cfg.ui.side = cfg.ui.side || {};
      cfg.ui.side[d.dataset.side] = d.open;
      save();
    }, true);
  }

  // Item 4: resumo de ganhos por conta + total
  function overviewTable() {
    const tot = { xp: 0, lucro: 0, gasto: 0 };
    const rows = cfg.accounts.map((a) => {
      const c = C()[a.id] || {};
      const st = c.staminaMin;
      const ph = perHour(c);
      if (ph) { tot.xp += ph.xp; tot.lucro += ph.lucro; tot.gasto += ph.gasto; }
      const k = (v) => (v == null ? '—' : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : Math.round(v));
      return `<tr data-act="selAcc" data-id="${esc2(a.id)}" class="${a.id === selected ? 'sel' : ''}">
        <td><span class="dot" style="background:${esc2(a.color)}"></span>${esc2(c.name || a.name)}<br><span class="hint">${esc2(c.huntName || '—')}</span></td>
        <td>${c.level ?? '—'}<br><span class="hint">${c.xpPct != null ? c.xpPct + '%' : ''}</span></td>
        <td>${c.hpMax ? pct(c.hp ?? c.hpMax, c.hpMax) + '%' : '—'}<br><span class="hint">${c.mpMax ? pct(c.mp ?? c.mpMax, c.mpMax) + '%' : ''}</span></td>
        <td class="${st != null && st <= 30 ? 'w' : ''}">${stamina(st)}</td>
        <td>${ph ? k(ph.xp) : '—'}</td><td class="${ph && ph.lucro < 0 ? 'w' : 'r'}">${ph ? k(ph.lucro) : '—'}</td><td>${ph ? k(ph.gasto) : '—'}</td>
      </tr>`;
    }).join('');
    const k = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : Math.round(v));
    return `<table class="mini clickable"><tr><th>Conta</th><th>Lv</th><th>❤/💧</th><th>⏱</th><th>XP/h</th><th>Lucro/h</th><th>Gasto/h</th></tr>${rows}
      <tr class="total"><td><b>Total</b></td><td></td><td></td><td></td><td><b>${k(tot.xp)}</b></td><td class="${tot.lucro < 0 ? 'w' : 'r'}"><b>${k(tot.lucro)}</b></td><td><b>${k(tot.gasto)}</b></td></tr></table>`;
  }

  // Item 5: bestiary — o que está mais perto do próximo marco
  function bestiaryHtml(c) {
    const all = c.bestAll || [];
    if (!all.length) return '<div class="hint">Aguardando dados do bestiary.</div>';
    const ready = all.filter((b) => b.ready);
    const prog = all.filter((b) => !b.ready && b.kills > 0).sort((a, b) => {
      const ea = a.perMin > 0 ? a.left / a.perMin : Infinity, eb = b.perMin > 0 ? b.left / b.perMin : Infinity;
      return a.left - b.left || ea - eb;
    });
    const row = (b) => {
      const eta = b.perMin > 0.2 ? ` · ~${b.left / b.perMin < 60 ? Math.ceil(b.left / b.perMin) + ' min' : (b.left / b.perMin / 60).toFixed(1) + ' h'} no ritmo atual` : '';
      return `<div class="kbar best"><span>${esc2(b.name)} <span class="hint">fase ${b.stage + 1}</span></span><span class="bar"><i style="width:${Math.min(100, (b.progress / (b.size || 1)) * 100)}%"></i></span>
        <span>faltam ${fmt(b.left)} <span class="tag ${b.reward === 'dano' ? 'bad' : 'good'}">+1% ${b.reward === 'dano' ? 'dano' : 'XP'}</span></span></div>${eta ? `<div class="hint eta">${eta.slice(3)}</div>` : ''}`;
    };
    const dmg = all.filter((b) => !b.ready && b.reward === 'dano' && b.kills > 0).sort((a, b) => a.left - b.left)[0];
    return `${ready.length ? `<h5>Prontas para desbloquear</h5>${ready.map((b) => `<div class="eq"><span>${esc2(b.name)} · fase ${b.stage + 1} <span class="tag ${b.reward === 'dano' ? 'bad' : 'good'}">+1% ${b.reward === 'dano' ? 'dano' : 'XP'}</span></span><b>${fmt(b.cost)} gold</b></div>`).join('')}` : ''}
      <h5>Mais perto do próximo marco</h5>${prog.slice(0, 6).map(row).join('') || '<div class="hint">Nenhum monstro com abates ainda.</div>'}
      ${dmg ? `<div class="hint">Próximo bônus de <b>dano</b>: ${esc2(dmg.name)} (faltam ${fmt(dmg.left)} abates).</div>` : ''}
      <div class="hint">Fases dobram de tamanho (2.500, 5.000, 10.000…). A cada 4 fases a recompensa é +1% de dano; nas outras, +1% de XP. Da 2ª fase em diante, desbloqueie no Cyclopedia pagando o custo em gold.</div>`;
  }

  // Item 3: quests e arenas. No Huntera o baú de cada quest abre UMA vez por personagem (as missões
  // podem ser repetidas, mas sem prêmio) e o prêmio de cada arena também só sai uma vez.
  const LOCK = { level: 'nível', kills: 'abates', bosses: 'derrotar bosses antes', key: 'item de acesso', cooldown: 'em espera', stamina: 'precisa de stamina', quest: 'quest anterior', premium: 'premium', closed: 'fechada no momento', soon: 'em breve (ainda não abriu)', mission: 'termine a missão anterior' };
  const hrs = (ms) => { const h = Math.floor(ms / 3600000), m = Math.ceil((ms % 3600000) / 60000); return h ? `${h}h${m ? ' ' + m + 'min' : ''}` : `${m}min`; };
  function questState(c, q) {
    if (q.prizePending) return 'bau';
    if (q.completed) return 'feita';
    const lvlFalta = q.minLevel && c.level && c.level < q.minLevel;
    const needQuest = (q.missions || []).find((m) => m.kind === 'quest' && !m.done);
    if (lvlFalta || needQuest || (q.locked && !['cooldown', 'mission'].includes(q.locked))) return 'bloqueada';
    return (q.missions || []).some((m) => m.done) ? 'andamento' : 'disponivel';
  }
  function questsHtml(c) {
    const qs = c.quests || [];
    let out = '';
    if (qs.length) {
      const ORDER = { bau: 0, andamento: 1, disponivel: 2, bloqueada: 3, feita: 4 };
      const list = qs.map((q) => ({ q, st: questState(c, q) })).sort((a, b) => ORDER[a.st] - ORDER[b.st] || (a.q.minLevel || 0) - (b.q.minLevel || 0));
      const done = list.filter((x) => x.st === 'feita');
      const rows = list.filter((x) => x.st !== 'feita').map(({ q, st }) => {
        const ms = q.missions || [];
        const nDone = ms.filter((m) => m.done).length;
        const cur = ms.find((m) => !m.done) || null;
        const faltas = [];
        if (q.minLevel && c.level && c.level < q.minLevel) faltas.push(`nível ${q.minLevel} (faltam ${q.minLevel - c.level})`);
        for (const m of ms) if (m.kind === 'quest' && !m.done) faltas.push(`concluir a quest ${m.questName || m.name}`);
        if (q.locked && !['level', 'cooldown', 'mission'].includes(q.locked)) faltas.push(LOCK[q.locked] || q.locked);
        const mrow = (m) => {
          let det = '';
          if (m.kind === 'kills' && m.count) det = ` <span class="hint">${fmt(m.kills || 0)}/${fmt(m.count)}${m.species.length ? ' ' + esc2(m.species.join(', ')) : ''}${m.hunts && m.hunts.length ? ' · em ' + esc2(m.hunts.join(', ')) : ''}</span>`;
          if (m.kind === 'quest') det = ` <span class="hint">(${m.done ? 'quest concluída' : 'precisa concluir ' + esc2(m.questName || 'a quest anterior')})</span>`;
          if (m.kind === 'run' && !m.done && m.availableInMs > 0) det = ` <span class="hint">libera em ${hrs(m.availableInMs)}</span>`;
          const lock = !m.done && m.locked && m.locked !== 'cooldown' ? ` <span class="tag">${esc2(LOCK[m.locked] || m.locked)}</span>` : '';
          const icon = m.done ? '✓' : m === cur ? '▶' : '○';
          return `<div class="${m.done ? 'done' : ''}">${icon} ${esc2(m.name)}${det}${lock}</div>`;
        };
        const tag = {
          bau: '<span class="tag good">baú esperando — abra no jogo</span>',
          andamento: `<span class="tag good">em andamento · missão ${Math.min(nDone + 1, ms.length)}/${ms.length}</span>`,
          disponivel: '<span class="tag good">disponível</span>',
          bloqueada: '<span class="tag bad">bloqueada</span>'
        }[st];
        return `<div class="boss"><b>${esc2(q.name)}</b> ${tag} <span class="hint">nível ${q.minLevel}</span>
          ${faltas.length ? `<div class="hint">Falta: ${faltas.map(esc2).join(' · ')}</div>` : ''}
          ${st !== 'bau' ? `<div class="missions">${ms.map(mrow).join('')}</div>` : ''}
          ${q.prizes.length ? `<div class="hint">Prêmio (escolha 1, uma vez): ${esc2(q.prizes.join(', '))}</div>` : ''}</div>`;
      }).join('');
      const doneHtml = done.length ? `<div class="hint" style="margin-top:4px">✓ Concluídas (${done.length}): ${done.map(({ q }) => esc2(q.name) + (q.prizeTaken ? ` <span class="hint">— pegou ${esc2(q.prizeTaken)}</span>` : '')).join(' · ')}</div>` : '';
      out += `<h5>Quests <span class="hint">· ${done.length}/${qs.length} concluídas</span></h5>${rows || '<div class="hint">Todas as quests deste personagem já foram concluídas.</div>'}${doneHtml}
        <div class="hint">Cada baú de quest abre uma única vez por personagem. As missões podem ser refeitas, mas sem prêmio. Algumas quests só liberam depois de concluir outra.</div>`;
    }
    const ar = c.arenas || [];
    if (ar.length) {
      const left = ar.filter((a) => !a.completed);
      out += `<h5>Arenas <span class="hint">· ${ar.length - left.length}/${ar.length} com prêmio já pego</span></h5>` + ar.map((a) => {
        const lvlLow = c.level && a.level && c.level < a.level;
        return `<div class="lrow ${a.completed ? 'dim' : ''}"><div><b>${esc2(a.name)}</b> ${a.completed ? '<span class="tag">✓ prêmio já pego</span>' : `<span class="tag ${lvlLow ? '' : 'good'}">${lvlLow ? 'nível recomendado ' + a.level : 'prêmio disponível'}</span>`} <span class="hint">nível ${a.level} · entrada ${fmt(a.fee)} gp</span>
          ${!a.completed && a.prizes.length ? `<div class="hint">Escolha 1 item ao vencer os 10 bosses: ${esc2(a.prizes.slice(0, 8).join(', '))}${a.prizes.length > 8 ? '…' : ''}</div>` : ''}</div></div>`;
      }).join('') + '<div class="hint">O prêmio de cada arena sai uma única vez. Depois dá para lutar de novo, mas a mesa de prêmios fica vazia (e a entrada é cobrada).</div>';
    } else if (qs.length) out += '<div class="hint">Arenas: abra a aba Arena no jogo uma vez para o app ler quais você já fez.</div>';
    return out;
  }

  // Equipamento como no inventário do jogo: 3 colunas (colar/arma/anel · capacete/armadura/calça/bota · mochila/escudo/munição)
  const PAPERDOLL = [['amulet', 'weapon', 'ring'], ['helmet', 'armor', 'legs', 'boots'], ['backpack', 'shield', 'ammo']];
  const SLOT_PT = { amulet: 'Colar', weapon: 'Arma', ring: 'Anel', helmet: 'Capacete', armor: 'Armadura', legs: 'Calça', boots: 'Bota', backpack: 'Mochila', shield: 'Escudo', ammo: 'Munição' };
  const IMB_COLOR = { damage: '#e25555', fire: '#f07a3a', ice: '#7ec8f0', earth: '#5fbf4a', energy: '#b07cf0', death: '#8a8aa0', holy: '#f0d060', leech: '#e06090', life: '#e06090', mana: '#4a8af0', skill: '#f0a63a', protection: '#6fa0c0', speed: '#3fd0d0', capacity: '#c9b48a', critical: '#ffcc44' };
  function paperdoll(c) {
    const raw = c.equipRaw || {};
    const icons = Tools.T().icons || {};
    const ph = Tools.T().iconPlaceholders || {};
    const slot = (k) => {
      const it = raw[k];
      if (!it) {
        const pid = ph[k];
        return `<div class="pd-slot empty" title="${SLOT_PT[k] || k}: vazio">${pid && icons[pid] ? `<img src="${icons[pid]}" alt="">` : `<span>${(SLOT_PT[k] || k).slice(0, 4)}</span>`}</div>`;
      }
      const ic = icons[it.iconId ?? it.itemId];
      const imbs = it.imbuementSlots ? `<div class="pd-pips">${Array.from({ length: it.imbuementSlots }, (_, i) => {
        const m = (it.imbuements || []).find((x) => x.slot === i);
        const col = m ? (IMB_COLOR[String(m.category || '').toLowerCase()] || '#f0a63a') : '';
        return `<i class="${m ? 'on' : ''}"${col ? ` style="background:${col}"` : ''}></i>`;
      }).join('')}</div>` : '';
      const tip = [it.name, it.tier ? `Tier ${it.tier}` : '', it.attack ? `Ataque ${it.attack}` : '', it.armor ? `Armadura ${it.armor}` : '', it.defense ? `Defesa ${it.defense}` : '',
        it.elementalType ? `Elemento: ${it.elementalType}${it.elementalDamage ? ' ' + it.elementalDamage : ''}` : '',
        it.imbuementSlots ? `Imbuements: ${(it.imbuements || []).length}/${it.imbuementSlots}${(it.imbuements || []).map((m) => m.name ? ' · ' + m.name : '').join('')}` : ''].filter(Boolean).join('\n');
      return `<div class="pd-slot${it.tier ? ' tiered' : ''}" title="${esc2(tip)}">${ic ? `<img src="${ic}" alt="">` : `<span class="pd-name">${esc2(it.name)}</span>`}
        ${it.tier ? `<b class="pd-tier">${it.tier}</b>` : ''}${imbs}${it.count > 1 ? `<small class="pd-count">${it.count}</small>` : it.charges ? `<small class="pd-count ch">${it.charges}</small>` : ''}</div>`;
    };
    return `<div class="paperdoll">${PAPERDOLL.map((col) => `<div class="pd-col">${col.map(slot).join('')}</div>`).join('')}</div>`;
  }

  function equipHtml(c) {
    const eq = c.equip || {};
    const an = Tools.huntAnalysis(c.huntMonsters || undefined);
    const best = an.ms.length ? an.ranking[0] : null;
    const ge = (c.equipEl || {}).arma;
    const wEl = ge ? ({ fire: 'fogo', ice: 'gelo', earth: 'terra', energy: 'energia', death: 'morte', holy: 'sagrado', physical: 'fisico' }[ge] || weaponElement(eq.arma)) : weaponElement(eq.arma);
    let warn = '';
    if (eq.arma && best && wEl && wEl !== best && (an.score[wEl] ?? 100) < an.score[best] - 4) {
      warn = `<div class="warnbox">⚠ Sua arma (${esc2(eq.arma)}) é de ${Tools.EL_ICON[wEl]} ${Tools.EL_NAME[wEl]} (${Math.round(an.score[wEl])}%). Nesta caçada, ${Tools.EL_ICON[best]} ${Tools.EL_NAME[best]} dá ${Math.round(an.score[best])}%.</div>`;
    } else if (eq.arma && best && wEl === best) {
      warn = `<div class="okbox">✓ Arma no melhor elemento da caçada (${Tools.EL_ICON[best]} ${Tools.EL_NAME[best]}).</div>`;
    }
    const none = !Object.keys(eq).length;
    const hasRaw = c.equipRaw && Object.keys(c.equipRaw).length;
    const list = SLOTS.filter(([k]) => eq[k]).map(([k, label]) => `<div class="eq"><span class="hint">${label}</span><b>${esc2(eq[k])}</b></div>`).join('');
    const body = hasRaw
      ? `<div class="pd-wrap">${paperdoll(c)}<div class="pd-list">${list}</div></div>`
      : `<div class="eqgrid">${SLOTS.map(([k, label]) => `<div class="eq"><span class="hint">${label}</span><b>${esc2(eq[k] || '—')}</b></div>`).join('')}</div>`;
    return `${body}${warn}
      <div class="hint">${none ? 'Aguardando a conta entrar no jogo.' : 'Atualizado ' + ago(c.equipAt) + '.'}</div>`;
  }

  // Todos os bosses do jogo, com o que falta para cada um (nível, abates, bosses anteriores e chave).
  const OPEN_LOCKS = new Set([null, undefined, 'cooldown', 'closed', 'stamina']);
  function bossesHtml(c) {
    const cat = Tools.T().bossCatalog || [];
    const daily = c.bosses || {};
    const killed = c.bossKills || {};
    if (!cat.length) {
      const { lib, prox } = bossStatus(c);
      return `<h5>Bosses</h5>${[...lib, ...prox].map((b) => `<div class="boss"><b>${esc2(b.name)}</b></div>`).join('') || '<div class="hint">Aguardando a lista de bosses do jogo.</div>'}`;
    }
    const rows = cat.map((b) => {
      const d = daily[b.name];
      const reqs = [];
      let missing = 0, total = 0;
      // nível
      total++;
      const lvOk = !b.minLevel || (c.level && c.level >= b.minLevel);
      if (!lvOk) missing++;
      reqs.push(`<span class="req ${lvOk ? 'ok' : ''}">${lvOk ? '✓' : '✗'} nível ${b.minLevel}${!lvOk && c.level ? ` (faltam ${b.minLevel - c.level})` : ''}</span>`);
      // bosses anteriores
      for (const name of b.bosses || []) {
        total++;
        const ok = d ? !(d.bossesMissing || []).includes(name) : (killed[name] || 0) > 0;
        if (!ok) missing++;
        reqs.push(`<span class="req boss-req ${ok ? 'ok' : ''}">${ok ? '✓' : '✗'} derrotar ${esc2(name)}</span>`);
      }
      // abates
      let killsHtml = '';
      if (d && (d.kills || []).length) {
        total++;
        const done = d.kills.every((k) => k.tem >= k.precisa);
        if (!done) missing++;
        killsHtml = d.kills.map((k) => `<div class="kbar"><span>${esc2(k.mon)}</span><span class="bar"><i style="width:${Math.min(100, (k.tem / (k.precisa || 1)) * 100)}%"></i></span><span>${fmt(k.tem)}/${fmt(k.precisa)}</span></div>`).join('');
      } else if (b.kills) {
        total++;
        reqs.push(`<span class="req info">abater ${fmt(b.kills.count)} ${b.kills.each ? 'de cada: ' : 'entre: '}${esc2(b.kills.monsters.join(', '))}</span>`);
      }
      if (d && d.key && !d.key.access) reqs.push(`<span class="req info">🔑 ${esc2(d.key.name || 'chave')}${d.key.trophy ? ` (ou ${esc2(d.key.trophy)} uma vez)` : ''}</span>`);
      if (b.staminaMin) reqs.push(`<span class="req info">⏱ ${b.staminaMin} min de stamina</span>`);
      const open = d && OPEN_LOCKS.has(d.locked) && lvOk;
      let status;
      if (open && d.locked === 'cooldown') status = `<span class="tag">em espera${d.availableAt && d.availableAt > Date.now() ? ' ' + Math.ceil((d.availableAt - Date.now()) / 3600000) + 'h' : ''}</span>`;
      else if (open) status = '<span class="tag good">liberado</span>';
      else status = `<span class="tag bad">bloqueado</span>`;
      const kc = killed[b.name] || 0;
      if (open) {
        // acesso já conquistado: sem requisitos nem abates, só a situação da entrada
        const wait = d.locked === 'cooldown' && d.availableAt && d.availableAt > Date.now() ? d.availableAt - Date.now() : 0;
        const h = Math.floor(wait / 3600000), m = Math.ceil((wait % 3600000) / 60000);
        const entry = wait ? `<span class="tag">nova entrada em ${h ? h + 'h ' : ''}${m}min</span>` : '<span class="tag good">entrada diária liberada</span>';
        const key = d.key && !d.key.access ? ` <span class="req info">🔑 ${esc2(d.key.name || 'chave')}</span>` : '';
        return { open, missing, total, level: b.minLevel, html: `<div class="boss ok"><b>${esc2(b.name)}</b> <span class="tag good">✓ liberado</span> ${entry}${key}${kc ? ` <span class="hint">derrotado ${kc}×</span>` : ''}</div>` };
      }
      return { open, missing, total, level: b.minLevel, html: `<div class="boss"><b>${esc2(b.name)}</b> ${status}${kc ? ` <span class="hint">derrotado ${kc}×</span>` : ''}
        <div class="reqs">${reqs.join('')}</div>${killsHtml}</div>` };
    });
    rows.sort((a, b) => (b.open - a.open) || (a.missing - b.missing) || (a.level - b.level));
    const lib = rows.filter((r) => r.open), prox = rows.filter((r) => !r.open);
    return `<h5>Liberados (${lib.length})</h5>${lib.map((r) => r.html).join('') || '<div class="hint">Nenhum ainda.</div>'}
      <h5>Bloqueados (${prox.length}) — mais perto primeiro</h5>${prox.map((r) => r.html).join('')}
      <div class="hint">${cat.length} bosses no jogo. Requisitos lidos do próprio Huntera.</div>`;
  }


  function setHtml(accId) {
    const c = C()[accId] || {};
    const auto = Tools.autoSet(accId);
    if (!auto) return '<div class="hint">Aguardando vocação, nível e caçada da conta.</div>';
    const r = auto.r;
    const best = auto.an.ranking[0];
    const defLabel = (d) => (d.tipo === 'escudo' ? 'Defesa' : d.tipo === 'grupo' ? 'Party' : d.tipo === 'bloqueio' ? 'Bloqueio' : 'Cura');
    const items = [['Alvo único', r.unico, false], ['Área', r.area, false], ['Runa', r.runa, true], ...(r.def || []).map((d) => [defLabel(d), d, false])].filter((x) => x[1]);
    const card = ([lab, sp, isRune]) => {
      const words = sp.palavras && !/runa/i.test(sp.palavras) ? sp.palavras : '';
      const el = sp.mult ? `<span class="tag ${sp.mult > 100 ? 'good' : sp.mult < 90 ? 'bad' : ''}">${Tools.EL_ICON[sp.el]} ${Math.round(sp.mult)}%</span>` : '';
      return `<div class="rec${sp.known ? ' known' : ''}">${iconHtml(spellKey(sp, isRune), 'ic32 rec-ic')}
        <div class="rec-txt"><small>${lab}</small><b>${esc2(sp.nome)}</b>${words ? `<span class="hint">${esc2(words)}</span>` : ''}</div>
        <div class="rec-tags">${el}${sp.known ? '<span class="tag good">já usa</span>' : ''}</div></div>`;
    };
    return `<div class="hint">Caçada: <b>${esc2(auto.hunt)}</b> · melhor elemento ${Tools.EL_ICON[best]} ${Tools.EL_NAME[best]} (${Math.round(auto.an.score[best])}%)</div>
      <div class="rec-grid">${items.map(card).join('')}</div>
      <h5>Na sua barra de ações</h5>${actionBarHtml(c, auto.an)}`;
  }

  function otherChars(c) {
    const all = Object.values(Tools.T().charsByName || {}).filter((x) => x.name && x.name !== c.name);
    if (!all.length) return '';
    return `<div class="card"><h4>Outros personagens já vistos</h4>${all.map((x) => `<div class="eq other">${x.portrait ? pimg(x.portrait, 'portrait sm') : ''}<span class="grow">${esc2(x.name)} <span class="hint">${esc2(x.voc || '')}${x.accName ? ' · ' + esc2(x.accName) : ''}</span></span><b>Lv ${x.level ?? '—'}</b></div>`).join('')}</div>`;
  }

  function detailHtml(accId) {
    const a = cfg.accounts.find((x) => x.id === accId);
    const c = C()[accId] || {};
    if (!a) return '';
    const sk = c.skills || {};
    const skills = Object.keys(sk).length
      ? `<div class="skills2">${Object.entries(sk).map(([k, v]) => `<div class="sk-row"><span class="sk-name">${k.replace(' Fighting', '')}</span>
          <span class="sk-bar" title="${v.pct}% para o próximo nível"><i style="width:${Math.max(0, Math.min(100, v.pct || 0))}%"></i><em>${v.pct || 0}%</em></span>
          <b class="sk-val">${v.lv}</b></div>`).join('')}</div>`
      : '<div class="hint">Abra a tela Personagem no jogo para ler skills e detalhes.</div>';
    const prot = c.prot ? Object.entries(c.prot).filter(([, v]) => v).map(([k, v]) => `<span class="chip">${k} ${v}%</span>`).join('') || '<span class="hint">nenhuma</span>' : '';
    return `
    <div class="card"><div class="char-head">${c.portrait ? pimg(c.portrait, 'portrait lg') : ''}<div><h4>${esc2(c.name || a.name)}</h4><div class="hint">${esc2(c.voc || '')} ${c.level ? '· Lv ' + c.level : ''}${c.look && c.look.mountId ? ' · montado' : ''}${c.look && c.look.addons ? ` · addons ${c.look.addons === 3 ? '1 e 2' : c.look.addons}` : ''}</div></div></div>
      ${bar('❤ Vida', c.hp ?? c.hpMax, c.hpMax, '#e25563')}
      ${bar('💧 Mana', c.mp ?? c.mpMax, c.mpMax, '#4a7bf0')}
      <div class="kv">
        <div><span class="hint">Stamina</span><b class="${c.staminaMin != null && c.staminaMin < 60 ? "warn" : ""}">${stamina(c.staminaMin)}</b></div>
        <div><span class="hint">Próximo nível</span><b>${c.xpPct != null ? c.xpPct + '%' : '—'}</b></div>
        <div><span class="hint">Falta de XP</span><b>${fmt(c.xpLeft)}</b></div>
        <div><span class="hint">Bônus de XP</span><b>${c.xpBonus != null ? '+' + c.xpBonus + '%' : '—'}</b></div>
        <div><span class="hint">Bestiary</span><b>${c.bestTotal ? c.bestDone + ' / ' + c.bestTotal : '—'}</b></div>
        <div><span class="hint">Premium</span><b>${c.premiumDays != null ? c.premiumDays + ' dias' : '—'}</b></div>
        ${c.xpH ? `<div><span class="hint">XP/h${c.anEst ? ' (estimado)' : ''}</span><b>${esc2(c.xpH)}</b></div>` : ''}
        ${c.anEst && c.saldoH ? `<div><span class="hint" title="Conta grátis do Huntera: o app soma o loot que entra na janela de loot (sem descontar poções)">Loot/h (estimado)</span><b>${esc2(c.saldoH)}</b></div>` : ''}
        ${c.saldo ? `<div><span class="hint">Saldo</span><b>${esc2(c.saldo)}</b></div>` : ''}
        <div><span class="hint">Dano</span><b>${esc2(c.dano || '—')}</b></div>
        <div><span class="hint">Capacidade</span><b>${c.cap != null ? fmt(Math.round(c.cap)) + ' oz' : '—'}</b></div>
      </div>
      <div class="hint">Atualizado ${ago(c.updated)}.</div>
    </div>
    <div class="card"><h4>Skills</h4>${skills}${prot ? `<div style="margin-top:6px"><span class="hint">Proteções:</span> ${prot}</div>` : ''}</div>
    ${typeof Extras !== 'undefined' ? `<div class="card"><h4>📋 Lista diária</h4>${Extras.dailyHtml(c)}</div>
    <div class="card"><h4>💰 Lucro real por caçada</h4>${Extras.profitHtml(c)}</div>
    <div class="card"><h4>🎯 Meta de nível</h4>${Extras.goalHtml(c)}</div>` : ''}
    <div class="card"><h4>💎 Loot valioso: onde ir</h4><div class="scrollbox">${lootHtml(c)}</div></div>
    <div class="card"><h4>Você x comunidade</h4>${compareHtml(c)}</div>
    <div class="card"><h4>Histórico</h4>${historyHtml(c)}${typeof Extras !== 'undefined' ? Extras.exportHtml() : ''}</div>
    <div class="card"><h4>Equipamento</h4>${equipHtml(c)}</div>
    <div class="card"><h4>Magias e runas recomendadas</h4>${setHtml(accId)}</div>
    <div class="card"><h4>Bestiary <span class="hint">${c.bestTotal ? c.bestDone + ' / ' + c.bestTotal + ' concluídas' : ''}</span></h4>${bestiaryHtml(c)}</div>
    <div class="card"><h4>Bosses, quests e arenas</h4><div class="scrollbox">${bossesHtml(c)}${questsHtml(c)}</div></div>
    ${otherChars(c)}
    <div class="card"><h4>Diagnóstico</h4>
      <div class="hint">Se alguma informação não aparecer, abra a tela no jogo e clique abaixo. O arquivo tem só o texto da tela (sem senhas). Envie para ajustarmos a leitura.</div>
      <div class="row"><button data-act="diag" data-id="${esc2(accId)}">Salvar diagnóstico</button></div>
    </div>`;
  }

  // ------------------------------------------------------------------ histórico diário por personagem
  const dayKey = (t) => new Date(t).toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso local
  function recordHistory(s, now) {
    if (!s.name || s.level == null) return;
    const t = Tools.T();
    t.history = t.history || {};
    const h = (t.history[s.name] = t.history[s.name] || { days: {} });
    const d = (h.days[dayKey(now)] = h.days[dayKey(now)] || { lvl: s.level, gain: 0, loot: 0, waste: 0, huntMs: 0, kills: 0 });
    // XP ganha: diferença desde a última leitura (somando a virada de nível)
    const last = h.last;
    if (last && s.experience != null) {
      let gain = 0;
      if (s.level === last.lvl) gain = s.experience - last.exp;
      else if (s.level === last.lvl + 1 && last.need) gain = last.need - last.exp + s.experience;
      if (gain > 0 && gain < 5e8) d.gain += gain;
    }
    h.last = { lvl: s.level, exp: s.experience, need: s.experienceNeeded };
    d.lvl = s.level;
    // loot, gastos e tempo de caçada pelo analisador (só o que mudou desde a última leitura)
    const an = s.analyzer;
    if (an) {
      const p = h.an;
      const same = p && p.startedAt === an.startedAt && an.durationMs >= p.ms;
      const dl = same ? an.lootValue - p.loot : an.lootValue, dw = same ? an.waste - p.waste : an.waste;
      const dm = same ? an.durationMs - p.ms : an.durationMs, dk = same ? an.kills - p.kills : an.kills;
      if (!p || same || p.startedAt !== an.startedAt) {
        d.loot += Math.max(0, dl); d.waste += Math.max(0, dw); d.huntMs += Math.max(0, dm); d.kills += Math.max(0, dk);
      }
      h.an = { startedAt: an.startedAt, loot: an.lootValue, waste: an.waste, ms: an.durationMs, kills: an.kills };
    }
    h.voc = s.vocation; h.level = s.level; h.exp = s.experience; h.need = s.experienceNeeded; h.at = now;
    const keys = Object.keys(h.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete h.days[k];
  }

  function historyHtml(c) {
    const h = c.name && (Tools.T().history || {})[c.name];
    if (!h) return '<div class="hint">O histórico começa a ser gravado hoje.</div>';
    const days = [];
    for (let i = 29; i >= 0; i--) { const k = dayKey(Date.now() - i * 86400000); days.push({ k, ...(h.days[k] || {}) }); }
    const last7 = days.slice(-7);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
    const xpDay = avg(last7.map((d) => d.gain || 0));
    const profDay = avg(last7.map((d) => (d.loot || 0) - (d.waste || 0)));
    const huntDay = avg(last7.map((d) => d.huntMs || 0)) / 3600000;
    const left = h.need != null && h.exp != null ? Math.max(0, h.need - h.exp) : null;
    const eta = left != null && xpDay > 0 ? left / xpDay : null;
    const W = 300, H = 80, max = Math.max(1, ...days.map((d) => d.gain || 0));
    const bw = W / days.length;
    const bars = days.map((d, i) => {
      const bh = ((d.gain || 0) / max) * (H - 14);
      return `<rect x="${(i * bw + 1).toFixed(1)}" y="${(H - bh).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${i === days.length - 1 ? '#f0a63a' : '#4cc38a'}"><title>${d.k.slice(8, 10)}/${d.k.slice(5, 7)}: ${fmt(d.gain || 0)} XP${d.lvl ? ' · lv ' + d.lvl : ''}${d.loot ? ' · lucro ' + fmt((d.loot || 0) - (d.waste || 0)) : ''}</title></rect>`;
    }).join('');
    const ups = days.filter((d, i) => i && d.lvl && days[i - 1].lvl && d.lvl > days[i - 1].lvl).map((d) => {
      const i = days.indexOf(d);
      return `<text x="${(i * bw + bw / 2).toFixed(1)}" y="9" font-size="7" text-anchor="middle" fill="#f0a63a">${d.lvl}</text>`;
    }).join('');
    const etaTxt = eta != null ? (eta < 1 ? `hoje (${Math.round(eta * 24)} h)` : `em ~${Math.ceil(eta)} dias (${new Date(Date.now() + eta * 86400000).toLocaleDateString('pt-BR')})`) : 'jogue alguns dias para estimar';
    return `<svg class="hist-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}${ups}</svg>
      <div class="pc-axis"><span>${days[0].k.slice(8, 10)}/${days[0].k.slice(5, 7)}</span><span>XP por dia (30 dias) · números = nível novo</span><span>hoje</span></div>
      <div class="kv">
        <div><span class="hint">XP/dia (7 dias)</span><b>${fmt(Math.round(xpDay))}</b></div>
        <div><span class="hint">Lucro/dia (7 dias)</span><b class="${profDay < 0 ? 'warn' : ''}">${fmt(Math.round(profDay))}</b></div>
        <div><span class="hint">Caçando/dia</span><b>${huntDay.toFixed(1)} h</b></div>
        <div><span class="hint">Nível ${(h.level || 0) + 1}</span><b>${etaTxt}</b></div>
      </div>`;
  }

  // ------------------------------------------------------------------ planejador de stamina (prioriza o maior nível)
  // Quem caçar: primeiro só entra quem tem stamina que vale a pena (6 h ou mais, ou cheia);
  // entre esses, o de MAIOR NÍVEL. Um nível alto com 2 h espera recarregar enquanto um nível menor
  // com 12 h (que está desperdiçando recarga) caça. Se ninguém tem 6 h, vale nível × stamina.
  const WORTH = 6 * 3600000;
  function planStamina() {
    const rows = staminaRows();
    const max = STAMINA_MAX_MS, step = 10 * 60000, horizon = 24 * 3600000, MIN_START = 60 * 60000;
    const groups = new Map();
    for (const r of rows) {
      const g = r.accId && cfg.accounts.some((a) => a.id === r.accId) ? r.accId : '_';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ name: r.name, level: r.level || 0, ms: (r.min ?? 0) * 60000, hunting: !!(r.live && r.hunting), voc: r.voc });
    }
    const out = [];
    for (const [accId, chars] of groups) {
      const top = Math.max(1, ...chars.map((c) => c.level || 0));
      // agora: aceita a partir de 1 h; nas próximas caçadas, só com 6 h (evita sessões picadas de 1 h)
      const pick = (min = MIN_START) => {
        const worth = chars.filter((c) => c.ms >= Math.min(WORTH, max - 5 * 60000));
        if (worth.length) return worth.sort((a, b) => b.level - a.level || b.ms - a.ms)[0];
        return chars.filter((c) => c.ms >= min).sort((a, b) => (b.ms / max) * (b.level / top) - (a.ms / max) * (a.level / top))[0] || null;
      };
      const huntingNow = chars.find((c) => c.hunting) || null;
      const best = pick();
      // sugestão de troca: quem está caçando tem pouca stamina e outro está com a stamina cheia parada
      const swap = huntingNow && best && best !== huntingNow && huntingNow.ms < 3 * 3600000 && best.ms >= max - 5 * 60000 ? best : null;
      const segs = [];
      let cur = huntingNow || best;
      const now = Date.now();
      let segStart = now;
      const nowPick = cur;
      const nowInfo = cur ? { ms: cur.ms } : null;
      const higher = cur ? chars.filter((c) => c !== cur && c.level > cur.level && c.ms >= MIN_START) : [];
      const full = chars.filter((c) => c !== cur && c.ms >= max - 5 * 60000);
      for (let t = 0; t < horizon; t += step) {
        if (cur && cur.ms <= 0) { segs.push({ name: cur.name, level: cur.level, from: segStart, to: now + t }); cur = null; }
        if (!cur) { cur = pick(t === 0 ? MIN_START : WORTH); if (cur) segStart = now + t; }
        for (const c of chars) c.ms = c === cur ? Math.max(0, c.ms - step) : Math.min(max, c.ms + step);
      }
      if (cur) segs.push({ name: cur.name, level: cur.level, from: segStart, to: now + horizon, open: true });
      out.push({ accId, nowPick, nowInfo, higher, swap, segs, full, count: chars.length });
    }
    return out;
  }
  function planHtml() {
    const plans = planStamina().filter((p) => p.count);
    if (!plans.length) return '';
    const hhmm = (t) => clockDay(t);
    const hm = (ms) => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };
    const body = plans.map((p) => {
      const acc = cfg.accounts.find((a) => a.id === p.accId);
      const now = p.nowPick ? `<b>${esc2(p.nowPick.name)}</b> <span class="hint">lv ${p.nowPick.level} · ${hm(p.nowInfo.ms)} de stamina</span>` : '<span class="hint">ninguém com 1 h de stamina agora</span>';
      const why = p.nowPick && p.higher.length && !p.nowPick.hunting
        ? `<div class="hint">${p.higher.map((c) => `${esc2(c.name)} (lv ${c.level})`).join(', ')} tem nível maior, mas menos stamina: vale caçar com ${esc2(p.nowPick.name)} primeiro para não desperdiçar a recarga.</div>` : '';
      const swap = p.swap ? `<div class="warnbox">💡 Vale trocar para <b>${esc2(p.swap.name)}</b> (lv ${p.swap.level}, stamina ${p.swap.ms >= STAMINA_MAX_MS - 5 * 60000 ? 'cheia' : hm(p.swap.ms)}): ${esc2(p.nowPick.name)} está com menos stamina.</div>` : '';
      const tl = p.segs.slice(0, 5).map((sg) => `<span class="plan-seg" title="${hhmm(sg.from)} → ${sg.open ? 'continua' : hhmm(sg.to)}">${esc2(sg.name)} <small>${hhmm(sg.from)}${sg.open ? '…' : '–' + hhmm(sg.to).split(' ').pop()}</small></span>`).join('<span class="hint">→</span>');
      const waste = p.full.length ? `<div class="warnbox">⚠ Stamina cheia e parada (recarga desperdiçada): ${p.full.map((c) => esc2(c.name)).join(', ')}</div>` : '';
      return `<div class="plan"><div class="plan-head">${acc ? `<span class="dot" style="background:${esc2(acc.color)}"></span>${esc2(acc.name)}` : 'Outros'} · jogar agora: ${now}</div>${why}${swap}
        <div class="plan-tl">${tl || '<span class="hint">sem caçadas nas próximas 24 h</span>'}</div>${waste}</div>`;
    }).join('');
    return `<div class="card"><h4>Planejador de stamina</h4>${body}
      <div class="hint">Por conta do jogo (um personagem online por vez). Escolhe entre quem tem <b>6 h ou mais de stamina</b> (ou cheia) o de <b>maior nível</b>; nível alto com pouca stamina espera recarregar enquanto outro com a stamina cheia caça. Enquanto um caça, os outros recarregam 1 min por minuto, até 12 h.</div></div>`;
  }

  // ------------------------------------------------------------------ comparação com a comunidade
  function compareHtml(c) {
    const rows = ((Tools.T().huntStats || {}).rows) || [];
    const hi = c.huntInfo, an = c.an;
    if (!hi || !an || !(an.durationMs > 10 * 60000)) return '<div class="hint">Aparece durante uma caçada (depois de 10 min).</div>';
    const same = rows.filter((r) => r.hunt_id === hi.id && r.mode === hi.mode);
    const row = same.find((r) => r.tier === hi.tier) || same.sort((a, b) => b.samples - a.samples)[0];
    if (!row) return `<div class="hint">Ainda não há médias da comunidade para ${esc2(hi.name)} (${hi.mode}).</div>`;
    const h = an.durationMs / 3600000;
    const mine = { xp: an.experience / h, raw: an.rawExperience != null ? an.rawExperience / h : null, loot: an.lootValue / h, profit: (an.lootValue - an.waste) / h };
    const cmp = (v, m) => { if (v == null || !m) return ''; const d = Math.round(((v - m) / Math.abs(m)) * 100); return `<span class="tag ${d >= 5 ? 'good' : d <= -5 ? 'bad' : ''}">${d > 0 ? '+' : ''}${d}%</span>`; };
    const line = (label, v, m) => `<div class="cmp-row"><span>${label}</span><b>${fmt(Math.round(v ?? 0))}</b><span class="hint">média ${fmt(Math.round(m ?? 0))}</span>${cmp(v, m)}</div>`;
    return `<div class="hint">${esc2(hi.name)} · ${esc2(row.tier_name || 'tier ' + ((row.tier ?? 0) + 1))} · ${hi.mode === 'party' ? 'party' : 'solo'} · ${row.players} jogadores, níveis ${row.min_level}–${row.max_level}</div>
      ${an.estimated ? '<div class="hint">Conta grátis do Huntera: valores estimados pelo app (XP de cada abate e itens da janela de loot; gastos com poções não entram).</div>' : ''}
      ${line('XP/h', mine.xp, row.xp_h)}${mine.raw != null ? line('XP base/h', mine.raw, row.raw_xp_h) : ''}${line('Loot/h', mine.loot, row.loot_h)}${line('Lucro/h', mine.profit, row.profit_h)}`;
  }

  // ------------------------------------------------------------------ loot valioso: caçadas, quests e bosses recomendados
  const RAR_PT = { 'semi-rare': 'semi-raro', rare: 'raro', 'very-rare': 'muito raro' };
  const RAR_W = { 'semi-rare': 1, rare: 3, 'very-rare': 10 };
  function itemValue(id) {
    const it = ((Tools.T().lootIntel || {}).items || {})[id] || {};
    return Math.max(it.auction || 0, it.npc || 0);
  }
  function lootPlan(c) {
    const li = Tools.T().lootIntel;
    if (!li) return null;
    const lvl = c.level || 0;
    const stats = ((Tools.T().huntStats || {}).rows) || [];
    // caçadas: melhor item raro de cada nível de caçada que combina com o nível do personagem
    const tiers = [];
    for (const h of li.hunts || []) for (const t of h.tiers || []) {
      if (!t.loot.length) continue;
      const st = stats.filter((r) => r.hunt_id === h.id && r.tier === t.tier);
      const lvOk = !st.length || st.some((r) => lvl >= r.min_level * 0.9 && lvl <= r.max_level * 1.3);
      const items = t.loot.map((l) => ({ ...l, value: itemValue(l.itemId) })).sort((a, b) => b.value * RAR_W[b.rarity] - a.value * RAR_W[a.rarity]);
      const score = items.reduce((a, x) => a + x.value * (x.rarity === 'very-rare' ? 0.002 : x.rarity === 'rare' ? 0.01 : 0.03), 0);
      tiers.push({ hunt: h.name, tier: t.name, items, score, lvOk, community: st.length ? st[0] : null });
    }
    tiers.sort((a, b) => (b.lvOk - a.lvOk) || (b.score - a.score));
    // quests: prêmios garantidos (o baú abre uma vez por personagem)
    const qs = (li.quests || []).map((q) => {
      const mine = (c.quests || []).find((x) => x.name === q.name) || null;
      const prizes = q.prizes.map((id) => ({ itemId: id, value: itemValue(id) })).sort((a, b) => b.value - a.value);
      const total = prizes.reduce((a, x) => a + x.value, 0);
      let status = 'fazer';
      if (mine && mine.completed && !mine.prizePending) status = 'feita';
      else if (lvl && lvl < q.minLevel) status = 'nivel';
      else if (mine && questState(c, mine) === 'bloqueada') status = 'bloqueada';
      else if (mine && questState(c, mine) === 'andamento') status = 'espera';
      return { ...q, prizes, total, status, mine };
    }).sort((a, b) => ({ fazer: 0, espera: 1, bloqueada: 2, nivel: 3, feita: 4 }[a.status] - { fazer: 0, espera: 1, bloqueada: 2, nivel: 3, feita: 4 }[b.status]) || b.total - a.total);
    // bosses: disponíveis hoje, o "boosted" (mais loot) primeiro, e quando voltam
    const boostId = li.boost && li.boost.endsAt > Date.now() ? li.boost.bossId : null;
    const cat = Tools.T().bossCatalog || [];
    const bosses = Object.values(c.bosses || {}).map((b) => {
      const id = (cat.find((x) => x.name === b.name) || {}).id;
      const boosted = id && id === boostId;
      const ready = (b.locked == null) && (!b.availableAt || b.availableAt <= Date.now());
      const wait = b.locked === 'cooldown' || (b.availableAt && b.availableAt > Date.now());
      return { ...b, boosted, ready, wait };
    }).filter((b) => b.ready || b.wait || b.boosted).sort((a, b) => (b.boosted - a.boosted) || (b.ready - a.ready) || ((b.levelMin || 0) - (a.levelMin || 0)));
    return { tiers, qs, bosses, boost: li.boost };
  }
  function lootIconIds(accId) {
    const c = C()[accId];
    const p = c && lootPlan(c);
    if (!p) return [];
    const ids = new Set();
    for (const t of p.tiers.slice(0, 6)) for (const it of t.items.slice(0, 4)) ids.add(it.itemId);
    for (const q of p.qs.slice(0, 7)) for (const it of q.prizes.slice(0, 4)) ids.add(it.itemId);
    return [...ids];
  }
  function itemChip(id, extra = '') {
    const it = ((Tools.T().lootIntel || {}).items || {})[id] || {};
    const icon = (Tools.T().actionIcons || {})['item:' + id];
    const v = Math.max(it.auction || 0, it.npc || 0);
    const name = it.name || 'item ' + id;
    return `<span class="lchip" title="${esc2(name)}${it.auction ? ' · leilão ~' + fmt(it.auction) : ''}${it.npc ? ' · NPC ' + fmt(it.npc) : ''}">${icon ? `<img src="${icon}" alt="">` : ''}<span>${esc2(name)}${extra}</span>${v ? `<b>${kfmt(v)}</b>` : ''}<i data-act="monItem" data-name="${esc2(name)}" title="Monitorar no leilão">＋</i></span>`;
  }
  function lootHtml(c) {
    const p = lootPlan(c);
    if (!p) return '<div class="hint">Aguardando o catálogo do jogo (abra o jogo nesta conta).</div>';
    const until = (t) => clockDay(t);
    const tiers = p.tiers.slice(0, 6).map((t) => `<div class="lrow"><div><b>${esc2(t.hunt)}</b> <span class="hint">${esc2(t.tier)}</span>${t.lvOk ? '' : ' <span class="tag">fora do seu nível</span>'}
        ${t.community ? `<span class="hint"> · ${kfmt(t.community.profit_h)}/h de lucro na comunidade</span>` : ''}</div>
        <div class="lchips">${t.items.slice(0, 4).map((it) => itemChip(it.itemId, ` <em class="rar-${it.rarity}">${RAR_PT[it.rarity]}</em>`)).join('')}</div></div>`).join('');
    const qLabel = { fazer: '<span class="tag good">fazer</span>', espera: '<span class="tag good">em andamento</span>', bloqueada: '<span class="tag bad">bloqueada</span>', nivel: '<span class="tag">nível</span>', feita: '<span class="tag">baú já aberto</span>' };
    const qs = p.qs.map((q) => `<div class="lrow ${q.status === 'feita' ? 'dim' : ''}"><div><b>${esc2(q.name)}</b> ${qLabel[q.status]} <span class="hint">nível ${q.minLevel}${q.total ? ' · prêmios ~' + kfmt(q.total) : ''}${q.status === 'feita' ? ' · pode repetir, mas o baú não abre de novo' : ''}</span></div>
        <div class="lchips">${q.prizes.slice(0, 4).map((it) => itemChip(it.itemId)).join('')}</div></div>`).join('');
    const bs = p.bosses.slice(0, 10).map((b) => `<div class="lrow"><div><b>${esc2(b.name)}</b> ${b.boosted ? `<span class="tag good">+${p.boost.lootBonusPercent}% loot até ${until(p.boost.endsAt)}</span>` : ''}
        ${b.ready ? '<span class="tag good">disponível hoje</span>' : `<span class="tag">volta ${b.availableAt ? until(b.availableAt) : 'amanhã'}</span>`}</div></div>`).join('');
    return `<h5>Caçadas com drops raros para o seu nível</h5>${tiers || '<div class="hint">Abra o catálogo de caçadas no jogo.</div>'}
      <h5>Quests (prêmio garantido no baú, uma vez por personagem)</h5>${qs || '<div class="hint">Sem dados de quests ainda.</div>'}
      <h5>Bosses para refazer</h5>${bs || '<div class="hint">Nenhum boss liberado ainda.</div>'}
      <div class="hint">Valor = referência do leilão do jogo (ou preço no NPC). Drops "muito raros" valem mais, mas caem bem menos. Bosses diários e o "boosted" (bônus de loot) renovam a cada dia; derrotar bosses soma pontos no Bosstiary, que aumentam a chance de loot. Toque em ＋ para monitorar o preço no leilão.</div>`;
  }

  function html() {
    if (!selected || !cfg.accounts.some((a) => a.id === selected)) selected = cfg.ui.activeId;
    if (!cfg.accounts.length) return '<div class="hint">Nenhuma conta aberta.</div>';
    // com a barra lateral aberta, stamina e "Todas as contas" ficam nela (abaixo das contas)
    const top = planHtml() + (cfg.ui.sidebarCollapsed ? `${staminaCard()}<div class="card"><h4>Todas as contas</h4>${overviewTable()}
      <div class="hint">Toque numa conta para ver o resumo. Ganhos por hora vêm do analisador de caçada do jogo. Tudo é atualizado a cada 5 segundos.</div></div>` : '');
    return `${typeof Extras !== 'undefined' ? Extras.dailySummaryHtml() : ''}${top}${detailHtml(selected)}`;
  }

  function onClick(act, el) {
    if (act === 'selAcc') { selected = el.dataset.id; return true; }
    if (act === 'addToParty') {
      const a = cfg.accounts.find((x) => x.id === el.dataset.id);
      const c = C()[el.dataset.id] || {};
      Tools.T().party.push({ name: c.name || a.name, voc: vocCode(c.voc || '') || 'K', level: c.level || 50, ml: c.skills?.['Magic Level']?.lv || '', accountId: a.id });
      return true;
    }
    if (act === 'diag') { saveDiag(el.dataset.id); return false; }
    if (act === 'clearAlerts') { alerts().length = 0; updateBell(); return true; }
    if (act === 'forgetChars') {
      const live = new Set(cfg.accounts.map((a) => (C()[a.id] || {}).name).filter(Boolean));
      const t = Tools.T(); for (const k of Object.keys(t.charsByName || {})) if (!live.has(k)) delete t.charsByName[k];
      return true;
    }
    if (act === 'goAcc') { activate(el.dataset.id); return false; }
    if (act === 'monItem') {
      const a = Tools.T().auction;
      const name = el.dataset.name;
      if (a.items.some((x) => x.name.toLowerCase() === name.toLowerCase())) { modal({ title: 'Leilão', body: `<p>${esc2(name)} já está no monitor.</p>` }); return false; }
      if (a.items.length >= 10) { modal({ title: 'Leilão', body: '<p>O monitor já tem 10 itens. Remova um para adicionar outro.</p>' }); return false; }
      a.items.push({ name });
      modal({ title: 'Leilão', body: `<p>${esc2(name)} foi adicionado ao monitor do leilão.</p>` });
      return true;
    }
    if (typeof Extras !== 'undefined' && Extras.onClick(act, el)) return true;
    return typeof Telegram !== 'undefined' ? Telegram.onClick(act, el) : false;
  }
  function onChange(act, el) {
    if (typeof Extras !== 'undefined' && Extras.onChange(act, el)) return true;
    return typeof Telegram !== 'undefined' ? Telegram.onChange(act, el) : false;
  }

  function saveDiag(accId) {
    const c = C()[accId] || {};
    const data = { app: 'MultiHunt', quando: new Date().toISOString(), resumo: c, equipamentoBruto: lastEquipRaw[accId] || null, textoDaTela: (lastText[accId] || '').slice(0, 60000).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail removido]') };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'diagnostico-' + (c.name || 'conta').replace(/\W+/g, '_') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return { staminaRows, wantIcons, renderSide, bindSide, scan, applySnapshot, record, portrait, vocCode, pushAlert, alertsHtml, updateBell, unread, markRead, html, onClick, onChange, headLabel, parseChar, parseBoss, classifyEquip, weaponElement, bossStatus, _C: C };
})();
