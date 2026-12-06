// Teste de fumaça: servidor falso + Electron real (xvfb). Não faz parte do app.
'use strict';
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, session, webContents } = require('electron');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
process.env.MULTIHUNT_TEST_PUBKEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-'));
app.setPath('userData', userData);

let PLAN = 'free';
let refreshStatus = 200;
const log = [];
function lic(did, sid) {
  const pro = PLAN !== 'free', gold = PLAN === 'gold';
  const p = { v: 1, sub: 'u1', email: 'a@b.c', plan: PLAN, planName: gold ? 'Gold' : pro ? 'Prata' : 'Gratuito', maxAccounts: pro ? 4 : 2,
    features: pro ? ['tabs', 'grid', 'pip', 'hunt', ...(gold ? ['autohunt'] : [])] : ['tabs'], until: pro ? '2027-11-24T00:00:00Z' : null, trial: false, sid, did, iat: Date.now(), exp: Date.now() + 7200e3 };
  const body = Buffer.from(JSON.stringify(p)).toString('base64url');
  return body + '.' + crypto.sign(null, Buffer.from(body), privateKey).toString('base64url');
}
const srv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const j = b ? JSON.parse(b) : {};
    log.push(req.url);
    const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/api/app/version')) return send(200, { version: '1.1.0' });
    if (req.url === '/api/app/login') {
      if (j.password !== 'certa') return send(401, { message: 'E-mail ou senha incorretos.' });
      if (!j.takeover && j.email === 'outro@x.com') return send(409, { other: { deviceName: 'PC-SALA' } });
      return send(200, { refreshToken: 'r', sessionId: 's', license: lic(j.device.id, 's'), user: { email: j.email } });
    }
    if (req.url === '/api/app/refresh') {
      if (refreshStatus === 409) return send(409, { other: { deviceName: 'NOTEBOOK' } });
      return send(200, { refreshToken: 'r2', sessionId: 's', license: lic(j.device.id, 's'), user: { email: 'a@b.c' } });
    }
    if (req.url === '/api/app/premium') return send(200, { version: '1', code: 'window.__huntera = null;' });
    if (req.url === '/api/app/status') { global.MH_STATUS_BODY=j; return send(200,{ok:true,saved:(j.chars||[]).length,next:60}); }
    if (req.url === '/api/app/catalog') { global.MH_CATALOG_BODY=j; return send(200,{need:false}); }
    if (req.url === '/game') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>jogo</h1>'); }
    send(200, { ok: true });
  });
});

srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port;
  process.env.MULTIHUNT_API = `http://127.0.0.1:${port}`;
  const game = `http://127.0.0.1:${port}/game`;
  const g = 'g1';
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
    version: 1, groups: [{ id: g, name: 'Geral', color: '#f0a63a' }],
    accounts: [1, 2, 3].map((i) => ({ id: 'a' + i, name: 'Conta ' + i, url: game, groupId: g, zoom: 1 })),
    ui: { activeId: 'a1', mode: 'grid', gridScope: 'group' }
  }));
  require('../src/boot.js');
  run(port).catch((e) => { console.error('FALHOU', e); app.exit(1); });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function win() {
  const { BrowserWindow } = require('electron');
  for (let i = 0; i < 100; i++) { const w = BrowserWindow.getAllWindows().find((x) => x.getTitle().startsWith('MultiHunt')); if (w) return w; await sleep(100); }
  throw new Error('sem janela');
}
const ok = (c, m) => { console.log((c ? 'OK   ' : 'ERRO ') + m); if (!c) process.exitCode = 1; };

async function run() {
  const w = await win();
  await sleep(1500);
  const js = (code) => w.webContents.executeJavaScript(code);
  ok(await js(`!document.getElementById('gate').hidden`), 'sem login: tela de acesso aparece');
  ok(await js(`document.querySelectorAll('webview').length === 0`), 'sem login: nenhuma conta do jogo aberta');

  await js(`(() => { const f = document.getElementById('gateLogin'); f.email.value='a@b.c'; f.password.value='errada'; f.requestSubmit(); })()`);
  await sleep(800);
  ok((await js(`document.getElementById('gateMsg').textContent`)).includes('incorretos'), 'senha errada mostra erro');

  await js(`(() => { const f = document.getElementById('gateLogin'); f.email.value='outro@x.com'; f.password.value='certa'; f.requestSubmit(); })()`);
  await sleep(800);
  ok((await js(`document.getElementById('gateMsg').textContent`)).includes('PC-SALA'), 'conta aberta em outro aparelho: avisa');
  await js(`document.getElementById('gateTakeover').click()`);
  await sleep(2500);
  ok(await js(`document.getElementById('gate').hidden`), 'entrar mesmo assim: libera o app');
  ok(await js(`window.appReady && window.__mhToolsReady && window.__mhAutoHuntBound`),
    'login conclui a inicialização das ferramentas e dos ciclos do Auto Hunt');
  ok(await js(`document.body.classList.contains('free') && !document.body.classList.contains('grid')`), 'gratuito: modo grade salvo volta para abas');
  ok((await js(`[...document.querySelectorAll('webview')].length`)) === 2, 'gratuito: só 2 contas abertas (3ª pausada)');
  ok((await js(`document.getElementById('planBox').textContent`)).includes('Gratuito'), 'barra lateral mostra plano Gratuito');
  await js(`document.getElementById('modalCancel').click()`);
  await sleep(300);
  await js(`document.querySelector('#viewMode [data-mode=pip]').click()`);
  await sleep(300);
  ok((await js(`!document.getElementById('modal').hidden && document.getElementById('modalTitle').textContent`)).includes('Prata'), 'gratuito: miniaturas pedem o plano Prata');
  await js(`document.getElementById('modalCancel').click()`);
  await js(`document.getElementById('btnToolHunt').click()`);
  await sleep(300);
  ok(await js(`!document.getElementById('modal').hidden && document.getElementById('tools').hidden`), 'gratuito: painel de caçada bloqueado');
  await js(`document.getElementById('modalCancel').click()`);

  // vira pago: o app recarrega com os novos limites
  PLAN = 'pro';
  const License = require('../src/license.js');
  await License.refresh();
  await sleep(3000);
  ok((await js(`document.getElementById('planBox').textContent`)).includes('Prata'), 'pago: plano Prata após renovar');
  await js(`(() => { document.querySelector('.tab:nth-child(3)') })()`);
  // retoma a conta 3 e liga miniaturas
  await js(`toggleSuspend('a3')`);
  await sleep(500);
  ok((await js(`document.querySelectorAll('webview').length`)) === 3, 'pago: 3ª conta pode ser retomada');
  const background = await js(`(async () => {
    setMode('tabs'); activate('a1');
    const pane = panes.get('a2');
    const style = getComputedStyle(pane.el);
    return { display: style.display, visibility: style.visibility,
      page: await pane.wv.executeJavaScript('document.visibilityState') };
  })()`);
  ok(background.display !== 'none' && background.visibility === 'visible' && background.page === 'visible',
    'conta fora de foco permanece visível para o Chromium');
  await js(`activate('a2')`);
  const mediaInit = `(() => {
    const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16;
    const ctx = canvas.getContext('2d'); let frame = 0;
    window.__mhMediaTimer = setInterval(() => { ctx.fillStyle = frame++ % 2 ? '#fff' : '#000'; ctx.fillRect(0, 0, 16, 16); }, 100);
    const video = document.createElement('video'); video.muted = true; video.srcObject = canvas.captureStream(10);
    document.body.appendChild(video); window.__mhMediaVideo = video;
    return video.play().then(() => true);
  })()`;
  const mediaStarted = await js(`panes.get('a2').wv.executeJavaScript(${JSON.stringify(mediaInit)})`);
  await sleep(1000);
  const mediaRead = `(() => ({ time: window.__mhMediaVideo.currentTime,
    frames: window.__mhMediaVideo.getVideoPlaybackQuality().totalVideoFrames,
    paused: window.__mhMediaVideo.paused }))()`;
  const mediaBefore = await js(`panes.get('a2').wv.executeJavaScript(${JSON.stringify(mediaRead)})`);
  await js(`activate('a1')`);
  await sleep(2500);
  const mediaAfter = await js(`panes.get('a2').wv.executeJavaScript(${JSON.stringify(mediaRead)})`);
  ok(mediaStarted && !mediaAfter.paused && mediaAfter.time > mediaBefore.time + 1 &&
    mediaAfter.frames > mediaBefore.frames, 'vídeo da conta fora de foco continua reproduzindo');
  await js(`document.querySelector('#viewMode [data-mode=pip]').click()`);
  await sleep(500);
  ok(await js(`document.body.classList.contains('pip') && document.querySelectorAll('.pane.thumb').length === 2`), 'pago: miniaturas com as 2 outras contas');
  await js(`document.querySelector('.pane.thumb .pip-cover').click()`);
  await sleep(300);
  ok(await js(`cfg.ui.activeId !== 'a1' && !document.querySelector('.pane[data-id=a1]').classList.contains('shown') && document.querySelector('.pane[data-id=a1]').classList.contains('thumb')`), 'clique na miniatura troca o foco');
  await js(`document.querySelector('#viewMode [data-mode=grid]').click()`);
  await sleep(300);
  ok(await js(`document.body.classList.contains('grid')`), 'pago: grade liberada');
  await js(`cfg.ui.gridScope='pick'; cfg.ui.gridPick=['a1']; activate('a1'); applyLayout()`);
  const gridBackground = await js(`(async () => {
    const pane = panes.get('a2'), style = getComputedStyle(pane.el);
    return { display: style.display, visibility: style.visibility,
      page: await pane.wv.executeJavaScript('document.visibilityState') };
  })()`);
  const gridMediaBefore = await js(`panes.get('a2').wv.executeJavaScript(${JSON.stringify(mediaRead)})`);
  ok(webContents.getAllWebContents().some(wc => wc.getType()==='webview' &&
    wc.session===session.fromPartition('persist:acc-a2')), 'cache identifica a sessão da conta aberta');
  await session.fromPartition('persist:acc-a2').clearCache();
  await sleep(2500);
  const gridMediaAfter = await js(`panes.get('a2').wv.executeJavaScript(${JSON.stringify(mediaRead)})`);
  ok(gridBackground.display !== 'none' && gridBackground.visibility === 'visible' &&
    gridBackground.page === 'visible' && !gridMediaAfter.paused &&
    gridMediaAfter.frames > gridMediaBefore.frames, 'limpeza do cache mantém vídeo da conta em segundo plano ativo');
  const memory=await js(`window.api.memoryStats()`);
  ok(memory.openAccounts>=2 && memory.processes>0 && memory.ramMb>0,
    'diagnóstico mede RAM e cache das contas abertas');
  await js(`void showHelp(); true`);
  await sleep(250);
  ok(await js(`document.getElementById('memoryStats')?.textContent.includes('cache HTTP')`),
    'opções mostram o uso de memória e cache');
  await js(`document.getElementById('modalCancel').click()`);
  await js(`cfg.ui.gridScope='group'; applyLayout()`);
  ok(log.includes('/api/app/premium'), 'pago: módulo premium baixado do servidor');
  const statusSync=await js(`window.api.lic.syncStatus([{key:'acc-a1',name:'Hero',state:'hunting'}])`);
  const expectedPlatform=process.platform==='win32'?'windows':process.platform==='darwin'?'mac':'linux';
  ok(statusSync.status===200 && global.MH_STATUS_BODY?.license && global.MH_STATUS_BODY.full===true &&
    global.MH_STATUS_BODY.device?.platform===expectedPlatform && global.MH_STATUS_BODY.chars?.length===1 &&
    !('password' in global.MH_STATUS_BODY), 'painel: status usa licença, dispositivo e lista completa');
  const catalogSync=await js(`window.api.lic.syncCatalog('need',{version:'fixture-v1'})`);
  ok(catalogSync.status===200 && global.MH_CATALOG_BODY?.license &&
    global.MH_CATALOG_BODY.action==='need' && global.MH_CATALOG_BODY.version==='fixture-v1',
    'biblioteca: consulta need usa a mesma API e licença');
  await js(`document.getElementById('autoHuntToggle').click()`);
  await sleep(300);
  ok(await js(`document.getElementById('autoHuntPanel').hidden &&
    !document.getElementById('modal').hidden &&
    document.getElementById('modalTitle').textContent.includes('Gold')`),
    'Prata: Auto Hunt não abre e oferece upgrade para Gold');
  await js(`document.getElementById('modalCancel').click()`);
  PLAN = 'gold';
  await License.refresh();
  await sleep(400);
  ok(await js(`Lic.can('autohunt') && document.getElementById('planBox').textContent.includes('Gold')`),
    'Gold: licença libera Auto Hunt');
  await js(`(() => { window.__ahMockId=cfg.autoHuntProfiles[0].leaderId; const pane=panes.get(window.__ahMockId), actual=pane.wv;
    pane.__actualWv=actual;
    pane.wv=new Proxy(actual,{get(target,key){
      if(key==='getURL')return ()=> 'https://huntera.com.br/game';
      if(key==='executeJavaScript')return code => code.includes('function autoHuntPage') && code.includes('"type":"catalog"')
        ? Promise.resolve({ok:true,hunts:[{id:'rat-hunt',name:'Rat Cellars',tiers:[{index:0,name:'Cautious',monsterCount:2},{index:1,name:'Bold',monsterCount:5}]},{id:'spider-hunt',name:'Spider Nest',tiers:[{index:0,name:'Cautious',monsterCount:2}]}]})
        : target.executeJavaScript(code);
      const value=target[key];return typeof value==='function'?value.bind(target):value;
    }});
  })()`);
  await js(`document.getElementById('autoHuntToggle').click()`);
  await sleep(500);
  ok(await js(`!document.getElementById('autoHuntPanel').hidden &&
    document.querySelectorAll('#ahLeader option').length === 3 &&
    document.querySelectorAll('#ahFollowers input').length === 2`),
    'Auto Hunt: painel permite escolher líder e seguidores');
  await js(`(() => { const el=document.querySelector('#ahCharacters select[data-slot="huntId"]');
    el.value='rat-hunt'; el.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  ok(await js(`document.querySelectorAll('#ahCharacters select[data-slot="huntId"] option').length === 3 &&
    document.querySelectorAll('#ahCharacters select[data-slot="tier"] option').length === 2 &&
    document.getElementById('ahCatalogCount').textContent.includes('2 caçadas')`),
    'Auto Hunt: catálogo e intensidades aparecem no painel');
  await js(`document.getElementById('ahAddProfile').click()`);
  ok(await js(`cfg.autoHuntProfiles.length === 2 && document.querySelectorAll('#ahProfile option').length === 2 &&
    document.getElementById('ahMode').value === 'solo'`), 'Auto Hunt: perfis independentes podem ser criados');
  await js(`document.getElementById('ahProfile').value='principal'; document.getElementById('ahProfile').dispatchEvent(new Event('change'))`);
  ok(await js(`document.querySelectorAll('#ahAfterStamina option').length === 4 &&
    document.getElementById('ahTimers') && document.getElementById('ahPeople') &&
    document.getElementById('ahTimeline') && document.getElementById('ahExport')`),
    'Auto Hunt: opções de stamina e resumo aparecem no painel');
  await w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(userData, 'mh-autohunt.png'), img.toPNG()));
  await js(`cfg.autoHuntLastReports={principal:{startedAt:Date.now()-3600000,elapsedMs:3600000,
    people:[{id:'a2',name:'Herói',level:101,activeMs:3300000,sessionElapsedMs:3000000,hunting:true,
      staminaMs:11*3600000,xpGained:95000,xpLost:0,levelsGained:1,levelsLost:0,
      skills:{axe:1,magic:1},loot:[{name:'Espada',count:2}],lootValue:12000,waste:2000,deaths:0}],
    events:[{at:Date.now(),text:'Herói: nível 100 → 101'},{at:Date.now()-300000,text:'Herói: entrou em Rat Cellars'}]}};`);
  await sleep(1200);
  await w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(userData, 'mh-autohunt-report.png'), img.toPNG()));
  await js(`(() => { const pane=panes.get(window.__ahMockId); pane.wv=pane.__actualWv; delete pane.__actualWv; delete window.__ahMockId; })()`);
  await js(`(() => {
    window.__ahOriginals={};
    for (const id of ['a1','a2','a3']) {
      const pane=panes.get(id), actual=pane.wv; window.__ahOriginals[id]=actual;
      pane.domReady=true;
      pane.wv=new Proxy(actual,{get(target,key){
        if(key==='getURL')return ()=> 'https://huntera.com.br/game';
        if(key==='executeJavaScript')return code => {
          if(code.includes('bridge?.snapshot')) return Promise.resolve({ready:true,logged:true,name:id,vocation:'druid',
            level:80,health:100,maxHealth:100,mana:100,maxMana:100,staminaMs:43200000,staminaDraining:!!(window.__ahPhaseMode&&window.__ahBestActive),
            skills:{},actionBar:[],knownSpells:[],equipment:{},hunt:window.__ahPhaseMode&&window.__ahBestActive?{id:'rat-hunt'}:null});
          if(code.includes('"type":"catalog"')) return Promise.resolve({ok:true,hunts:window.__ahBestMode ? [
            {id:'rat-hunt',name:'Rat Cellars',tiers:[{index:0,name:'Cautious',monsterCount:2}],monsters:[{id:'rat',name:'Rat',req:2500,elements:{fire:40,ice:-30}}]},
            {id:'spider-hunt',name:'Spider Nest',tiers:[{index:0,name:'Cautious',monsterCount:2}],monsters:[{id:'spider',name:'Spider',req:2500,elements:{}}]}
          ] : [{id:'rat-hunt',name:'Rat Cellars',tiers:[{index:0,name:'Cautious',monsterCount:2}]}]});
          if(code.includes('"type":"roster"')) return Promise.resolve({ok:true,characters:[{id,name:id,level:100}]});
          if(code.includes('"type":"status"')) return Promise.resolve({ok:true,character:id,playerId:id,inHunt:!!(window.__ahPhaseMode&&window.__ahBestActive),
            party:window.__ahPartyMode && id!=='a3' ? {leaderId:'a1',members:[{id:'a1',name:'a1'},{id:'a2',name:'a2'}]} : null,dispatch:[]});
          if(code.includes('"type":"bestiary"')) return Promise.resolve({ok:true,character:id,kills:{rat:window.__ahPhaseMode?window.__ahPhaseKills:2500,spider:0},stages:{rat:0}});
          if(code.includes('"type":"bestiary-leave"')) {
            window.__ahBestLeft=true; window.__ahBestActive=false;
            AutoHuntAlpha.record(id,{logged:true,name:id,staminaMs:43200000,health:100,level:100,hunt:null,staminaDraining:false});
            return Promise.resolve({ok:true,sent:true});
          }
          if(code.includes('"type":"attack-snapshot"')) return Promise.resolve({ok:true,character:id,slots:window.__ahAttackSlots,
            level:80,vocation:'druid',magicLevel:20,knownSpells:['flame-strike','ice-strike'],availableRunes:[]});
          if(code.includes('"type":"attack-tune"')) { window.__ahAttackSlots[6].spellId='ice-strike'; (window.__ahAttackChanges ||= []).push(6); return Promise.resolve({ok:true,sent:1}); }
          if(code.includes('"type":"start-hunt"')) {
            const hunt=code.includes('"huntId":"spider-hunt"')?'spider-hunt':'rat-hunt';
            (window.__ahStarts ||= []).push(hunt);
            if(window.__ahPhaseMode&&hunt==='rat-hunt') {
              window.__ahBestActive=true;
              AutoHuntAlpha.record(id,{logged:true,name:id,staminaMs:43200000,health:100,level:100,hunt:{id:'rat-hunt'},staminaDraining:true});
            }
            return Promise.resolve({ok:true,sent:true});
          }
          if(code.includes('"type":"party-follow-leader"')) return Promise.resolve({ok:true,sent:true});
          return Promise.resolve({ok:false,reason:'mock sem comando'});
        };
        const value=target[key];return typeof value==='function'?value.bind(target):value;
      }});
      AutoHuntAlpha.record(id,{logged:true,name:id,staminaMs:43200000,health:100,level:100,hunt:null,staminaDraining:false});
    }
    cfg.autoHuntProfiles=[
      {id:'solo1',name:'Solo 1',mode:'solo',leaderId:'a1',followers:[],huntId:'rat-hunt',tier:0,characters:{a1:{primary:'a1',alternate:''}},afterStamina:'pause',trainingSkill:'auto'},
      {id:'solo2',name:'Solo 2',mode:'solo',leaderId:'a2',followers:[],huntId:'rat-hunt',tier:0,characters:{a2:{primary:'a2',alternate:''}},afterStamina:'pause',trainingSkill:'auto'}
    ];
    document.getElementById('autoHuntToggle').click();
  })()`);
  await sleep(300);
  await js(`document.getElementById('ahRefreshCharacters').click()`);
  await sleep(300);
  await js(`document.getElementById('ahStart').click()`);
  await js(`document.getElementById('ahProfile').value='solo2'; document.getElementById('ahProfile').dispatchEvent(new Event('change'))`);
  await sleep(300);
  await js(`document.getElementById('ahRefreshCharacters').click()`);
  await sleep(300);
  await js(`document.getElementById('ahStart').click()`);
  ok(await js(`AutoHuntAlpha.activeProfiles.length === 2`), 'Auto Hunt: duas contas solo executam em paralelo');
  await js(`document.getElementById('ahAddProfile').click(); document.getElementById('ahLeader').value='a1'; document.getElementById('ahLeader').dispatchEvent(new Event('change'))`);
  await sleep(200);
  await js(`document.getElementById('ahStart').click()`);
  ok(await js(`AutoHuntAlpha.activeProfiles.length === 2 && document.getElementById('ahMessage').textContent.includes('já está em outro Auto Hunt')`),
    'Auto Hunt: conta em execução não pode ser usada em outro perfil');
  await js(`(() => { AutoHuntAlpha.stop(); cfg.autoHuntProfiles=[{id:'multi',name:'Duas contas solo',mode:'solo',
    selectedAccounts:['a1','a2'],accountPlans:{
      a1:{primary:'a1',huntId:'rat-hunt',tier:0,afterStamina:'pause'},
      a2:{primary:'a2',huntId:'rat-hunt',tier:0,afterStamina:'train',trainingSkill:'sword'}
    }}]; document.getElementById('autoHuntToggle').click(); })()`);
  await sleep(200);
  await js(`document.getElementById('ahStart').click()`);
  ok(await js(`AutoHuntAlpha.activeProfiles.includes('multi@a1') && AutoHuntAlpha.activeProfiles.includes('multi@a2') &&
    document.querySelectorAll('#ahAccounts input:checked').length===2`),
    'Auto Hunt: um perfil inicia duas contas solo com planos independentes');
  await js(`(() => {
    AutoHuntAlpha.stop(); window.__ahPartyMode=true;
    cfg.autoHuntProfiles=[
      {id:'party1',name:'Party',mode:'party',leaderId:'a1',followers:['a2'],huntId:'rat-hunt',tier:0,
        characters:{a1:{primary:'a1',alternate:''},a2:{primary:'a2',alternate:''}},afterStamina:'pause',trainingSkill:'auto'},
      {id:'solo3',name:'Solo 3',mode:'solo',leaderId:'a3',followers:[],huntId:'rat-hunt',tier:0,
        characters:{a3:{primary:'a3',alternate:''}},afterStamina:'pause',trainingSkill:'auto'}
    ]; document.getElementById('autoHuntToggle').click();
  })()`);
  await sleep(200);
  await js(`document.getElementById('ahStart').click()`);
  await js(`document.getElementById('ahProfile').value='solo3'; document.getElementById('ahProfile').dispatchEvent(new Event('change'))`);
  await sleep(200);
  await js(`document.getElementById('ahRefreshCharacters').click()`);
  await sleep(200);
  await js(`document.getElementById('ahStart').click()`);
  ok(await js(`AutoHuntAlpha.activeProfiles.includes('party1') && AutoHuntAlpha.activeProfiles.includes('solo3@a3')`),
    'Auto Hunt: party e caçada solo executam em paralelo');
  await js(`(() => { AutoHuntAlpha.stop(); window.__ahBestMode=true; window.__ahPartyMode=false; window.__ahStarts=[];
    cfg.autoHuntProfiles=[{id:'best1',name:'Bestiário',mode:'solo',leaderId:'a1',followers:[],huntId:'rat-hunt',tier:0,
      goal:'bestiary',bestiaryConfigured:true,bestiaryHunts:['rat-hunt','spider-hunt'],tuneAttacks:false,
      characters:{a1:{primary:'a1',alternate:''}},afterStamina:'pause',trainingSkill:'auto'}];
    document.getElementById('autoHuntToggle').click(); document.getElementById('ahRefresh').click();
  })()`);
  await sleep(300);
  ok(await js(`document.getElementById('ahGoal').value==='bestiary' &&
    document.querySelectorAll('#ahBestHunts input:checked').length===2 &&
    !!document.getElementById('ahTuneAttacks')`),
    'Auto Hunt: objetivo de bestiário e ajuste de ataques aparecem por perfil');
  await js(`document.getElementById('ahStart').click()`);
  await sleep(500);
  ok(await js(`window.__ahStarts.includes('spider-hunt')`),
    'Auto Hunt: bestiário concluído muda para a próxima caçada antes de iniciar');
  await js(`(() => { AutoHuntAlpha.stop(); window.__ahPhaseMode=true; window.__ahPhaseKills=2499;
    window.__ahBestActive=false; window.__ahBestLeft=false; window.__ahStarts=[];
    cfg.autoHuntProfiles=[{id:'phase1',name:'Fase',mode:'solo',leaderId:'a1',followers:[],huntId:'rat-hunt',tier:0,
      goal:'bestiary',bestiaryConfigured:true,bestiaryHunts:['rat-hunt','spider-hunt'],tuneAttacks:false,
      characters:{a1:{primary:'a1',alternate:''}},afterStamina:'pause',trainingSkill:'auto'}];
    document.getElementById('autoHuntToggle').click(); document.getElementById('ahRefresh').click(); })()`);
  await sleep(350);
  await js(`document.getElementById('ahStart').click()`);
  await sleep(3000);
  ok(await js(`window.__ahStarts.includes('rat-hunt') && !window.__ahBestLeft`),
    'Auto Hunt: fase pendente inicia a caçada e permanece nela');
  await js(`(() => { window.__ahPhaseKills=2501; window.__ahRealNow=Date.now; window.__ahOffset=31000;
    Date.now=()=>window.__ahRealNow()+window.__ahOffset; return true; })()`);
  for (let attempt=0; attempt<4 && !await js(`window.__ahBestLeft`); attempt++) {
    await sleep(2600);
    await js(`window.__ahOffset+=31000`);
  }
  await js(`Date.now=window.__ahRealNow; delete window.__ahRealNow;`);
  ok(await js(`window.__ahBestLeft`), 'Auto Hunt: fase concluída solicita saída da caçada ativa');
  for (let attempt=0; attempt<4 && !await js(`window.__ahStarts.includes('spider-hunt')`); attempt++) await sleep(2600);
  ok(await js(`window.__ahStarts.includes('spider-hunt')`),
    'Auto Hunt: após a saída confirmada inicia a próxima caçada');
  await js(`(() => { AutoHuntAlpha.stop(); window.__ahAttackChanges=[];
    delete window.__ahPhaseMode; delete window.__ahPhaseKills; delete window.__ahBestActive; delete window.__ahBestLeft;
    window.__ahAttackSlots=Array.from({length:8},()=>null);
    window.__ahAttackSlots[0]={spellId:'intense-healing',conditions:[{subject:'player'}]};
    window.__ahAttackSlots[6]={spellId:'flame-strike',conditions:[{subject:'target'}]};
    cfg.autoHuntProfiles=[{id:'attack1',name:'Ataques',mode:'solo',leaderId:'a1',followers:[],huntId:'rat-hunt',tier:0,
      goal:'normal',tuneAttacks:true,characters:{a1:{primary:'a1',alternate:''}},afterStamina:'pause',trainingSkill:'auto'}];
    document.getElementById('autoHuntToggle').click();
  })()`);
  await sleep(200);
  await js(`document.getElementById('ahStart').click()`);
  await sleep(3200);
  ok(await js(`window.__ahAttackChanges.length===1 && window.__ahAttackSlots[0].spellId==='intense-healing' &&
    window.__ahAttackSlots[6].spellId==='ice-strike' && window.__ahStarts.includes('rat-hunt')`),
    'Auto Hunt: ataque é ajustado no slot 7 antes da caçada e defesa permanece');
  await js(`AutoHuntAlpha.stop(); for (const id of ['a1','a2','a3']) panes.get(id).wv=window.__ahOriginals[id]; delete window.__ahOriginals; delete window.__ahPartyMode; delete window.__ahBestMode; delete window.__ahStarts; delete window.__ahAttackSlots; delete window.__ahAttackChanges;`);
  await js(`document.getElementById('ahClose').click()`);
  await w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(userData, 'mh-grid.png'), img.toPNG()));
  await js(`document.querySelector('#viewMode [data-mode=pip]').click()`);
  await sleep(500);
  await w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(userData, 'mh-pip.png'), img.toPNG()));

  // outra máquina assumiu
  refreshStatus = 409;
  await License.refresh();
  await sleep(800);
  ok(await js(`!document.getElementById('gate').hidden && document.getElementById('gateMsg').textContent.includes('NOTEBOOK')`), 'sessão substituída: volta para a tela de acesso');
  ok(await js(`document.querySelectorAll('webview').length === 0`), 'sessão substituída: contas do jogo fechadas');
  await w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(userData, 'mh-gate.png'), img.toPNG()));
  app.exit(process.exitCode || 0);
}
