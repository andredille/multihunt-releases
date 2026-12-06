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
const server=http.createServer((req,res)=>{
  let raw=''; req.on('data',x=>raw+=x); req.on('end',()=>{
    const b=raw?JSON.parse(raw):{};
    const send=(code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
    if(req.url.startsWith('/api/app/version')) return send(200,{version:'1.2.34'});
    if(req.url==='/api/app/login'||req.url==='/api/app/refresh') return send(200,{refreshToken:'r',sessionId:'s',license:license(b.device?.id),user:{email:'test@example.test'}});
    if(req.url==='/api/app/premium') return send(200,{version:'1',code:'window.__huntera = null;'});
    return send(200,{ok:true,saved:0,next:60});
  });
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
server.listen(0,'127.0.0.1',()=>{
  process.env.MULTIHUNT_API=`http://127.0.0.1:${server.address().port}`;
  require(path.resolve(__dirname,'../src/boot.js'));
  run().catch(e=>{console.error('FAIL',e);app.exit(1);});
});
async function run(){
  let win;
  for(let i=0;i<100;i++){win=BrowserWindow.getAllWindows().find(w=>w.getTitle().startsWith('MultiHunt'));if(win)break;await sleep(100);}
  if(!win)throw new Error('window missing');
  win.webContents.on('console-message',(_,level,msg)=>{if(level>=2)console.log('renderer:',msg.slice(0,300));});
  const js=code=>win.webContents.executeJavaScript(code);
  await sleep(700);
  await js(`(()=>{const f=document.getElementById('gateLogin');f.email.value='test@example.test';f.password.value='test';f.requestSubmit();})()`);
  for(let i=0;i<100;i++){if(await js(`window.appReady===true`))break;await sleep(100);}
  const ready=await js(`window.appReady===true`);
  const before=await js(`({diag:document.getElementById('huntDiagToggle').textContent,diagHandler:typeof document.getElementById('huntDiagToggle').onclick,autoHandler:typeof document.getElementById('autoHuntToggle').onclick,exportDisabled:document.getElementById('huntDiagExport').disabled})`);
  const hit=await js(`['huntDiagToggle','huntDiagExport','autoHuntToggle'].map(id=>{const b=document.getElementById(id),r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {id,x,y,hit:document.elementFromPoint(x,y)?.id}})`);
  win.webContents.sendInputEvent({type:'mouseDown',x:hit[0].x,y:hit[0].y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:hit[0].x,y:hit[0].y,button:'left',clickCount:1});
  await sleep(150);
  const diag=await js(`({label:document.getElementById('huntDiagToggle').textContent,exportDisabled:document.getElementById('huntDiagExport').disabled})`);
  win.webContents.sendInputEvent({type:'mouseDown',x:hit[2].x,y:hit[2].y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:hit[2].x,y:hit[2].y,button:'left',clickCount:1});
  await sleep(150);
  const auto=await js(`({open:!document.getElementById('autoHuntPanel').hidden,gate:!document.getElementById('gate').hidden})`);
  console.log(JSON.stringify({ready,before,hit,diag,auto}));
  const ok=ready&&before.diagHandler==='function'&&before.autoHandler==='function'&&diag.label==='Parar diagnóstico'&&!diag.exportDisabled&&auto.open;
  server.close(); app.exit(ok?0:1);
}

