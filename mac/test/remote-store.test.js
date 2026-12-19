const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('migra o pareamento anterior e preserva celulares de cada conta', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const block = source.slice(source.indexOf('const REMOTE_FILE ='), source.indexOf('const isSessionActive ='));
  const file = path.join('/user', 'remote-trust.dat'), files = new Map();
  const old = { email: 'a@example.com', peerId: 'multihunt-' + 'a'.repeat(32),
    pairSecret: 'b'.repeat(48), alwaysOn: true, devices: [] };
  files.set(file, 'enc:' + Buffer.from(JSON.stringify(old)).toString('base64'));
  let email = 'a@example.com';
  const context = {
    app: { getPath: () => '/user' }, path, Buffer, process: { platform: 'win32' },
    fs: {
      readFileSync: name => { if (!files.has(name)) throw Error('missing'); return files.get(name); },
      writeFileSync: (name, data) => { files.set(name, data); },
      renameSync: (from, to) => { files.set(to, files.get(from)); files.delete(from); },
      chmodSync: () => {}
    },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from(value),
      decryptString: value => value.toString()
    },
    License: { state: () => ({ status: 'in', user: { email } }) }
  };
  vm.runInNewContext(block + '\nthis.remoteStored = remoteStored; this.saveRemoteStored = saveRemoteStored;', context);
  assert.equal(context.remoteStored().peerId, old.peerId);
  email = 'b@example.com';
  assert.equal(context.remoteStored(), null);
  const second = { peerId: 'multihunt-' + 'c'.repeat(32), pairSecret: 'd'.repeat(48),
    alwaysOn: false, devices: [] };
  assert.equal(context.saveRemoteStored(second), true);
  assert.equal(context.remoteStored().peerId, second.peerId);
  email = 'a@example.com';
  assert.equal(context.remoteStored().peerId, old.peerId);
});
