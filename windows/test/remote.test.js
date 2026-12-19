const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

test('acesso remoto exige prova do código e controle explícito', async () => {
  const listeners = new Map();
  const nodes = Object.fromEntries(['remoteButton', 'remotePanel', 'remoteClose', 'remoteEnable', 'remoteControl',
    'remoteCopy', 'remoteRotate', 'remoteAlwaysOn', 'remoteDevices', 'remoteCode', 'remoteStatus', 'remoteQr', 'autoHuntToggle'].map(id => [id, { checked: false, disabled: false, textContent: '', hidden: true }]));
  nodes.remoteDevices.replaceChildren = () => {};
  nodes.remoteDevices.append = () => {};
  let savedState = null;
  let activeEmail = 'teste@multihunt.local', licenseChange = null;
  let qrPixels = 0;
  let openedAutoHunt = 0;
  nodes.autoHuntToggle.click = () => { openedAutoHunt++; };
  nodes.remoteQr.getContext = () => ({ set fillStyle(_value) {}, fillRect: () => { qrPixels++; } });
  const calls = { enable: [], frame: 0, frames: [], input: 0 };
  const timers = [];
  const peers = [];
  class Emitter {
    constructor() { this.handlers = new Map(); }
    on(name, handler) { this.handlers.set(name, handler); }
    async emit(name, value) { return this.handlers.get(name)?.(value); }
  }
  class Peer extends Emitter {
    constructor(id) { super(); this.id = id; peers.push(this); }
    destroy() { this.destroyed = true; }
  }
  class Connection extends Emitter {
    constructor() {
      super(); this.open = true; this.sent = []; this.dataChannel = { bufferedAmount: 0 };
      this.peerConnection = {
        localDescription: { sdp: 'a=fingerprint:sha-256 AA:BB:CC' },
        remoteDescription: { sdp: 'a=fingerprint:sha-256 DD:EE:FF' }
      };
    }
    send(value) { this.sent.push(value); }
    close() { this.open = false; this.closed = true; }
  }
  const context = {
    window: {
      appReady: true,
      addEventListener: (name, fn) => listeners.set(name, fn),
      api: {
        lic: { state: async () => ({ status: 'in', user: { email: activeEmail } }), onChange: cb => { licenseChange = cb; } },
        remote: {
          enable: async o => { calls.enable.push(o); return true; },
          stored: async () => savedState,
          save: async value => { savedState = JSON.parse(JSON.stringify(value)); return true; },
          frame: async (id, thumbnail) => { calls.frame++; calls.frames.push({ id, thumbnail }); return { data: 'aaaa', width: 10, height: 10 }; },
          input: async () => { calls.input++; return true; }
        },
        copyText: () => {}
      }
    },
    document: { getElementById: id => nodes[id], createElement: () => ({ append() {}, textContent: '' }) },
    cfg: { accounts: [{ id: 'a', name: 'A', password: 'nao-enviar' }, { id: 'b', name: 'B' }] },
    Chars: { record: () => ({ name: 'Arkanis', voc: 'Knight', level: 312, hp: 500,
      hpMax: 1000, mp: 120, mpMax: 300, xpPct: 45.5, huntName: 'Reaper',
      an: { durationMs: 3600000, experience: 5600000, lootValue: 200000, waste: 52000, at: Date.now() },
      updated: Date.now() }) },
    panes: new Map([['a', { wv: { getWebContentsId: () => 1 } }], ['b', { wv: { getWebContentsId: () => 2 } }]]),
    Peer, crypto: webcrypto, TextEncoder, setInterval: fn => { timers.push(fn); return 1; },
    setTimeout: () => 1, clearTimeout: () => {}, Date, Uint8Array
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'qrcode.js'), 'utf8'), context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'remote-host.js'), 'utf8'), context);
  nodes.remoteEnable.checked = true;
  nodes.remoteEnable.onchange({ target: nodes.remoteEnable });
  await new Promise(setImmediate);
  assert.equal(peers.length, 1);
  assert.match(nodes.remoteCode.textContent, /^multihunt-[0-9a-f]{32}:[0-9a-f]{48}$/);
  assert.equal(nodes.remoteQr.hidden, false);
  assert.ok(qrPixels > 100);
  const first = new Connection();
  await peers[0].emit('connection', first);
  await first.emit('open');
  await timers[0]();
  assert.equal(calls.frame, 0);
  await first.emit('data', { t: 'auth', kind: 'pair', mac: 'bad' });
  assert.equal(first.closed, true);

  const second = new Connection();
  await peers[0].emit('connection', second);
  await second.emit('open');
  const nonce = second.sent.find(v => v.t === 'challenge').nonce;
  const secret = new Uint8Array(nodes.remoteCode.textContent.split(':')[1].match(/../g).map(x => parseInt(x, 16)));
  const key = await webcrypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(nonce + '|AA:BB:CC|DD:EE:FF'));
  await second.emit('data', { t: 'auth', kind: 'pair', remember: true, mac: Buffer.from(signature).toString('hex') });
  assert.equal(savedState.devices.length, 1);
  assert.ok(second.sent.some(v => v.t === 'paired'));
  assert.ok(second.sent.some(v => v.t === 'ready'));
  const ready = second.sent.find(v => v.t === 'ready');
  assert.equal(ready.view, 'screen');
  assert.equal(ready.gallery, true);
  assert.equal(ready.accounts.at(-1).id, '__app__');
  const summary = second.sent.find(v => v.t === 'summary');
  assert.equal(summary.rows[0].name, 'Arkanis');
  assert.equal(summary.rows[0].level, 312);
  assert.equal(summary.rows[0].xpH, 5600000);
  assert.equal(summary.rows[0].profitH, 148000);
  assert.equal(JSON.stringify(summary).includes('nao-enviar'), false);
  await second.emit('data', { t: 'open-autohunt' });
  assert.equal(openedAutoHunt, 0);
  await second.emit('data', { t: 'input', accountId: 'a', input: { kind: 'down', x: .5, y: .5 } });
  assert.equal(calls.input, 0);
  nodes.remoteControl.checked = true;
  await nodes.remoteControl.onchange({ target: nodes.remoteControl });
  await second.emit('data', { t: 'input', accountId: 'a', input: { kind: 'down', x: .5, y: .5 } });
  assert.equal(calls.input, 1);
  await second.emit('data', { t: 'open-autohunt' });
  assert.equal(openedAutoHunt, 1);
  assert.equal(second.sent.at(-1).selected, '__app__');
  await second.emit('data', { t: 'input', accountId: '__app__', input: { kind: 'down', x: .5, y: .5 } });
  assert.equal(calls.input, 2);
  await timers[0]();
  assert.equal(calls.frame, 1);
  assert.ok(second.sent.some(v => v.t === 'chunk'));
  await second.emit('data', { t: 'view', view: 'gallery' });
  await second.emit('data', { t: 'input', accountId: '__app__', input: { kind: 'down', x: .5, y: .5 } });
  assert.equal(calls.input, 2);
  await timers[0]();
  await timers[0]();
  assert.deepEqual(calls.frames.slice(-2).map(x => ({ ...x })), [
    { id: 'a', thumbnail: true }, { id: 'b', thumbnail: true }
  ]);
  assert.equal(second.sent.filter(v => v.t === 'frame').at(-1).accountId, 'b');
  nodes.remoteControl.checked = false;
  await nodes.remoteControl.onchange({ target: nodes.remoteControl });
  await second.emit('close');
  const savedDevice = savedState.devices[0];
  const third = new Connection();
  await peers[0].emit('connection', third);
  await third.emit('open');
  const savedNonce = third.sent.find(v => v.t === 'challenge').nonce;
  const savedKey = await webcrypto.subtle.importKey('raw', Buffer.from(savedDevice.secret, 'hex'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const savedSignature = await webcrypto.subtle.sign('HMAC', savedKey,
    new TextEncoder().encode(savedNonce + '|AA:BB:CC|DD:EE:FF'));
  await third.emit('data', { t: 'auth', kind: 'saved', id: savedDevice.id,
    mac: Buffer.from(savedSignature).toString('hex') });
  assert.equal(third.sent.find(v => v.t === 'ready').control, false);
  await third.emit('data', { t: 'input', accountId: 'a', input: { kind: 'down', x: .5, y: .5 } });
  assert.equal(calls.input, 2);
  activeEmail = 'outra@multihunt.local';
  licenseChange({ status: 'in', user: { email: activeEmail } });
  await new Promise(setImmediate);
  assert.equal(peers[0].destroyed, true);
  nodes.remoteEnable.checked = true;
  nodes.remoteEnable.onchange({ target: nodes.remoteEnable });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(savedState.email, activeEmail);
  assert.equal(savedState.devices.length, 0);
  assert.notEqual(peers[1].id, peers[0].id);
});
