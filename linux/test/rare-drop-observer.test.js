const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('lê uma notícia mundial, ignora a pessoal e não duplica a mesma tela', () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/rare-drop-observer.js'), 'utf8');
  const fields = { '.player-line strong': 'TretaMan', '.drop-info h2': 'Gnome Legs',
    '.boss-line': '◇ The Duke of the Depths', '.item-quantity': '×1' };
  const notice = {
    querySelector: selector => selector === '.drop-notice.personal' ? null
      : fields[selector] ? { textContent: fields[selector] } : null,
  };
  const personal = { querySelector: selector => selector === '.drop-notice.personal' ? {} : null };
  const document = { readyState: 'complete', documentElement: {},
    querySelectorAll: () => [notice, personal] };
  const window = {};
  const context = { window, document, MutationObserver: class { observe() {} }, setInterval() {} };
  vm.runInNewContext(code, context);
  assert.deepEqual(JSON.parse(JSON.stringify(window.__mhRareDropPeek())), [{
    id: 1, player: 'TretaMan', item: 'Gnome Legs', boss: 'The Duke of the Depths', quantity: 1,
  }]);
  window.__mhRareDropAck(1);
  assert.equal(window.__mhRareDropPeek().length, 0);
});
