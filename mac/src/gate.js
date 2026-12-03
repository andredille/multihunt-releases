// Tela de acesso (login/cadastro) e regras do plano no renderer.
'use strict';

const Lic = (() => {
  let st = { status: 'out', plan: { plan: 'free', features: ['tabs'], maxAccounts: 2 }, user: null, site: '' };
  let info = { version: '', site: '' };
  let waiting = null;
  let pendingTakeover = null; // dados do login aguardando "entrar mesmo assim"
  let backupInfo = '';
  const q = (s) => document.querySelector(s);
  const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const pro = () => st.plan.plan !== 'free';
  const can = (feature) => {
    const f = st.plan.features || [];
    if (feature === 'pip') return f.includes('pip') || f.includes('grid');
    return f.includes(feature);
  };
  const maxAccounts = () => st.plan.maxAccounts || 2;

  // ------------------------------------------------------------------ tela de acesso
  function msg(text, kind = 'info') {
    const m = q('#gateMsg');
    m.hidden = !text;
    m.className = 'gate-msg ' + kind;
    m.innerHTML = text || '';
  }

  function tab(which) {
    document.querySelectorAll('[data-gate]').forEach((b) => b.classList.toggle('on', b.dataset.gate === which));
    q('#gateLogin').hidden = which !== 'login';
    q('#gateSignup').hidden = which !== 'signup';
    pendingTakeover = null;
  }

  function busy(form, on) {
    form.querySelectorAll('button, input').forEach((el) => { el.disabled = on; });
  }

  function show(message) {
    q('#gate').hidden = false;
    document.body.classList.add('gated');
    tab('login');
    msg(message || '', message ? 'warn' : 'info');
    setTimeout(() => q('#gateLogin input[name=email]').focus(), 50);
  }

  function hide() {
    q('#gate').hidden = true;
    document.body.classList.remove('gated');
  }

  async function doLogin(form, takeover) {
    const data = takeover ? pendingTakeover : { email: form.email.value, password: form.password.value };
    busy(form, true);
    msg('Entrando…');
    const r = await window.api.lic.login({ ...data, takeover: !!takeover });
    busy(form, false);
    if (r.ok) {
      st = r.state;
      msg('');
      hide();
      renderPlanBox();
      if (waiting) { const w = waiting; waiting = null; w(); } else location.reload();
      return;
    }
    if (r.conflict) {
      pendingTakeover = data;
      const o = r.other || {};
      msg(`Esta conta já está aberta em <b>${escH(o.deviceName || 'outro aparelho')}</b>. Se entrar aqui, o outro aparelho será desconectado.
        <br><button type="button" class="primary" id="gateTakeover" style="margin-top:8px">Entrar mesmo assim</button>`, 'warn');
      q('#gateTakeover').onclick = () => doLogin(form, true);
      return;
    }
    msg(escH(r.error || 'Não foi possível entrar.'), 'error');
  }

  async function doSignup(form) {
    if (!form.accept.checked) return msg('Aceite os termos para continuar.', 'error');
    busy(form, true);
    msg('Criando conta…');
    const r = await window.api.lic.signup({ name: form.name.value, email: form.email.value, password: form.password.value, ref: form.ref.value });
    busy(form, false);
    if (!r.ok) return msg(escH(r.error), 'error');
    const email = form.email.value;
    tab('login');
    q('#gateLogin input[name=email]').value = email;
    msg(r.needsConfirm
      ? `Conta criada! Enviamos um link de confirmação para <b>${escH(email)}</b>. Confirme o e-mail e depois entre aqui.`
      : 'Conta criada! Agora é só entrar.', 'ok');
  }

  function bind() {
    document.querySelectorAll('[data-gate]').forEach((b) => { b.onclick = () => { tab(b.dataset.gate); msg(''); }; });
    q('#gateLogin').onsubmit = (e) => { e.preventDefault(); doLogin(e.target, false); };
    q('#gateSignup').onsubmit = (e) => { e.preventDefault(); doSignup(e.target); };
    q('#gateForgot').onclick = (e) => { e.preventDefault(); openSite('/entrar'); };
    q('#gate').addEventListener('click', (e) => {
      const a = e.target.closest('[data-site]');
      if (a) { e.preventDefault(); openSite(a.dataset.site); }
    });
    q('#planBox').addEventListener('click', (e) => {
      const b = e.target.closest('[data-plan]');
      if (!b) return;
      if (b.dataset.plan === 'upgrade') openSite('/conta?assinar=1');
      if (b.dataset.plan === 'gold') upsell('Auto Hunt', 'gold');
      if (b.dataset.plan === 'account') openSite('/conta');
      if (b.dataset.plan === 'logout') logout();
      if (b.dataset.plan === 'backup') Backup.save(true);
      if (b.dataset.plan === 'restore') Backup.restore();
      if (b.dataset.plan === 'invite') invite();
    });
    window.api.lic.onChange((s) => {
      const wasPro = pro();
      const wasIn = st.status === 'in';
      st = s;
      renderPlanBox();
      if (s.status === 'superseded' || s.status === 'out') {
        if (wasIn) teardown();
        show(s.message || 'Entre na sua conta MultiHunt.');
      } else if (s.status === 'in' && wasIn && wasPro !== pro()) {
        location.reload(); // plano mudou (renovou, venceu ou teste acabou): recarrega com os novos limites
      }
    });
  }

  /** Fecha as contas do jogo quando a sessão do app termina. */
  function teardown() {
    if (typeof panes !== 'undefined') for (const id of [...panes.keys()]) { try { destroyPane(id); } catch {} }
    document.getElementById('tools').hidden = true;
  }

  async function logout() {
    const ok = typeof modal === 'function'
      ? await modal({ title: 'Sair do MultiHunt', body: '<p>Sair da sua conta MultiHunt neste computador? As contas do jogo continuam salvas.</p>', ok: 'Sair' })
      : true;
    if (!ok) return;
    await window.api.lic.logout();
    location.reload();
  }

  function openSite(p) { window.api.openExternal((st.site || info.site) + p); }

  function renderPlanBox() {
    const el = q('#planBox');
    if (!el) return;
    if (st.status !== 'in') { el.innerHTML = ''; return; }
    const p = st.plan;
    const until = p.until ? new Date(p.until).toLocaleDateString('pt-BR') : '';
    const sub = pro() ? (p.trial && p.until ? `Teste: ${trialLeft(p.until)}` : `Até ${escH(until)}`) : 'Somente abas';
    el.innerHTML = `<div class="plan-line"><span class="plan-badge ${pro() ? 'pro' : ''}">${escH(p.planName || (pro() ? 'Prata' : 'Gratuito'))}</span>
        <span class="plan-sub1">${sub} · ${p.maxAccounts} contas</span></div>
      <div class="plan-email" title="${escH(st.user?.email)}">${escH(st.user?.email || '')}</div>
      ${can('autohunt') ? '' : pro()
        ? '<button data-plan="gold" class="primary plan-up">Ativar Auto Hunt com Gold</button>'
        : '<button data-plan="upgrade" class="primary plan-up">Conhecer Prata e Gold</button>'}
      <div class="plan-actions"><button data-plan="account">Minha conta</button><button data-plan="logout">Sair</button></div>
      <button data-plan="invite" class="plan-invite" title="Copiar o seu link de convite com a mensagem pronta para o WhatsApp">🎁 Convidar amigos</button>
      ${pro() ? `<div class="plan-backup"><span class="plan-sub" id="backupInfo" title="Backup na nuvem">${backupInfo}</span></div>
      <div class="plan-actions"><button data-plan="backup" title="Salvar abas, grupos, configurações e histórico na sua conta">☁ Salvar backup</button><button data-plan="restore" title="Trazer o backup salvo na sua conta">Restaurar</button></div>` : ''}`;
  }

  /** Convite: copia a mensagem pronta (com o link) para colar no WhatsApp. */
  async function invite() {
    if (typeof modal !== 'function') return;
    const r = await window.api.lic.referrals();
    if (!r || r.error) { modal({ title: 'Convidar amigos', body: `<p>${escH((r && r.error) || 'Não foi possível buscar o seu convite.')}</p>` }); return; }
    const list = (r.list || []).map((x) => `<div class="inv-row"><span>${escH(x.email)}</span><b class="${x.rewarded ? 'ok' : ''}">${x.rewarded ? '+' + x.days + ' dias' : 'ainda não assinou'}</b></div>`).join('');
    const p = modal({
      title: '🎁 Convidar amigos',
        body: `<p>Para cada amigo que criar a conta pelo seu link e <b>assinar</b>, você ganha <b>${r.days} dias</b> do plano Prata. O amigo ganha ${r.trialDays} dias grátis de Prata.</p>
        <button type="button" class="primary inv-copy" data-inv="msg">📋 Copiar convite para o WhatsApp</button>
        <div class="inv-hint" id="invMsg">Copia a mensagem com o seu link. É só colar na conversa.</div>
        <pre class="inv-preview">${escH(r.message)}</pre>
        <div class="inv-link"><code>${escH(r.link)}</code><button type="button" data-inv="link">Copiar só o link</button></div>
        ${list ? `<h4 class="inv-h">Seus convidados</h4>${list}` : ''}`,
      ok: 'Fechar'
    });
    const body = q('#modalBody');
    body.onclick = async (e) => {
      const b = e.target.closest('[data-inv]');
      if (!b) return;
      await window.api.copyText(b.dataset.inv === 'msg' ? r.message : r.link);
      const m = q('#invMsg');
      if (m) m.textContent = b.dataset.inv === 'msg' ? '✓ Convite copiado. Abra a conversa no WhatsApp e cole (Ctrl+V).' : '✓ Link copiado.';
      b.textContent = '✓ Copiado';
    };
    await p;
    body.onclick = null;
  }

  function trialLeft(until) {
    const ms = new Date(until).getTime() - Date.now();
    if (ms <= 0) return 'termina agora';
    const h = Math.ceil(ms / 3600000);
    return h <= 36 ? `termina em ${h} h` : `termina em ${Math.ceil(h / 24)} dias`;
  }

  /** Aviso de recurso do plano pago. */
  async function upsell(what, target = 'prata') {
    if (typeof modal !== 'function') return;
    const gold = target === 'gold';
    const f = await modal({
      title: gold ? 'Auto Hunt disponível no Gold' : 'Recurso dos planos Prata e Gold',
      body: gold
        ? `<p>${escH(what)} está disponível no plano <b>Gold</b>.</p>
           <p><b>R$ 19,90 por mês</b> ou <b>R$ 199,00 por ano</b>.</p>`
        : `<p>${escH(what)} faz parte dos planos <b>Prata e Gold</b>.</p>
           <p>No Prata: até 10 contas, grade, miniaturas e os painéis de caçada, leilão, contas, stamina, lucro, bosses, bestiário e alertas.</p>
           <p><b>R$ 9,90 por mês</b> ou <b>R$ 99,00 por ano</b>. Pix, cartão ou boleto.</p>`,
      ok: 'Ver planos'
    });
    if (f) openSite(gold ? '/conta?assinar=gold' : '/conta?assinar=1');
  }

  /** Mostra a tela de acesso até a pessoa entrar. */
  async function require() {
    info = await window.api.appInfo();
    q('#gateVer').textContent = `Versão ${info.version}`;
    bind();
    st = await window.api.lic.start();
    renderPlanBox();
    if (st.status === 'in') return;
    show(st.message);
    await new Promise((resolve) => { waiting = resolve; });
  }

  function setBackupInfo(t) { backupInfo = t; const el = q('#backupInfo'); if (el) el.textContent = t; }

  return { setBackupInfo, invite, require, can, upsell, renderPlanBox, openSite, get pro() { return pro(); }, get max() { return maxAccounts(); }, get state() { return st; }, get version() { return info.version; } };
})();
