const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('o aviso mundial entra na fila e o pessoal não entra', () => {
  const asset = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/game-start.js'), 'utf8');
  const code = asset.slice(asset.indexOf('// Injetado no documento'));
  assert.ok(code.includes('__mhRareDropPeek'));
  const fields = { '.player-line strong': 'TretaMan', '.drop-info h2': 'Gnome Legs',
    '.boss-line': '◇ The Duke of the Depths', '.item-quantity': '×1' };
  const notice = { querySelector: selector => selector === '.drop-notice.personal' ? null
    : fields[selector] ? { textContent: fields[selector] } : null };
  const personal = { querySelector: selector => selector === '.drop-notice.personal' ? {} : null };
  const document = { readyState: 'complete', documentElement: {}, querySelectorAll: () => [notice, personal] };
  const window = {};
  vm.runInNewContext(code, { window, document, MutationObserver: class { observe() {} }, setInterval() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(window.__mhRareDropPeek())), [{
    id: 1, player: 'TretaMan', item: 'Gnome Legs', boss: 'The Duke of the Depths', quantity: 1,
  }]);
});
