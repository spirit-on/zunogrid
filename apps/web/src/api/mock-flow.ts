import {
  FLOW_DEFAULT_CRM,
  FLOW_DEFAULT_SCHEDULE,
  isFlowEmail,
  normalizePhone,
  parseFlowList,
  renderFlowText,
  type FlowBlock,
  type FlowChannel,
  type FlowDefinition,
  type FlowLead,
  type FlowLeadState,
  type FlowStats,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/**
 * Flow no servidor falso (localStorage). Não manda nada: iniciar um fluxo "envia" na hora a 1ª mensagem às pessoas
 * novas do dia (para ver a tela andando), e o canal de WhatsApp aparece sempre conectado.
 */
const KEY = 'smarthub.mock.flow';
interface State {
  channels: (FlowChannel & { orgId: string })[];
  flows: (Omit<FlowDefinition, 'stats' | 'canEdit' | 'ownerName' | 'channelKind' | 'channelName' | 'steps'> & { orgId: string })[];
  leads: (FlowLead & { flowId: string })[];
  blocks: (FlowBlock & { orgId: string })[];
}

type FlowMock = Pick<
  ServerApi,
  | 'getFlowHome'
  | 'getFlow'
  | 'saveFlow'
  | 'deleteFlow'
  | 'setFlowStatus'
  | 'sendFlowTest'
  | 'listFlowLeads'
  | 'getFlowSources'
  | 'addFlowLeads'
  | 'removeFlowLead'
  | 'saveFlowChannel'
  | 'checkFlowChannel'
  | 'deleteFlowChannel'
  | 'listFlowBlocks'
  | 'removeFlowBlock'
  | 'getFlowActivity'
>;

/** `server`: o resto do servidor falso (Contatos e CRM, para o público). */
export function createFlowMock(ctx: MockContext, server: () => Pick<ServerApi, 'listContacts' | 'listContactTags' | 'getCrmBoard' | 'getContact'>): FlowMock {
  const load = () => ctx.load<State>(KEY, { channels: [], flows: [], leads: [], blocks: [] });
  const save = (s: State) => ctx.save(KEY, s);
  const access = (token: string, orgId: string) => {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('flow')) throw new Error('Organização não encontrada.');
    return { me: session.user.email.toLowerCase(), role: org.appRoles.flow, name: session.user.name };
  };
  const stats = (s: State, flowId: string): FlowStats => {
    const out = { QUEUED: 0, ACTIVE: 0, REPLIED: 0, FINISHED: 0, FAILED: 0, OPTED_OUT: 0, REMOVED: 0, sentToday: 0 } as FlowStats;
    for (const l of s.leads.filter((x) => x.flowId === flowId)) {
      out[l.state]++;
      if (l.lastSentAt?.slice(0, 10) === new Date().toISOString().slice(0, 10)) out.sentToday++;
    }
    return out;
  };
  const view = (s: State, f: State['flows'][number], me: string, role: string): FlowDefinition => {
    const channel = s.channels.find((c) => c.id === f.channelId);
    const { orgId: _o, ...rest } = f;
    return { ...rest, channelKind: channel?.kind ?? null, channelName: channel?.name ?? '', ownerName: ctx.nameFromEmail(f.owner), stats: stats(s, f.id), steps: f.stepsList.length, canEdit: role === 'ADMIN' || (role === 'EDITOR' && f.owner === me) };
  };
  const findFlow = (token: string, id: string) => {
    const s = load();
    const f = s.flows.find((x) => x.id === id);
    if (!f) throw new Error('Fluxo não encontrado.');
    return { s, f, ...access(token, f.orgId) };
  };
  const requireEdit = (f: State['flows'][number], me: string, role: string) => {
    if (!(role === 'ADMIN' || (role === 'EDITOR' && f.owner === me))) throw new Error('Só quem criou o fluxo (ou o Administrador do Flow) mexe nele.');
  };
  const strip = <T extends { orgId?: string; flowId?: string }>(x: T) => {
    const { orgId: _o, flowId: _f, ...rest } = x;
    return rest;
  };

  return {
    getFlowHome(token, orgId) {
      const { me, role } = access(token, orgId);
      const s = load();
      return {
        flows: s.flows.filter((f) => f.orgId === orgId).map((f) => view(s, f, me, role)),
        channels: s.channels.filter((c) => c.orgId === orgId).map(strip) as FlowChannel[],
        canCreate: role !== 'VIEWER',
        canManageChannels: role === 'ADMIN',
        people: [...new Set([me, ...ctx.memberEmails(orgId)])].map((email) => ({ email, name: ctx.nameFromEmail(email) })),
      };
    },
    getFlow(token, id) {
      const { s, f, me, role } = findFlow(token, id);
      return view(s, f, me, role);
    },
    saveFlow(token, orgId, input) {
      const { me, role } = access(token, orgId);
      if (role === 'VIEWER') throw new Error('Você não tem permissão para fazer isso.');
      if (!input.name.trim()) throw new Error('Dê um nome ao fluxo.');
      if (!input.channelId) throw new Error('Escolha o canal do fluxo.');
      if (!input.steps.length || input.steps.some((st) => !st.variants.some((v) => v.trim()))) throw new Error('Escreva o texto de todas as mensagens.');
      const s = load();
      const current = input.id ? s.flows.find((f) => f.id === input.id) : undefined;
      if (current) requireEdit(current, me, role);
      const f: State['flows'][number] = {
        id: current?.id ?? crypto.randomUUID(),
        orgId,
        name: input.name.trim(),
        channelId: input.channelId,
        status: current?.status ?? 'DRAFT',
        notice: '',
        owner: current?.owner ?? me,
        createdAt: current?.createdAt ?? new Date().toISOString(),
        stepsList: input.steps.map((st, i) => ({ ...st, id: st.id || crypto.randomUUID(), waitDays: i ? st.waitDays : 0, variants: st.variants.filter((v) => v.trim()) })),
        schedule: { ...FLOW_DEFAULT_SCHEDULE, ...input.schedule },
        notify: input.notify,
        crm: { ...FLOW_DEFAULT_CRM, ...input.crm },
      };
      s.flows = [...s.flows.filter((x) => x.id !== f.id), f];
      save(s);
      return view(s, f, me, role);
    },
    deleteFlow(token, id) {
      const { s, f, me, role } = findFlow(token, id);
      requireEdit(f, me, role);
      s.flows = s.flows.filter((x) => x.id !== id);
      s.leads = s.leads.filter((l) => l.flowId !== id);
      save(s);
    },
    setFlowStatus(token, id, status) {
      const { s, f, me, role } = findFlow(token, id);
      requireEdit(f, me, role);
      const leads = s.leads.filter((l) => l.flowId === id);
      if (status === 'RUNNING' && !leads.some((l) => l.state === 'QUEUED' || l.state === 'ACTIVE')) throw new Error('Adicione pessoas ao fluxo (aba Público) antes de iniciar.');
      f.status = status;
      f.notice = '';
      if (status === 'RUNNING') {
        // Simulação: a 1ª mensagem "sai" para as pessoas novas do dia.
        const now = new Date().toISOString();
        for (const l of leads.filter((x) => x.state === 'QUEUED').slice(0, f.schedule.newPerDay)) {
          const text = renderFlowText(f.stepsList[0]!.variants[0]!, { name: l.name, company: l.company });
          Object.assign(l, { state: 'ACTIVE', sent: 1, lastSentAt: now, nextAt: new Date(Date.now() + (f.stepsList[1]?.waitDays ?? f.schedule.finishAfterDays) * 86_400_000).toISOString(), history: [...l.history, { at: now, kind: 'SENT', text: `${text} (simulado)` }] });
        }
      }
      save(s);
      return view(s, f, me, role);
    },
    sendFlowTest(token, id) {
      findFlow(token, id);
      throw new Error('Modo de demonstração (pnpm dev): nada é enviado de verdade. Para testar com a uazapi, publique as Functions e rode o front com VITE_FIREBASE=1 pnpm dev.');
    },
    listFlowLeads(token, id, state) {
      const { s } = findFlow(token, id);
      return s.leads.filter((l) => l.flowId === id && (!state || l.state === state)).map(strip) as FlowLead[];
    },
    getFlowSources(token, orgId) {
      access(token, orgId);
      const attempt = <T,>(fn: () => T): T | null => {
        try {
          return fn();
        } catch {
          return null;
        }
      };
      const tags = attempt(() => server().listContactTags(token, orgId));
      const board = attempt(() => server().getCrmBoard(token, orgId));
      return {
        contactTags: tags?.map((t) => ({ id: t.id, name: t.name })) ?? null,
        crmStages: board?.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind })) ?? null,
        crmTags: board?.tags.map((t) => ({ id: t.id, name: t.name })) ?? null,
      };
    },
    addFlowLeads(token, id, audience) {
      const { s, f, me, role } = findFlow(token, id);
      requireEdit(f, me, role);
      const email = s.channels.find((c) => c.id === f.channelId)?.kind === 'EMAIL';
      type Person = { name: string; phone: string; email: string; company: string; source: 'LIST' | 'CONTACT' | 'CRM'; sourceId: string; contactId?: string; dealId?: string };
      let people: Person[];
      if (audience.kind === 'LIST') people = parseFlowList(audience.text).map((p) => ({ ...p, source: 'LIST', sourceId: '' }));
      else if (audience.kind === 'CONTACT') {
        if (!audience.tagIds.length) throw new Error('Escolha pelo menos um marcador.');
        people = server()
          .listContacts(token, f.orgId)
          .filter((c) => c.tagIds.some((t) => audience.tagIds.includes(t)))
          .map((c) => ({ name: c.name, phone: c.phone, email: c.email, company: c.kind === 'COMPANY' ? c.name : (c.companyName ?? ''), source: 'CONTACT', sourceId: c.id, contactId: c.id }));
      } else {
        const board = server().getCrmBoard(token, f.orgId);
        people = board.deals
          .filter((d) => (!audience.stageIds.length || audience.stageIds.includes(d.stageId)) && (!audience.tagIds.length || d.tagIds.some((t) => audience.tagIds.includes(t))) && d.contactId)
          .map((d) => {
            const c = server().getContact(token, d.contactId!);
            return { name: c.name, phone: c.phone, email: c.email, company: c.kind === 'COMPANY' ? c.name : (c.companyName ?? ''), source: 'CRM', sourceId: d.id, contactId: c.id, dealId: d.id };
          });
      }
      const result = { added: 0, duplicated: 0, invalid: 0, blocked: 0 };
      const seen = new Set(s.leads.filter((l) => l.flowId === id).map((l) => (email ? l.email : l.phone)));
      const blocks = new Set(s.blocks.filter((b) => b.orgId === f.orgId).map((b) => b.contact));
      for (const p of people) {
        const contact = email ? (isFlowEmail(p.email) ? p.email : '') : (normalizePhone(p.phone) ?? '');
        if (!contact) result.invalid++;
        else if (seen.has(contact)) result.duplicated++;
        else if (blocks.has(contact)) result.blocked++;
        else {
          seen.add(contact);
          result.added++;
          s.leads.push({ id: crypto.randomUUID(), flowId: id, name: p.name, phone: email ? '' : contact, email: email ? contact : p.email, company: p.company, state: 'QUEUED' as FlowLeadState, sent: 0, nextAt: null, lastSentAt: null, repliedAt: null, reply: '', error: '', source: p.source, sourceId: p.sourceId, contactId: p.contactId ?? '', dealId: p.dealId ?? '', history: [] });
        }
      }
      save(s);
      return result;
    },
    removeFlowLead(token, leadId) {
      const s = load();
      const lead = s.leads.find((l) => l.id === leadId);
      if (!lead) throw new Error('Pessoa não encontrada.');
      findFlow(token, lead.flowId);
      lead.state = 'REMOVED';
      save(s);
    },
    saveFlowChannel(token, orgId, input) {
      const { role, me } = access(token, orgId);
      if (role !== 'ADMIN') throw new Error('Só o Administrador do Flow conecta canais.');
      if (!input.name.trim()) throw new Error('Dê um nome ao canal.');
      if (input.kind === 'WHATSAPP_UAZAPI' && !/^https:\/\//.test(input.serverUrl)) throw new Error('Endereço do servidor inválido: use o https da sua uazapi.');
      const s = load();
      const current = input.id ? s.channels.find((c) => c.id === input.id) : undefined;
      const c: State['channels'][number] = {
        id: current?.id ?? crypto.randomUUID(),
        orgId,
        kind: input.kind,
        name: input.name.trim(),
        serverUrl: input.kind === 'EMAIL' ? '' : input.serverUrl.replace(/\/+$/, ''),
        tokenHint: input.token ? `…${input.token.slice(-4)}` : (current?.tokenHint ?? ''),
        status: 'CONNECTED',
        phone: input.kind === 'EMAIL' ? '' : '5511900000000',
        profileName: input.kind === 'EMAIL' ? '' : ctx.nameFromEmail(me),
        checkedAt: new Date().toISOString(),
        webhook: input.kind !== 'EMAIL',
        createdAt: current?.createdAt ?? new Date().toISOString(),
        senderName: input.kind === 'EMAIL' ? (input.senderName ?? '').trim() : '',
        replyTo: input.kind === 'EMAIL' ? (input.replyTo ?? '').trim().toLowerCase() : '',
        signature: input.kind === 'EMAIL' ? (input.signature ?? '').trim() : '',
        layout: input.kind === 'EMAIL' && input.layout === 'BRAND' ? 'BRAND' : 'SIMPLE',
        color: input.color || '#6a2bbd',
        dailyLimit: input.dailyLimit ?? current?.dailyLimit ?? 25,
        sentToday: current?.sentToday ?? 0,
        logo: input.kind === 'EMAIL' ? (input.logo ?? '') : '',
        footer: input.kind === 'EMAIL' ? (input.footer ?? '').trim() : '',
        signatureImage: input.kind === 'EMAIL' ? (input.signatureImage ?? '') : '',
      };
      s.channels = [...s.channels.filter((x) => x.id !== c.id), c];
      save(s);
      return strip(c) as FlowChannel;
    },
    checkFlowChannel(token, id) {
      const s = load();
      const c = s.channels.find((x) => x.id === id);
      if (!c) throw new Error('Canal não encontrado.');
      access(token, c.orgId);
      c.checkedAt = new Date().toISOString();
      save(s);
      return strip(c) as FlowChannel;
    },
    deleteFlowChannel(token, id) {
      const s = load();
      const c = s.channels.find((x) => x.id === id);
      if (!c) throw new Error('Canal não encontrado.');
      access(token, c.orgId);
      if (s.flows.some((f) => f.channelId === id && f.status !== 'FINISHED')) throw new Error('O canal está em uso num fluxo.');
      s.channels = s.channels.filter((x) => x.id !== id);
      save(s);
    },
    getFlowActivity(token, orgId, ref) {
      try {
        access(token, orgId);
      } catch {
        return [];
      }
      const s = load();
      return s.leads
        .filter((l) => (ref.dealId ? l.dealId === ref.dealId : !!ref.contactId && l.contactId === ref.contactId) && l.state !== 'REMOVED')
        .map((l) => ({ flowId: l.flowId, flowName: s.flows.find((f) => f.id === l.flowId)?.name ?? '', leadId: l.id, state: l.state, sent: l.sent, lastSentAt: l.lastSentAt, reply: l.reply, repliedAt: l.repliedAt }))
        .filter((a) => a.flowName);
    },
    listFlowBlocks(token, orgId) {
      access(token, orgId);
      return load().blocks.filter((b) => b.orgId === orgId).map(strip) as FlowBlock[];
    },
    removeFlowBlock(token, orgId, blockId) {
      access(token, orgId);
      const s = load();
      s.blocks = s.blocks.filter((b) => b.id !== blockId);
      save(s);
    },
  };
}
