import {
  RETRO_LIMITS,
  type RetroActionInput,
  type RetroActionItem,
  type RetroBoard,
  type RetroColumn,
  type RetroPhase,
  type RetroSettings,
  type RetroSummary,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Retrospectiva no servidor falso do `pnpm dev` (presença = só quem está usando). */
const KEYS = { retros: 'smarthub.mock.retros', cards: 'smarthub.mock.retro-cards', actions: 'smarthub.mock.retro-actions' };

type StoredRetro = RetroSettings & {
  id: string;
  orgId: string;
  phase: RetroPhase;
  columns: RetroColumn[];
  timerEndsAt: string | null;
  createdAt: string;
  createdBy: string;
  version: number;
};
type StoredCard = { id: string; retroId: string; columnId: string; text: string; author: string; votes: Record<string, number>; createdAt: string; groupId?: string | null };
type StoredAction = RetroActionInput & { id: string; retroId: string; createdBy: string; createdAt: string; doneAt?: string };

type RetroMock = Pick<
  ServerApi,
  | 'listRetros'
  | 'createRetro'
  | 'pollRetro'
  | 'updateRetro'
  | 'setRetroPhase'
  | 'setRetroTimer'
  | 'deleteRetro'
  | 'addRetroCard'
  | 'updateRetroCard'
  | 'deleteRetroCard'
  | 'voteRetroCard'
  | 'saveRetroAction'
  | 'deleteRetroAction'
  | 'groupRetroCard'
  | 'listRetroActions'
  | 'setRetroActionDone'
>;

export function createRetroMock(ctx: MockContext): RetroMock {
  const { load, save } = ctx;
  const retros = () => load<StoredRetro[]>(KEYS.retros, []);
  const cards = () => load<StoredCard[]>(KEYS.cards, []);
  const actions = () => load<StoredAction[]>(KEYS.actions, []);
  const now = () => new Date().toISOString();

  function requireApp(token: string, orgId: string) {
    const access = ctx.requireOrg(token, orgId);
    if (!access.org.apps.includes('retro')) throw new Error('O app Retrospectiva não está instalado nesta organização.');
    return access;
  }

  function find(token: string, id: string) {
    const retro = retros().find((r) => r.id === id);
    if (!retro) throw new Error('Retrospectiva não encontrada.');
    const { session, org } = requireApp(token, retro.orgId);
    const email = session.user.email;
    return { retro, email, facilitates: org.canManage || retro.createdBy === email };
  }

  const saveRetro = (retro: StoredRetro) => save(KEYS.retros, retros().map((r) => (r.id === retro.id ? retro : r)));
  const bump = (id: string) => {
    const retro = retros().find((r) => r.id === id);
    if (retro) saveRetro({ ...retro, version: retro.version + 1 });
  };

  const actionOf = (a: StoredAction) => ({
    id: a.id,
    text: a.text,
    assignee: a.assignee,
    assigneeName: a.assignee ? ctx.nameFromEmail(a.assignee) : '',
    due: a.due,
    done: a.done,
    cardId: a.cardId,
    doneAt: a.done ? (a.doneAt ?? '') : '',
  });
  const itemOf = (a: StoredAction): RetroActionItem => {
    const retro = retros().find((r) => r.id === a.retroId);
    return { ...actionOf(a), retroId: a.retroId, retroTitle: retro?.title ?? '', retroCreatedAt: retro?.createdAt ?? '' };
  };
  const actionOrder = (a: RetroActionItem, b: RetroActionItem) =>
    Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999') || a.retroCreatedAt.localeCompare(b.retroCreatedAt);
  /** Retros mais novas revisam as ações desta. */
  const bumpNewer = (retro: StoredRetro) => retros().filter((r) => r.orgId === retro.orgId && r.createdAt > retro.createdAt).forEach((r) => bump(r.id));

  function board(token: string, id: string): RetroBoard {
    const { retro, email, facilitates } = find(token, id);
    let used = 0;
    const own = cards().filter((c) => c.retroId === id);
    const ids = new Set(own.map((c) => c.id));
    const older = new Set(retros().filter((r) => r.orgId === retro.orgId && r.createdAt < retro.createdAt).map((r) => r.id));
    const list = own.map((c) => {
        const mine = c.author === email;
        const hidden = retro.phase === 'write' && retro.hidden && !mine;
        const myVotes = c.votes[email] ?? 0;
        used += myVotes;
        return {
          id: c.id,
          columnId: c.columnId,
          text: hidden ? '' : c.text,
          hidden,
          mine,
          authorName: hidden || retro.anonymous ? '' : ctx.nameFromEmail(c.author),
          votes: retro.phase === 'vote' ? null : Object.values(c.votes).reduce((a, b) => a + b, 0),
          myVotes,
          groupId: c.groupId && c.groupId !== c.id && ids.has(c.groupId) ? c.groupId : null,
          createdAt: c.createdAt,
        };
      });
    return {
      id: retro.id,
      organizationId: retro.orgId,
      title: retro.title,
      phase: retro.phase,
      columns: retro.columns,
      votesPerPerson: retro.votesPerPerson,
      hidden: retro.hidden,
      anonymous: retro.anonymous,
      timerEndsAt: retro.timerEndsAt && Date.parse(retro.timerEndsAt) > Date.now() ? retro.timerEndsAt : null,
      facilitatorName: ctx.nameFromEmail(retro.createdBy),
      canFacilitate: facilitates,
      canDelete: facilitates,
      cards: list,
      actions: actions()
        .filter((a) => a.retroId === id)
        .map(actionOf),
      previousActions: actions()
        .filter((a) => older.has(a.retroId) && (!a.done || (a.doneAt ?? '') >= retro.createdAt))
        .map(itemOf)
        .sort(actionOrder)
        .slice(0, RETRO_LIMITS.previousActions),
      members: ctx.memberEmails(retro.orgId).map((m) => ({ email: m, name: ctx.nameFromEmail(m) })),
      myVotesLeft: Math.max(0, retro.votesPerPerson - used),
      createdAt: retro.createdAt,
      version: String(retro.version),
    };
  }

  function requireFacilitator(token: string, id: string) {
    const found = find(token, id);
    if (!found.facilitates) throw new Error('Só quem conduz a retrospectiva pode fazer isso.');
    return found;
  }

  const mutate = (token: string, id: string, fn: () => void) => {
    fn();
    bump(id);
    return board(token, id);
  };

  function cardOf(token: string, cardId: string) {
    const card = cards().find((c) => c.id === cardId);
    if (!card) throw new Error('Cartão não encontrado.');
    return { card, ...find(token, card.retroId) };
  }

  return {
    listRetros(token, orgId) {
      const { session, org } = requireApp(token, orgId);
      return retros()
        .filter((r) => r.orgId === orgId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(
          (r): RetroSummary => ({
            id: r.id,
            title: r.title,
            phase: r.phase,
            columns: r.columns.map((c) => c.name),
            cardCount: cards().filter((c) => c.retroId === r.id).length,
            openActions: actions().filter((a) => a.retroId === r.id && !a.done).length,
            facilitatorName: ctx.nameFromEmail(r.createdBy),
            canDelete: org.canManage || r.createdBy === session.user.email,
            createdAt: r.createdAt,
          }),
        );
    },
    createRetro(token, orgId, input) {
      const { session } = requireApp(token, orgId);
      if (!input.title.trim()) throw new Error('O título não pode ficar vazio(a).');
      const retro: StoredRetro = {
        id: crypto.randomUUID(),
        orgId,
        title: input.title.trim(),
        columns: input.columns.map((name, i) => ({ id: `c${i + 1}`, name: name.trim() })),
        votesPerPerson: input.votesPerPerson,
        hidden: input.hidden,
        anonymous: input.anonymous,
        phase: 'write',
        timerEndsAt: null,
        createdAt: now(),
        createdBy: session.user.email,
        version: 1,
      };
      save(KEYS.retros, [...retros(), retro]);
      return {
        id: retro.id,
        title: retro.title,
        phase: retro.phase,
        columns: retro.columns.map((c) => c.name),
        cardCount: 0,
        openActions: 0,
        facilitatorName: ctx.nameFromEmail(retro.createdBy),
        canDelete: true,
        createdAt: retro.createdAt,
      };
    },
    pollRetro(token, retroId, version) {
      const { retro } = find(token, retroId);
      const current = String(retro.version);
      return { version: current, board: version === current ? null : board(token, retroId), online: [ctx.nameFromEmail(find(token, retroId).email)] };
    },
    updateRetro(token, retroId, settings) {
      const { retro } = requireFacilitator(token, retroId);
      return mutate(token, retroId, () => saveRetro({ ...retro, ...settings, title: settings.title.trim() }));
    },
    setRetroPhase(token, retroId, phase) {
      const { retro } = requireFacilitator(token, retroId);
      return mutate(token, retroId, () => saveRetro({ ...retro, phase, timerEndsAt: phase === 'done' ? null : retro.timerEndsAt }));
    },
    setRetroTimer(token, retroId, minutes) {
      const { retro } = requireFacilitator(token, retroId);
      return mutate(token, retroId, () => saveRetro({ ...retro, timerEndsAt: minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null }));
    },
    deleteRetro(token, retroId) {
      const { retro } = requireFacilitator(token, retroId);
      bumpNewer(retro);
      save(KEYS.retros, retros().filter((r) => r.id !== retroId));
      save(KEYS.cards, cards().filter((c) => c.retroId !== retroId));
      save(KEYS.actions, actions().filter((a) => a.retroId !== retroId));
    },
    addRetroCard(token, retroId, columnId, text) {
      const { retro, email } = find(token, retroId);
      if (retro.phase === 'done') throw new Error('Esta retrospectiva já foi concluída.');
      if (!text.trim()) throw new Error('O cartão não pode ficar vazio(a).');
      if (cards().filter((c) => c.retroId === retroId).length >= RETRO_LIMITS.cardsPerRetro) throw new Error('Cartões demais.');
      return mutate(token, retroId, () =>
        save(KEYS.cards, [...cards(), { id: crypto.randomUUID(), retroId, columnId, text: text.trim(), author: email, votes: {}, createdAt: now() }]),
      );
    },
    updateRetroCard(token, cardId, text) {
      const { card, email, retro } = cardOf(token, cardId);
      if (card.author !== email) throw new Error('Só quem escreveu pode editar o cartão.');
      if (retro.phase === 'done') throw new Error('Esta retrospectiva já foi concluída.');
      return mutate(token, retro.id, () => save(KEYS.cards, cards().map((c) => (c.id === cardId ? { ...c, text: text.trim() } : c))));
    },
    deleteRetroCard(token, cardId) {
      const { card, email, retro, facilitates } = cardOf(token, cardId);
      if (!facilitates && !(card.author === email && retro.phase !== 'done')) throw new Error('Só quem escreveu (ou quem conduz) pode excluir o cartão.');
      return mutate(token, retro.id, () => {
        const [head, ...rest] = cards()
          .filter((c) => c.groupId === cardId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const moved = new Map<string, string | null>(head ? [[head.id, null], ...rest.map((c) => [c.id, head.id] as [string, string])] : []);
        save(
          KEYS.cards,
          cards()
            .filter((c) => c.id !== cardId)
            .map((c) => (moved.has(c.id) ? { ...c, groupId: moved.get(c.id) } : c)),
        );
      });
    },
    voteRetroCard(token, cardId, delta) {
      const { card, email, retro } = cardOf(token, cardId);
      if (retro.phase !== 'vote') throw new Error('A votação não está aberta.');
      const all = cards().filter((c) => c.retroId === retro.id);
      const headId = card.groupId && all.some((c) => c.id === card.groupId) ? card.groupId : card.id;
      const group = all.filter((c) => c.id === headId || c.groupId === headId).sort((a, b) => Number(b.id === headId) - Number(a.id === headId));
      const target = delta > 0 ? group[0]! : group.find((c) => (c.votes[email] ?? 0) > 0);
      if (!target) return board(token, retro.id);
      const mine = (target.votes[email] ?? 0) + delta;
      const used = all.filter((c) => c.id !== target.id).reduce((sum, c) => sum + (c.votes[email] ?? 0), 0);
      if (mine < 0) return board(token, retro.id);
      if (used + mine > retro.votesPerPerson) throw new Error(`Você já usou seus ${retro.votesPerPerson} votos.`);
      return mutate(token, retro.id, () => save(KEYS.cards, cards().map((c) => (c.id === target.id ? { ...c, votes: { ...c.votes, [email]: mine } } : c))));
    },
    saveRetroAction(token, retroId, actionId, input) {
      const { retro, email } = find(token, retroId);
      if (retro.phase === 'write' || retro.phase === 'vote') throw new Error('As ações entram na etapa "Discutir".');
      if (!input.text.trim()) throw new Error('A ação não pode ficar vazio(a).');
      const data = { ...input, text: input.text.trim() };
      const doneAt = (a?: StoredAction) => (!input.done ? '' : a?.done && a.doneAt ? a.doneAt : now());
      const result = mutate(token, retroId, () =>
        save(
          KEYS.actions,
          actionId
            ? actions().map((a) => (a.id === actionId ? { ...a, ...data, doneAt: doneAt(a) } : a))
            : [...actions(), { id: crypto.randomUUID(), retroId, createdBy: email, createdAt: now(), ...data, doneAt: doneAt() }],
        ),
      );
      bumpNewer(retro);
      return result;
    },
    deleteRetroAction(token, actionId) {
      const action = actions().find((a) => a.id === actionId);
      if (!action) throw new Error('Ação não encontrada.');
      const { email, facilitates } = find(token, action.retroId);
      if (!facilitates && action.createdBy !== email) throw new Error('Só quem criou a ação (ou quem conduz) pode excluí-la.');
      return mutate(token, action.retroId, () => save(KEYS.actions, actions().filter((a) => a.id !== actionId)));
    },
    groupRetroCard(token, cardId, targetId) {
      const { card, retro } = cardOf(token, cardId);
      if (retro.phase === 'done') throw new Error('Esta retrospectiva já foi concluída.');
      if (retro.phase === 'write' && retro.hidden) throw new Error('Dá para agrupar depois que os cartões aparecerem (na votação).');
      const all = cards().filter((c) => c.retroId === retro.id);
      let head: string | null = null;
      if (targetId) {
        const target = all.find((c) => c.id === targetId);
        if (!target) throw new Error('Cartão não encontrado.');
        if (target.columnId !== card.columnId) throw new Error('Só dá para agrupar cartões da mesma coluna.');
        head = target.groupId && all.some((c) => c.id === target.groupId) ? target.groupId : target.id;
        if (head === cardId) return board(token, retro.id);
      }
      return mutate(token, retro.id, () =>
        save(KEYS.cards, cards().map((c) => (c.id === cardId || c.groupId === cardId ? { ...c, groupId: head } : c))),
      );
    },
    listRetroActions(token, orgId) {
      requireApp(token, orgId);
      const ids = new Set(retros().filter((r) => r.orgId === orgId).map((r) => r.id));
      return actions()
        .filter((a) => ids.has(a.retroId))
        .map(itemOf)
        .sort(actionOrder);
    },
    setRetroActionDone(token, actionId, done) {
      const action = actions().find((a) => a.id === actionId);
      if (!action) throw new Error('Ação não encontrada.');
      const { retro } = find(token, action.retroId);
      const updated = { ...action, done, doneAt: !done ? '' : action.done && action.doneAt ? action.doneAt : now() };
      save(KEYS.actions, actions().map((a) => (a.id === actionId ? updated : a)));
      bump(retro.id);
      bumpNewer(retro);
      return itemOf(updated);
    },
  };
}
