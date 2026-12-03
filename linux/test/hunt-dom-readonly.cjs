'use strict';
// Sonda somente leitura para a webview Huntera exposta pelo Electron em 9222.
// Não dispara eventos, cliques nem comandos do jogo.
const http = require('node:http');

function json(url) {
  return new Promise((resolve, reject) => http.get(url, response => {
    let body = '';
    response.on('data', chunk => body += chunk);
    response.on('end', () => { try { resolve(JSON.parse(body)); } catch (error) { reject(error); } });
  }).on('error', reject));
}

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  try {
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('CDP timeout')), 8000);
      socket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        clearTimeout(timeout);
        if (message.error) reject(new Error(message.error.message));
        else if (message.result?.exceptionDetails) reject(new Error(message.result.exceptionDetails.text));
        else resolve(message.result?.result?.value);
      };
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
        params: { expression, returnByValue: true } }));
    });
  } finally { socket.close(); }
}

(async () => {
  const targets = await json('http://127.0.0.1:9222/json/list');
  const target = targets.find(t => t.type === 'webview' && t.url.startsWith('https://huntera.com.br/game'));
  if (!target) throw new Error('A webview do Huntera não está disponível em 9222');
  const probe = await evaluate(target, `(() => {
    const visible = e => !!e && !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
    const label = e => (e?.innerText || e?.textContent || '').trim().replace(/\\s+/g, ' ');
    const detail = [...document.querySelectorAll('.hunt-detail')].find(visible);
    const buttons = [...document.querySelectorAll('button')];
    const start = buttons.filter(b => visible(b) && !b.disabled &&
      /^(Iniciar caçada|Trocar de caçada)$/i.test(label(b)));
    const leave = [...document.querySelectorAll('.hud-leave-hunt')].filter(visible);
    const selected = detail ? [...detail.querySelectorAll('.hunt-tier')].filter(visible) : [];
    const chosen = selected.findIndex(e => e.classList.contains('selected'));
    const snap = window.__huntera?.ready ? window.__huntera.snapshot({}) : null;
    return {
      bridgeReady: !!window.__huntera?.ready,
      active: !!snap?.hunt && snap?.staminaDraining === true && Number.isFinite(snap?.huntSessionRemainingMs),
      huntName: snap?.huntInfo?.name || null,
      huntTier: snap?.huntInfo?.tier ?? null,
      selectionName: snap?.screenHunt?.name || null,
      selectionTier: snap?.screenHunt?.tier ?? null,
      detailVisible: !!detail,
      heading: detail?.querySelector('.hunt-heading h3')?.textContent?.trim() || null,
      selectedTierIndex: chosen,
      startButtons: start.map(b => label(b)),
      leaveButtons: leave.length
    };
  })()`);
  const issues = [];
  if (!probe.bridgeReady) issues.push('Bridge indisponível');
  if (!probe.active && !(probe.detailVisible && probe.selectionName)) issues.push('Nenhuma tela de caça verificável');
  if (probe.active && probe.leaveButtons !== 1) issues.push('Botão de sair da caça ativa não identificado');
  if (probe.detailVisible && probe.selectionName) {
    if (probe.heading !== probe.selectionName) issues.push('Nome no DOM difere da seleção da bridge');
    if (probe.selectedTierIndex !== probe.selectionTier) issues.push('Tier no DOM difere da seleção da bridge');
    if (!probe.active && probe.startButtons.length !== 1) issues.push('Botão de iniciar não identificado de modo único');
  }
  console.log(JSON.stringify({ ok: issues.length === 0, ...probe, issues }, null, 2));
  if (issues.length) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
