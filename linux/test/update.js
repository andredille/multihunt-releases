// Testa o canal beta sem acessar GitHub, o site ou os dados reais do usuário.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { app } = require('electron');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mhu-beta-'));
app.setPath('userData', userData);
process.env.MULTIHUNT_TEST_PUBKEY = 'MCowBQYDK2VwAyEAvpArWoyDAHZmSP2GPTmW7pXu0yeet4mBRuVOTyO3w10=';

const src = path.join(__dirname, '..', 'src');
const builtin = JSON.parse(fs.readFileSync(path.join(src, 'version.json'), 'utf8')).version;
const parts = builtin.split('.').map(Number);
const version = `${parts[0]}.${parts[1]}.${parts[2]}.${(parts[3] || 0) + 1}`;
const files = {};
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.relative(src, full).split(path.sep).join('/');
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (rel !== 'boot.js') files[rel] = fs.readFileSync(full).toString('base64');
  }
}
walk(src);
files['version.json'] = Buffer.from(JSON.stringify({ version })).toString('base64');
const bundle = Buffer.from(JSON.stringify({ version, minShell: '1.0.0', files }));
const sha = crypto.createHash('sha256').update(bundle).digest('hex');
const tag = `${process.env.MULTIHUNT_TEST_PLATFORM === 'linux' ? 'linux' : 'windows'}-v${version}`;
const base = `https://github.com/andredille/multihunt-beta/releases/download/${tag}`;
const manifestUrl = `${base}/manifest.json`;
const bundleUrl = `${base}/MultiHunt-${version}.bundle.json`;
const manifest = { channel: 'beta', version, shellVersion: app.getVersion(), minShell: '1.0.0', bundleUrl, bundleSha256: sha };
const reply = (body) => ({ ok: true, headers: { get: () => String(body.length) }, body: Readable.from([body]), json: async () => JSON.parse(body.toString()) });
global.fetch = async (url) => {
  if (String(url).startsWith('https://api.github.com/repos/andredille/multihunt-beta/releases'))
    return reply(Buffer.from(JSON.stringify([
      { tag_name: tag.replace(version, builtin), draft: false, prerelease: true, assets: [] },
      { tag_name: tag.replace(version, `${parts[0]}.${parts[1]}.${parts[2]}`), draft: false, prerelease: true, assets: [] },
      { tag_name: tag, draft: false, prerelease: true, assets: [{ name: 'manifest.json', browser_download_url: manifestUrl }] }
    ])));
  if (url === manifestUrl) return reply(Buffer.from(JSON.stringify(manifest)));
  if (url === bundleUrl) return reply(bundle);
  throw new Error(`URL inesperada: ${url}`);
};

require('../src/boot.js');
setTimeout(() => {
  const current = JSON.parse(fs.readFileSync(path.join(userData, 'bundles', 'current.json'), 'utf8'));
  const loaded = Object.keys(require.cache).some(k => k.includes(path.join('bundles', version, 'main.js')));
  const ok = global.MULTIHUNT?.version === version && global.MULTIHUNT?.channel === 'beta' && current.version === version && loaded;
  console.log(ok ? 'OK: beta baixou, validou e carregou o pacote' : 'ERRO: beta não carregou o pacote');
  app.exit(ok ? 0 : 1);
}, 3000);
