const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

test('celular prova o código sem transmiti-lo ao computador', async () => {
  const code = 'multihunt-' + 'a'.repeat(32) + ':' + 'b'.repeat(48);
  const nodes = Object.fromEntries(['status', 'connect', 'viewer', 'screen', 'code', 'connectButton',
    'accounts', 'mode', 'scrollUp', 'scrollDown', 'disconnect', 'text', 'sendText', 'screenBox']
    .map(id => [id, { value: '', hidden: false, textContent: '', removeAttribute() {}, getBoundingClientRect: () => ({ width: 100, height: 100, left: 0, top: 0 }) }]));
  nodes.code.value = code;
  const peers = [];
  class Emitter {
    constructor() { this.handlers = new Map(); }
    on(name, handler) { this.handlers.set(name, handler); }
    async emit(name, data) { return this.handlers.get(name)?.(data); }
  }
  class Connection extends Emitter {
    constructor() {
      super(); this.open = true; this.sent = [];
      this.peerConnection = {
        localDescription: { sdp: 'a=fingerprint:sha-256 DD:EE:FF' },
        remoteDescription: { sdp: 'a=fingerprint:sha-256 AA:BB:CC' }
      };
    }
    send(msg) { this.sent.push(msg); }
    close() { this.open = false; }
  }
  class Peer extends Emitter {
    constructor() { super(); peers.push(this); }
    connect() { this.connection = new Connection(); return this.connection; }
    destroy() {}
  }
  const context = {
    document: { getElementById: id => nodes[id] },
    window: { addEventListener() {} }, Peer, crypto: webcrypto, TextEncoder,
    setInterval() {}, Uint8Array, Date
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'remote', 'remote.js'), 'utf8'), context);
  nodes.connectButton.onclick();
  await peers[0].emit('open');
  const conn = peers[0].connection;
  const nonce = 'c'.repeat(48);
  await conn.emit('data', { t: 'challenge', nonce });
  for (let i = 0; i < 50 && !conn.sent.some(x => x.t === 'auth'); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  const auth = conn.sent.find(x => x.t === 'auth');
  assert.ok(auth);
  assert.equal(JSON.stringify(auth).includes('b'.repeat(48)), false);
  const key = await webcrypto.subtle.importKey('raw', Buffer.from('b'.repeat(48), 'hex'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = Buffer.from(await webcrypto.subtle.sign('HMAC', key,
    new TextEncoder().encode(nonce + '|AA:BB:CC|DD:EE:FF'))).toString('hex');
  assert.equal(auth.mac, expected);
});
