import { FLOW_FINISH_ACTIONS, type FlowAudience, type FlowChannelInput, type FlowFinishAction, type FlowInput, type FlowLeadState, type FlowSchedule, type FlowStep, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as flow from '../flow/service';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const id = (value: unknown, message = 'Fluxo não encontrado.') => requireString(value, message, 120);
const str = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const strings = (value: unknown, max: number, each: number) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) throw new PublicError('Requisição inválida.');
  return value.map((v) => str(v, each));
};
const STATES: FlowLeadState[] = ['QUEUED', 'ACTIVE', 'REPLIED', 'FINISHED', 'FAILED', 'OPTED_OUT', 'REMOVED'];

function parseFlow(value: unknown): FlowInput {
  const d = requireObject(value);
  if (!Array.isArray(d.steps) || d.steps.length > 20) throw new PublicError('Requisição inválida.');
  const steps: FlowStep[] = d.steps.map((s) => {
    const o = requireObject(s);
    return { id: str(o.id, 40), waitDays: Number(o.waitDays) || 0, variants: strings(o.variants, 10, 5000), subject: str(o.subject, 500) };
  });
  const sc = requireObject(d.schedule ?? {});
  const schedule = {
    newPerDay: Number(sc.newPerDay),
    intervalMinutes: Number(sc.intervalMinutes),
    days: Array.isArray(sc.days) ? sc.days.slice(0, 7).map(Number) : [],
    startHour: Number(sc.startHour),
    endHour: Number(sc.endHour),
    finishAfterDays: Number(sc.finishAfterDays),
    saveToPhone: sc.saveToPhone !== false,
    waLabels: sc.waLabels !== false,
    humanRoutine: sc.humanRoutine !== false,
  } as FlowSchedule;
  const crm = requireObject(d.crm ?? {});
  return {
    id: d.id ? str(d.id, 100) : null,
    name: str(d.name, 500),
    channelId: str(d.channelId, 100),
    steps,
    schedule,
    notify: strings(d.notify, 20, 254),
    crm: { saveContacts: crm.saveContacts !== false, replyStageId: crm.replyStageId ? str(crm.replyStageId, 100) : null, finishAction: FLOW_FINISH_ACTIONS.includes(crm.finishAction as FlowFinishAction) ? (crm.finishAction as FlowFinishAction) : crm.finishLost === true ? 'LOST' : 'SLEEPING' },
  };
}

function parseAudience(value: unknown): FlowAudience {
  const d = requireObject(value);
  if (d.kind === 'LIST') return { kind: 'LIST', text: str(d.text, 600_000) };
  if (d.kind === 'CONTACT') return { kind: 'CONTACT', tagIds: strings(d.tagIds, 100, 100) };
  if (d.kind === 'CRM') return { kind: 'CRM', stageIds: strings(d.stageIds, 100, 100), tagIds: strings(d.tagIds, 100, 100) };
  throw new PublicError('Origem inválida.');
}

function parseChannel(value: unknown): FlowChannelInput {
  const d = requireObject(value);
  return {
    id: d.id ? str(d.id, 100) : null,
    kind: d.kind === 'EMAIL' ? 'EMAIL' : 'WHATSAPP_UAZAPI',
    name: str(d.name, 200),
    serverUrl: str(d.serverUrl, 300),
    token: str(d.token, 300),
    senderName: d.senderName ? str(d.senderName, 200) : '',
    replyTo: d.replyTo ? str(d.replyTo, 300) : '',
    signature: d.signature ? str(d.signature, 2000) : '',
    layout: d.layout === 'BRAND' ? 'BRAND' : 'SIMPLE',
    color: d.color ? str(d.color, 20) : '',
    logo: d.logo ? str(d.logo, 80_000) : '',
    footer: d.footer ? str(d.footer, 2000) : '',
    signatureImage: d.signatureImage ? str(d.signatureImage, 400_000) : '',
    dailyLimit: d.dailyLimit === undefined || d.dailyLimit === null ? undefined : Number(d.dailyLimit),
  };
}

type FlowApi =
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
  | 'getFlowActivity';

/** App Flow. */
export const flowApi: Pick<ServerImpl, FlowApi> = {
  getFlowHome: expose('getFlowHome', async (token, org) => flow.getFlowHome(await requireSession(token), orgId(org))),
  getFlow: expose('getFlow', async (token, fid) => flow.getFlow(await requireSession(token), id(fid))),
  saveFlow: expose('saveFlow', async (token, org, input) => flow.saveFlow(await requireSession(token), orgId(org), parseFlow(input))),
  deleteFlow: expose('deleteFlow', async (token, fid) => flow.deleteFlow(await requireSession(token), id(fid))),
  setFlowStatus: expose('setFlowStatus', async (token, fid, status) => {
    if (status !== 'RUNNING' && status !== 'PAUSED') throw new PublicError('Requisição inválida.');
    return flow.setFlowStatus(await requireSession(token), id(fid), status);
  }),
  sendFlowTest: expose('sendFlowTest', async (token, fid, to) => flow.sendFlowTest(await requireSession(token), id(fid), str(to, 254))),
  listFlowLeads: expose('listFlowLeads', async (token, fid, state) => {
    if (state !== null && state !== undefined && !STATES.includes(state as FlowLeadState)) throw new PublicError('Requisição inválida.');
    return flow.listFlowLeads(await requireSession(token), id(fid), (state as FlowLeadState) ?? null);
  }),
  getFlowSources: expose('getFlowSources', async (token, org) => flow.getFlowSources(await requireSession(token), orgId(org))),
  addFlowLeads: expose('addFlowLeads', async (token, fid, audience) => flow.addFlowLeads(await requireSession(token), id(fid), parseAudience(audience))),
  removeFlowLead: expose('removeFlowLead', async (token, lid) => flow.removeFlowLead(await requireSession(token), id(lid, 'Pessoa não encontrada.'))),
  saveFlowChannel: expose('saveFlowChannel', async (token, org, input) => flow.saveFlowChannel(await requireSession(token), orgId(org), parseChannel(input))),
  checkFlowChannel: expose('checkFlowChannel', async (token, cid) => flow.checkFlowChannel(await requireSession(token), id(cid, 'Canal não encontrado.'))),
  deleteFlowChannel: expose('deleteFlowChannel', async (token, cid) => flow.deleteFlowChannel(await requireSession(token), id(cid, 'Canal não encontrado.'))),
  listFlowBlocks: expose('listFlowBlocks', async (token, org) => flow.listFlowBlocks(await requireSession(token), orgId(org))),
  getFlowActivity: expose('getFlowActivity', async (token, org, ref) => {
    const r = requireObject(ref);
    return flow.getFlowActivity(await requireSession(token), orgId(org), { contactId: r.contactId ? str(r.contactId, 100) : undefined, dealId: r.dealId ? str(r.dealId, 100) : undefined });
  }),
  removeFlowBlock: expose('removeFlowBlock', async (token, org, bid) => flow.removeFlowBlock(await requireSession(token), orgId(org), id(bid, 'Registro não encontrado.'))),
};
