'use strict';
// Coordena uma única ação por leitura: líder -> seguidor -> líder, sem convites em paralelo.
(function (root) {
  function createAutoHuntParty({ game, focus, activeId, say, stop, now = Date.now }) {
    const norm = value => String(value || '').trim().toLocaleLowerCase();
    function ready(r, id) {
      if (r.partyFocusId !== id || activeId() !== id) {
        focus(id);
        r.partyFocusId = id;
        r.partyFocusAt = now();
        return false;
      }
      return now() - r.partyFocusAt >= 600;
    }
    function fail(r, reason) { stop(r, `Pausado: ${reason}`); return false; }
    async function send(r, id, command) {
      const result = await game(id, command);
      r.partyNextAt = now() + 250;
      return result;
    }
    async function prepare(r, statuses) {
      if (now() < (r.partyNextAt || 0)) return false;
      const leader = statuses[0], followers = statuses.slice(1);
      if (!r.followers.length) {
        if (leader.party?.members?.length > 1) return fail(r, 'conta em outra party');
        return true;
      }
      const group = leader.party, expected = statuses.map(s => norm(s.character));
      if (group && group.leaderId !== leader.playerId) return fail(r, 'líder não lidera a party');
      if (group?.members?.some(m => !expected.includes(norm(m.name))))
        return fail(r, 'party contém outra pessoa');

      for (let i = 0; i < followers.length; i++) {
        const f = followers[i], id = r.followers[i];
        if (f.party && f.party.leaderId !== leader.playerId)
          return fail(r, `${f.character} está em outra party`);
        if (f.party) {
          if (!group?.members?.some(m => norm(m.name) === norm(f.character))) {
            say(r, `Aguardando o líder confirmar ${f.character} na party`); return false;
          }
          const own = f.party.members?.find(m => m.id === f.playerId);
          if (own?.followsLeader === true) r.following.add(id);
          else if (own?.followsLeader === false) {
            r.following.delete(id);
            if (now() - (r.followSentAt?.get(id) || 0) < 5000) {
              say(r, `Aguardando ${f.character} confirmar seguir líder`); return false;
            }
          }
          if (r.following.has(id)) continue;
          if (!ready(r, id)) { say(r, `Abrindo ${f.character} para seguir o líder`); return false; }
          const out = await send(r, id, { type: 'party-follow-leader', leaderId: leader.playerId,
            leaderName: leader.character });
          if (!out.ok) { say(r, `${f.character}: ${out.reason || 'não conseguiu seguir o líder'}; tentando novamente`); return false; }
          (r.followSentAt ||= new Map()).set(id, now());
          if (own?.followsLeader == null) r.following.add(id);
          say(r, `${f.character}: seguir líder solicitado`);
          return false;
        }

        r.following.delete(id);
        if (f.partyInvite) {
          if (norm(f.partyInvite.fromName) !== norm(leader.character))
            return fail(r, `${f.character} recebeu convite de outra pessoa`);
          if (!ready(r, id)) { say(r, `Abrindo ${f.character} para aceitar a party`); return false; }
          const out = await send(r, id, { type: 'party-accept', leaderName: leader.character });
          if (!out.ok) { say(r, `${f.character}: ${out.reason || 'aceite não confirmado'}; tentando novamente`); return false; }
          say(r, `${f.character} aceitando a party`);
          return false;
        }
        if (group?.members?.some(m => norm(m.name) === norm(f.character))) {
          say(r, `Aguardando leitura da party em ${f.character}`); return false;
        }
        const last = r.inviteAt.get(id) || 0;
        if (!leader.partyConfirm && now() - last < 20000) {
          say(r, `Aguardando convite para ${f.character}`); return false;
        }
        if (!ready(r, r.leaderId)) { say(r, `Abrindo o líder para convidar ${f.character}`); return false; }
        if (leader.partyConfirm) {
          if (norm(leader.partyConfirm.targetName) !== norm(f.character))
            return fail(r, 'confirmação de convite para outro personagem');
          const out = await send(r, r.leaderId, { type: 'party-invite-confirm', name: f.character });
          if (!out.ok) { say(r, `${f.character}: ${out.reason || 'confirmação pendente'}; tentando novamente`); return false; }
          focus(id); r.partyFocusId = id; r.partyFocusAt = now();
          say(r, `Convite para ${f.character} confirmado; aguardando aceite`);
          return false;
        }
        const out = await send(r, r.leaderId, { type: 'party-invite', name: f.character });
        if (!out.ok) { say(r, `${f.character}: ${out.reason || 'convite não enviado'}; tentando novamente`); return false; }
        r.inviteAt.set(id, now());
        r.inviteTries.set(id, (r.inviteTries.get(id) || 0) + 1);
        focus(id); r.partyFocusId = id; r.partyFocusAt = now();
        say(r, `Convite enviado a ${f.character}; aguardando aceite`);
        return false;
      }

      const actual = group?.members?.map(m => norm(m.name)).sort() || [];
      const wanted = expected.sort();
      if (actual.length !== wanted.length || actual.some((name, i) => name !== wanted[i])) {
        say(r, 'Aguardando confirmação de todos na party'); return false;
      }
      if (statuses.every(s => s.party?.sharedCosts === true)) {
        if (!ready(r, r.leaderId)) { say(r, 'Voltando ao líder para iniciar a caçada'); return false; }
        return true;
      }
      if (leader.party?.sharedCosts === true) {
        say(r, 'Aguardando confirmação do rateio nas outras contas'); return false;
      }
      for (let i = 0; i < followers.length; i++) {
        const f = followers[i], id = r.followers[i], offer = f.partyCostsOffer;
        if (!offer || offer.kind !== 'on' || norm(offer.fromName) !== norm(leader.character)) continue;
        if (!ready(r, id)) { say(r, `Abrindo ${f.character} para aceitar o rateio`); return false; }
        const out = await send(r, id, { type: 'party-costs-accept', leaderName: leader.character });
        if (!out.ok) { say(r, `${f.character}: ${out.reason || 'rateio pendente'}; tentando novamente`); return false; }
        say(r, `${f.character} aceitando o rateio`);
        return false;
      }
      if (leader.party?.costsOfferPending) {
        say(r, 'Aguardando os seguidores confirmarem o rateio'); return false;
      }
      if (now() - (r.rateioRequestedAt || 0) < 20000) {
        say(r, 'Aguardando a proposta de rateio aparecer na party'); return false;
      }
      if (!ready(r, r.leaderId)) { say(r, 'Voltando ao líder para iniciar o rateio'); return false; }
      const out = await send(r, r.leaderId, { type: 'party-costs-offer' });
      if (!out.ok) { say(r, `Rateio: ${out.reason || 'proposta não enviada'}; tentando novamente`); return false; }
      r.rateioRequestedAt = now();
      say(r, 'Rateio solicitado; aguardando aceite dos seguidores');
      return false;
    }
    return { prepare };
  }
  root.createAutoHuntParty = createAutoHuntParty;
  if (typeof module !== 'undefined') module.exports = createAutoHuntParty;
})(typeof window !== 'undefined' ? window : globalThis);
