const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

test('celular prova o código sem transmiti-lo ao computador', async () => {
  const code = 'multihunt-' + 'a'.repeat(32) + ':' + 'b'.repeat(48);
  const node = () => ({ value: '', hidden: false, textContent: '', className: '', style: {}, length: 0, children: [], attributes: {},
    appendChild(child) { this.children.push(child); this.length = this.children.length; },
    append(...children) { children.forEach(child => this.appendChild(child)); },
    replaceChildren() { this.children = []; this.length = 0; },
    setAttribute(key, value) { this.attributes[key] = value; },
    removeAttribute() {}, getBoundingClientRect: () => ({ width: 100, height: 100, left: 0, top: 0 }) });
  const nodes = Object.fromEntries(['status', 'connect', 'viewer', 'screen', 'code', 'connectButton',
    'savedComputers', 'rememberComputer',
    'accounts', 'mode', 'scrollUp', 'scrollDown', 'disconnect', 'text', 'sendText', 'screenBox',
    'remoteTabs', 'summaryTab', 'screenTab', 'summary', 'summaryRows', 'summaryTime',
    'openAutoHunt', 'zoomOut', 'zoomIn', 'navigate', 'gallery', 'galleryRows',
    'galleryDisconnect', 'backToGallery'].map(id => [id, node()]));
  nodes.code.value = code;
  nodes.rememberComputer.checked = true;
  const saved = [];
  const store = {
    list: () => JSON.stringify(saved),
    save: json => { saved.push(JSON.parse(json)); return true; },
    remove: id => { const index = saved.findIndex(p => p.id === id); if (index >= 0) saved.splice(index, 1); return true; }
  };
  const peers = [];
  const retries = [];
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
    document: { getElementById: id => nodes[id], createElement: () => node() },
    window: { addEventListener() {}, MultiHuntRemoteStore: store }, Peer, crypto: webcrypto, TextEncoder,
    setInterval() {}, setTimeout: (fn, delay) => { if (delay < 12000) retries.push(fn); return 1; },
    clearTimeout() {}, Uint8Array, Date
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
  assert.equal(auth.kind, 'pair');
  assert.equal(auth.remember, true);
  await conn.emit('data', { t: 'paired', peerId: 'multihunt-' + 'a'.repeat(32),
    id: 'c'.repeat(32), secret: 'd'.repeat(48) });
  assert.equal(saved.length, 1);
  assert.equal(nodes.savedComputers.children.length, 1);
  await conn.emit('data', { t: 'ready', selected: 'a', control: true, view: 'screen', gallery: true,
    accounts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: '__app__', name: 'MultiHunt — Auto Hunt' }] });
  assert.equal(nodes.summary.hidden, false);
  assert.ok(conn.sent.some(x => x.t === 'view' && x.view === 'summary'));
  await conn.emit('data', { t: 'summary', at: Date.now(), rows: [{ accountName: 'A', name: 'Arkanis',
    accountId: 'a', level: 312, vocation: 'Knight', online: true, hunting: true, huntName: 'Reaper',
    health: 500, maxHealth: 1000, mana: 120, maxMana: 300, xpPercent: 45.5, xpH: 5600000, profitH: 148000 }] });
  assert.equal(nodes.summaryRows.children.length, 1);
  const card = nodes.summaryRows.children[0], toggle = card.children[0], stats = card.children[1];
  assert.equal(toggle.children[0].children[0].textContent, 'Arkanis');
  assert.equal(stats.hidden, true);
  toggle.onclick();
  assert.equal(stats.hidden, false);
  assert.equal(toggle.attributes['aria-expanded'], 'true');
  assert.equal(stats.children[0].children[1].children[0].style.width, '50%');
  assert.equal(stats.children[1].children[1].children[0].style.width, '40%');
  assert.equal(stats.children[2].children[1].children[0].style.width, '45.5%');
  assert.equal(stats.children[3].children[0].children[1].textContent, '5,6 KK');
  assert.equal(stats.children[4].children[0].children[1].textContent, '148 K');
  nodes.screenTab.onclick();
  assert.equal(nodes.gallery.hidden, false);
  assert.equal(nodes.galleryRows.children.length, 2);
  assert.ok(conn.sent.some(x => x.t === 'view' && x.view === 'gallery'));
  await conn.emit('data', { t: 'frame', id: 1, count: 1, accountId: 'b' });
  await conn.emit('data', { t: 'chunk', id: 1, i: 0, data: 'abc' });
  assert.equal(nodes.galleryRows.children[1].children[0].src, 'data:image/jpeg;base64,abc');
  nodes.galleryRows.children[1].onclick();
  assert.ok(conn.sent.some(x => x.t === 'select' && x.id === 'b'));
  assert.equal(nodes.viewer.hidden, false);
  nodes.backToGallery.onclick();
  assert.equal(nodes.gallery.hidden, false);
  nodes.openAutoHunt.onclick();
  assert.ok(conn.sent.some(x => x.t === 'open-autohunt'));
  await conn.emit('data', { t: 'ready', selected: 'a', control: true,
    accounts: [{ id: 'a', name: 'A' }] });
  assert.equal(nodes.summaryTab.hidden, true);
  assert.equal(nodes.viewer.hidden, false);
  await conn.emit('close');
  assert.equal(retries.length, 1);
  retries.shift()();
  await peers[1].emit('open');
  const reconnected = peers[1].connection;
  await reconnected.emit('data', { t: 'challenge', nonce });
  for (let i = 0; i < 50 && !reconnected.sent.some(x => x.t === 'auth'); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  const savedAuth = reconnected.sent.find(x => x.t === 'auth');
  assert.equal(savedAuth.kind, 'saved');
  assert.equal(savedAuth.id, 'c'.repeat(32));
  assert.equal(savedAuth.remember, false);
});
