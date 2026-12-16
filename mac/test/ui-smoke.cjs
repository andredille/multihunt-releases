'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
process.env.MULTIHUNT_TEST_PUBKEY = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-mac-ui-'));
app.setPath('userData', userData);
const license = did => {
  const body = Buffer.from(JSON.stringify({ v:1, sub:'u1', email:'test@example.test', plan:'gold',
    planName:'Gold', maxAccounts:4, features:['tabs','grid','pip','hunt','autohunt'],
    until:'2027-11-24T00:00:00Z', trial:false, sid:'s', did, iat:Date.now(), exp:Date.now()+7200000 })).toString('base64url');
  return body+'.'+crypto.sign(null,Buffer.from(body),privateKey).toString('base64url');
};
let badPageRequests = 0;
const server=http.createServer((req,res)=>{
  let raw=''; req.on('data',x=>raw+=x); req.on('end',()=>{
    const b=raw?JSON.parse(raw):{};
    const send=(code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
    if(req.url.startsWith('/api/app/version')) return send(200,{version:'1.2.34'});
    if(req.url.startsWith('/game/')) {
      if(process.env.MULTIHUNT_SMOKE_BAD_PAGE === '1' && req.url === '/game/a1' && badPageRequests++ === 0) {
        res.writeHead(200,{'content-type':'text/plain'});
        return res.end(':host { display: flex; }\nconst app = document.createElement("div");\nfunction renderGame() { return app; }');
      }
      res.writeHead(200,{'content-type':'text/html'});
      return res.end('<!doctype html><html><body><main id="app">Huntera teste carregado</main></body></html>');
    }
    if(req.url==='/api/app/login'||req.url==='/api/app/refresh') return send(200,{refreshToken:'r',sessionId:'s',license:license(b.device?.id),user:{email:'test@example.test'}});
    if(req.url==='/api/app/premium') return send(200,{version:'1',code:'window.__huntera = null;'});
    return send(200,{ok:true,saved:0,next:60});
  });
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
server.listen(0,'127.0.0.1',()=>{
  process.env.MULTIHUNT_API=`http://127.0.0.1:${server.address().port}`;
  if (process.env.MULTIHUNT_SMOKE_SAVED === '1') {
    const ids = ['a1','a2','a3','a4'];
    const characters = Object.fromEntries(ids.map((id, i) => [id, { primary: `Hero ${i + 1}` }]));
    fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
      version: 1,
      groups: [{ id: 'g1', name: 'Geral', color: '#f0a63a', collapsed: false }],
      accounts: ids.map((id, i) => ({ id, name: `Conta ${i + 1}`,
        url: `${process.env.MULTIHUNT_API}/game/${id}`, groupId: 'g1' })),
      // Simula a configuração antiga, que ainda não possuía tourDone.
      ui: { activeId: 'a1', mode: 'grid', gridScope: 'all',
        ...(process.env.MULTIHUNT_SMOKE_TOUR === '1' ? { tourDone: false } : {}) },
      autoHuntEnabledProfiles: ['p1'],
      ...(process.env.MULTIHUNT_SMOKE_STALE_TOOLS === '1'
        ? { tools: { auction: { intervalMin: 5 } } } : {}),
      autoHuntProfiles: [{ id: 'p1', name: 'Party teste', mode: 'party',
        leaderId: 'a1', followers: ids.slice(1), selectedAccounts: ids,
        characters, huntId: 'test-hunt', tier: 0, goal: 'normal',
        afterStamina: 'pause', autoDispatch: true }]
    }));
  }
  if (process.env.MULTIHUNT_SMOKE_BUNDLE) {
    const bundle = JSON.parse(fs.readFileSync(process.env.MULTIHUNT_SMOKE_BUNDLE, 'utf8'));
    const dir = path.join(userData, 'bundles', bundle.version);
    for (const [name, content] of Object.entries(bundle.files)) {
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(content, 'base64'));
    }
    global.MULTIHUNT = { api: process.env.MULTIHUNT_API, version: bundle.version,
      shellVersion: '1.2.2', updatedFrom: 'bundle', channel: 'production' };
    require(path.join(dir, 'main.js'));
  } else require(path.resolve(__dirname,'../src/boot.js'));
  run().catch(e=>{console.error('FAIL',e);app.exit(1);});
});
async function run(){
  let win;
  for(let i=0;i<100;i++){win=BrowserWindow.getAllWindows().find(w=>w.getTitle().startsWith('MultiHunt'));if(win)break;await sleep(100);}
  if(!win)throw new Error('window missing');
  win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)console.log('renderer:',msg.slice(0,300));});
  const js=code=>win.webContents.executeJavaScript(code);
  await sleep(700);
  if (process.env.MULTIHUNT_SMOKE_SIDEBAR_FAIL === '1')
    await js(`Chars.renderSide = () => { throw new Error('sidebar test failure'); }; true`);
  await js(`(()=>{const f=document.getElementById('gateLogin');f.email.value='test@example.test';f.password.value='test';f.requestSubmit();})()`);
  for(let i=0;i<100;i++){if(await js(`window.appReady===true`))break;await sleep(100);}
  if (process.env.MULTIHUNT_SMOKE_SAVED === '1') await sleep(6500);
  const ready=await js(`window.appReady===true`);
  const before=await js(`({diag:document.getElementById('huntDiagToggle').textContent,diagHandler:typeof document.getElementById('huntDiagToggle').onclick,autoHandler:typeof document.getElementById('autoHuntToggle').onclick,exportDisabled:document.getElementById('huntDiagExport').disabled})`);
  const startupWarning=await js(`window.__mhStartupWarning || null`);
  const hit=await js(`['huntDiagToggle','huntDiagExport','autoHuntToggle'].map(id=>{const b=document.getElementById(id),r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {id,x,y,hit:document.elementFromPoint(x,y)?.id}})`);
  const tourBefore=await js(`!document.getElementById('tour').hidden`);
  win.webContents.sendInputEvent({type:'mouseDown',x:hit[0].x,y:hit[0].y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:hit[0].x,y:hit[0].y,button:'left',clickCount:1});
  await sleep(150);
  const diag=await js(`({label:document.getElementById('huntDiagToggle').textContent,exportDisabled:document.getElementById('huntDiagExport').disabled})`);
  win.webContents.sendInputEvent({type:'mouseDown',x:hit[2].x,y:hit[2].y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:hit[2].x,y:hit[2].y,button:'left',clickCount:1});
  await sleep(150);
  const auto=await js(`({open:!document.getElementById('autoHuntPanel').hidden,gate:!document.getElementById('gate').hidden})`);
  const tourAfter=await js(`!document.getElementById('tour').hidden`);
  const bridge=await js(`(async()=>{const ensured=await Tools.ensureBridge();if(typeof Tools.bridgeTick==='function'&&Tools._db()?.bridge) await Tools.bridgeTick();return {toolsReady:!!window.__mhToolsReady,bridgeReady:!!Tools._db()?.bridge,bridgeTick:typeof Tools.bridgeTick,ensured,licensePaid:Lic.pro,premiumType:typeof (await window.api.lic.premium())}})()`);
  const pageRecovery = await js(`({visible:!document.querySelector('.pane[data-id="a1"] .page-recovery')?.hidden,ready:!!panes.get('a1')?.domReady})`);
  console.log(JSON.stringify({ready,before,startupWarning,hit,tourBefore,tourAfter,diag,auto,bridge,pageRecovery,badPageRequests}));
  const blockedByTour = hit.every(x => x.hit === 'tour') &&
    diag.label === 'Iniciar diagnóstico' && !auto.open;
  const ok = process.env.MULTIHUNT_EXPECT_TOUR_BLOCK === '1'
    ? ready && blockedByTour
    : ready && before.diagHandler === 'function' && before.autoHandler === 'function' &&
      hit.every(x => x.hit === x.id) && diag.label === 'Parar diagnóstico' &&
      !diag.exportDisabled && auto.open &&
      (process.env.MULTIHUNT_SMOKE_SIDEBAR_FAIL !== '1' || startupWarning === 'sideInfo') &&
      (process.env.MULTIHUNT_SMOKE_TOUR !== '1' || (tourBefore && !tourAfter)) &&
      (process.env.MULTIHUNT_SMOKE_STALE_TOOLS !== '1' ||
        (bridge.toolsReady && bridge.bridgeReady && bridge.bridgeTick === 'function')) &&
      (process.env.MULTIHUNT_SMOKE_BAD_PAGE !== '1' ||
        (badPageRequests >= 2 && !pageRecovery.visible && pageRecovery.ready));
  server.close(); app.exit(ok?0:1);
}

