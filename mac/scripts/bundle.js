// Gera o pacote de atualização (dist/MultiHunt-<versão>.bundle.json) com todo o app, menos o boot.
// Publique pelo site: Administração → Versões do aplicativo → "Atualização do Windows".
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const { version } = JSON.parse(fs.readFileSync(path.join(src, 'version.json'), 'utf8'));
const minShell = process.env.MIN_SHELL || '1.1.0';
const files = {};
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    const rel = path.relative(src, full).split(path.sep).join('/');
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (rel !== 'boot.js') files[rel] = fs.readFileSync(full).toString('base64');
  }
})(src);
const out = JSON.stringify({ version, minShell, date: new Date().toISOString(), files });
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const file = path.join(root, 'dist', `MultiHunt-${version}.bundle.json`);
fs.writeFileSync(file, out);
console.log(file, (out.length / 1024).toFixed(0) + ' KB', 'sha256', crypto.createHash('sha256').update(out).digest('hex'));
