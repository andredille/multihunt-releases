'use strict';
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..');
const notes = fs.readFileSync(path.join(app, '..', 'NOTES.md'), 'utf8').trim();
if (!notes || notes.length > 10000) throw new Error('NOTES.md ausente ou muito longo');
fs.writeFileSync(path.join(app, 'src', 'release-notes.js'),
  'window.MULTIHUNT_RELEASE_NOTES = ' + JSON.stringify(notes) + ';\n');
