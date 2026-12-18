'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
if (version !== '1.2.40') throw new Error('Versão de produção inesperada');

// Promove exatamente os arquivos testados em 1.2.39.5. Só a versão e as
// novidades mudam para a edição geral; o código funcional permanece igual.
const source = path.join(root, 'files', 'MultiHunt-1.2.39.5.bundle.json');
const bundle = JSON.parse(fs.readFileSync(source, 'utf8'));
if (bundle.version !== '1.2.39.5' || !bundle.files?.['main.js'] || !bundle.files?.['index.html']) {
  throw new Error('Pacote tester de origem inválido');
}
const notes = fs.readFileSync(path.join(root, 'NOTES.md'), 'utf8').trim();
if (!notes || notes.length > 2000) throw new Error('NOTES.md ausente ou maior que o limite do site');

bundle.version = version;
bundle.date = new Date().toISOString();
bundle.files['version.json'] = Buffer.from(JSON.stringify({ version })).toString('base64');
bundle.files['release-notes.js'] = Buffer.from(
  'window.MULTIHUNT_RELEASE_NOTES = ' + JSON.stringify(notes) + ';\n'
).toString('base64');

const output = path.join(root, 'files', `MultiHunt-${version}.bundle.json`);
fs.writeFileSync(output, JSON.stringify(bundle));
console.log(output);
