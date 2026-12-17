'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
if (version !== '1.2.38.3') throw new Error('Versão tester inválida');
const bundle = JSON.parse(fs.readFileSync(path.join(root, 'files', 'MultiHunt-1.2.38.2.bundle.json'), 'utf8'));
if (bundle.version !== '1.2.38.2') throw new Error('Pacote base inesperado');
for (const name of ['app.js', 'main.js', 'preload.js', 'license.js', 'index.html', 'rare-drop-sync.js']) {
  bundle.files[name] = fs.readFileSync(path.join(__dirname, 'src', name)).toString('base64');
}
const observer = fs.readFileSync(path.join(__dirname, 'src', 'rare-drop-observer.js'), 'utf8');
bundle.files['raredrop-start.js'] = Buffer.from('const RARE_DROP_START_JS = ' + JSON.stringify(observer) + ';\n').toString('base64');
bundle.version = version;
bundle.date = new Date().toISOString();
bundle.files['version.json'] = Buffer.from(JSON.stringify({ version })).toString('base64');
const output = path.join(root, 'files', `MultiHunt-${version}.bundle.json`);
fs.writeFileSync(output, JSON.stringify(bundle));
console.log(output);
