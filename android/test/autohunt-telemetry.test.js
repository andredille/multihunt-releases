'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('diagnóstico detalhado só é enviado após confirmação do servidor e remove dados sensíveis', async () => {
  let now = 1_000_000;
  const sent = [];
  const cfg = { ui: { errorReports: true }, autoHuntTelemetryQueue: [] };
  const window = {
    __mhCanSync: () => true,
    api: { lic: { autoHuntLog: async events => {
      sent.push(events.map(e => JSON.parse(JSON.stringify(e))));
      return { status: 200, data: { saved: events.length, next: 60,
        ...(sent.length >= 2 ? { schema: 2 } : {}) } };
    } } }
  };
  const DateStub = class extends Date { static now() { return now; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/tools/shared/autohunt-telemetry.js'), 'utf8'),
    { window, cfg, Date: DateStub, save() {}, setInterval() {} });
  const details = { profileId: 'party-1', huntId: 'hunt-1', accounts: 1,
    characters: [{ account: 'user@example.com', name: 'Hero', gamePremium: false,
      hunting: false, outsideMs: 600000, dispatchPhase: 'verify', password: 'secret' }] };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  window.AutoHuntTelemetry.emit('snapshot', 'waiting', details);
  await window.AutoHuntTelemetry.flush();
  await settle();
  assert.equal(sent[0][0].event, 'heartbeat');
  assert.equal(sent[0][0].characters, undefined);
  now += 61000;
  window.AutoHuntTelemetry.emit('snapshot', 'waiting', details);
  await window.AutoHuntTelemetry.flush();
  await settle();
  assert.equal(sent[1][0].event, 'heartbeat');
  now += 61000;
  window.AutoHuntTelemetry.emit('snapshot', 'waiting', details);
  await settle();
  assert.equal(sent[2][0].event, 'snapshot');
  assert.equal(sent[2][0].characters[0].outsideMs, 600000);
  assert.equal(sent[2][0].characters[0].gamePremium, false);
  assert.equal(sent[2][0].characters[0].account, '[oculto]');
  assert.ok(!JSON.stringify(sent).includes('secret'));
});
