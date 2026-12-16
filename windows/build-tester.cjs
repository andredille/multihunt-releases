'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
if (!/^1\.2\.38\.\d+$/.test(version)) throw new Error('Versão tester inválida');
const bundle = JSON.parse(fs.readFileSync(path.join(root, 'files', 'MultiHunt-1.2.38.bundle.json'), 'utf8'));
if (bundle.version !== '1.2.38') throw new Error('Pacote base inesperado');
for (const name of ['autohunt-page.js', 'autohunt-controller-v2.js', 'autohunt-engine.js', 'autohunt-telemetry.js']) {
  bundle.files[name] = fs.readFileSync(path.join(__dirname, 'src', name)).toString('base64');
}
bundle.version = version;
bundle.date = new Date().toISOString();
bundle.files['version.json'] = Buffer.from(JSON.stringify({ version })).toString('base64');
const output = path.join(root, 'files', `MultiHunt-${version}.bundle.json`);
fs.writeFileSync(output, JSON.stringify(bundle));
console.log(output);
