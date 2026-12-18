'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
if (version !== '1.2.39.3') throw new Error('Versão tester inválida');
const bundle = JSON.parse(fs.readFileSync(path.join(root, 'files', 'MultiHunt-1.2.39.1.bundle.json'), 'utf8'));
if (bundle.version !== '1.2.39.1') throw new Error('Pacote base inesperado');
for (const name of ['main.js', 'preload.js', 'index.html', 'remote-host.js', 'remote.css', 'peerjs.min.js', 'peerjs.LICENSE', 'qrcode.js', 'qrcode.LICENSE']) {
  bundle.files[name] = fs.readFileSync(path.join(__dirname, 'src', name)).toString('base64');
}
const notes = fs.readFileSync(path.join(root, 'NOTES.md'), 'utf8').trim();
bundle.files['release-notes.js'] = Buffer.from('window.MULTIHUNT_RELEASE_NOTES = ' + JSON.stringify(notes) + ';\n').toString('base64');
const observer = fs.readFileSync(path.join(__dirname, 'src', 'rare-drop-observer.js'), 'utf8');
bundle.files['raredrop-start.js'] = Buffer.from('const RARE_DROP_START_JS = ' + JSON.stringify(observer) + ';\n').toString('base64');
bundle.version = version;
bundle.date = new Date().toISOString();
bundle.files['version.json'] = Buffer.from(JSON.stringify({ version })).toString('base64');
const output = path.join(root, 'files', `MultiHunt-${version}.bundle.json`);
fs.writeFileSync(output, JSON.stringify(bundle));
console.log(output);
