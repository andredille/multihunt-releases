'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('../src/autohunt-command.js');

test('leitura pendente expira e pode ser tentada novamente', async () => {
  const runner = create({ timeoutMs: 10, retryBaseMs: 500, retryMaxMs: 500 });
  let calls = 0;
  const stalled = () => { calls++; return new Promise(() => {}); };
  const first = await runner.run('conta', { type: 'status' }, stalled);
  assert.equal(first.transient, true);
  assert.equal(first.ok, false);
  const waiting = await runner.run('conta', { type: 'status' }, stalled);
  assert.equal(waiting.transient, true);
  assert.equal(calls, 1);
  await new Promise(resolve => setTimeout(resolve, 550));
  const recovered = await runner.run('conta', { type: 'status' }, () => {
    calls++; return Promise.resolve({ ok: true, character: 'BombeiroCivil' });
  });
  assert.equal(recovered.ok, true);
  assert.equal(calls, 2);
});

test('comando de alteração pendente informa resultado incerto', async () => {
  const runner = create({ timeoutMs: 10 });
  const result = await runner.run('conta', { type: 'start-hunt' }, () => new Promise(() => {}));
  assert.equal(result.ok, false);
  assert.equal(result.uncertain, true);
  assert.equal(result.transient, false);
});
