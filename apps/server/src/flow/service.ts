import { createHash, randomBytes } from 'node:crypto';
import {
  FLOW_DEFAULT_CRM,
  FLOW_DEFAULT_SCHEDULE,
  FLOW_RESULT_TAGS,
  flowContactTag,
  type FlowActivity,
  type FlowCrmSettings,
  FLOW_EMAIL_DEFAULT_COLOR,
  FLOW_WA_LABELS,
  FLOW_CHANNEL_DAILY,
  inHumanRoutine,
  FLOW_EMAIL_FOOTER_MAX,
  FLOW_EMAIL_LIMITS,
  FLOW_EMAIL_LOGO_MAX_CHARS,
  FLOW_EMAIL_SIGNATURE_IMAGE_MAX_CHARS,
  flowEmailHtml,
  flowEmailText,
  isSafeColor,
  FLOW_LIMITS,
  FLOW_OPT_OUT,
  brazilClock,
  inFlowWindow,
  isFlowEmail,
  normalizePhone,
  parseFlowList,
  renderFlowText,
  type AuthSession,
  type FlowAudience,
  type FlowBlock,
  type FlowChannel,
  type FlowChannelInput,
  type FlowDefinition,
  type FlowImportResult,
  type FlowInput,
  type FlowLead,
  type FlowLeadHistory,
  type FlowLeadState,
  type FlowSchedule,
  type FlowSources,
  type FlowStats,
  type FlowStep,
  type FlowSummary,
} from '@smarthub/shared';
import {
  crmDeals,
  crmTags,
  findContactById,
  flowBlocks,
  flowChannels,
  flowLeads,
  flows,
  listContactRows,
  listRunningFlows,
  listContactTagRows,
  type FlowChannelRow,
  type FlowLeadRow,
  type FlowRow,
} from '../db';
import { hmacHex, safeEqual } from '../lib/crypto';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { getAuthSecret } from '../lib/secret';
import { appUrl, sendEmail } from '../mail';
import { notify } from '../notifications/service';
import { activeMemberNames, enabledApps, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';
import { findOrgById } from '../db';
import { ProviderError, cleanServerUrl, uazapi, type WhatsAppProvider } from './uazapi';
import { automationCreateDeal, automationMoveDeal, automationStages } from '../crm/service';
import { automationTagContact, automationUpsertContacts } from '../contacts/service';

const APP = 'flow';
const NOT_FOUND = 'Fluxo não encontrado.';
const now = () => new Date().toISOString();
const LEAD_STATES: FlowLeadState[] = ['QUEUED', 'ACTIVE', 'REPLIED', 'FINISHED', 'FAILED', 'OPTED_OUT', 'REMOVED'];

interface Ctx extends AppAccess {
  email: string;
  orgId: string;
}

async function context(session: AuthSession, orgId: string): Promise<Ctx> {
  const access = await requireOrgApp(session, orgId, APP);
  return { ...access, email: session.user.email.toLowerCase(), orgId };
}

const json = <T>(text: string, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

const leadId = (flowId: string, n: number) => `${flowId}_${String(n).padStart(6, '0')}`;
/** Chave do "Não contatar": telefone só dígitos ou e-mail minúsculo. */
const blockKey = (orgId: string, contact: string) => `${orgId}_${contact.replace(/[^a-z0-9@._+-]/gi, '_')}`;

/* ------------------------------------------------------------------------------------------------- canais */

function toChannel(row: FlowChannelRow): FlowChannel {
  const d = row.data;
  return {
    id: d.id,
    kind: d.tipo === 'EMAIL' ? 'EMAIL' : 'WHATSAPP_UAZAPI',
    name: d.nome,
    serverUrl: d.servidor,
    tokenHint: d.token ? `…${d.token.slice(-4)}` : '',
    status: d.status === 'CONNECTED' ? 'CONNECTED' : d.status === 'DISCONNECTED' ? 'DISCONNECTED' : 'UNKNOWN',
    phone: d.telefone,
    profileName: d.perfil,
    checkedAt: d.verificado_em || null,
    webhook: d.webhook === 'SIM',
    createdAt: d.criado_em,
    senderName: d.remetente ?? '',
    replyTo: d.responder_para ?? '',
    signature: d.assinatura ?? '',
    layout: d.layout === 'BRAND' ? 'BRAND' : 'SIMPLE',
    color: isSafeColor(d.cor ?? '') ? d.cor : FLOW_EMAIL_DEFAULT_COLOR,
    logo: d.logo ?? '',
    footer: d.rodape ?? '',
    signatureImage: d.assinatura_img ?? '',
    dailyLimit: channelDailyLimit(row),
    sentToday: d.dia === brazilClock().date ? Number(d.enviados_dia) || 0 : 0,
  };
}

const channelDailyLimit = (row: FlowChannelRow) => Number(row.data.limite_dia) || FLOW_CHANNEL_DAILY.default;

export type EmailImage = 'logo' | 'assinatura';
const imageOf = (row: FlowChannelRow, which: EmailImage) => (which === 'logo' ? row.data.logo : row.data.assinatura_img) ?? '';

/** Endereço público de uma imagem do e-mail (o Gmail não mostra data URL); a versão no fim troca quando a imagem muda. */
const emailImageUrl = (row: FlowChannelRow, which: EmailImage) => {
  const data = imageOf(row, which);
  return data ? `${appUrl()}/hook/${which}/${row.data.id}/${createHash('sha256').update(data).digest('hex').slice(0, 10)}` : '';
};

/** Para a Function `flowHook`: logo ou imagem da assinatura do canal (públicas; o id do canal é aleatório e nada aqui é segredo). */
export async function flowEmailImage(channelId: string, which: EmailImage): Promise<{ type: string; data: Buffer } | null> {
  const row = /^[\w-]{8,64}$/.test(channelId) ? await flowChannels.byId(channelId) : null;
  const m = row ? imageOf(row, which).match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/) : null;
  return m ? { type: m[1]!, data: Buffer.from(m[2]!, 'base64') } : null;
}

const providerOf = (row: FlowChannelRow): WhatsAppProvider => uazapi(row.data.servidor, row.data.token);
const webhookUrl = (row: FlowChannelRow) => `${appUrl()}/hook/flow/${row.data.id}/${row.data.segredo}`;

async function requireChannel(session: AuthSession, channelId: string): Promise<{ row: FlowChannelRow; ctx: Ctx }> {
  const row = await flowChannels.byId(channelId);
  if (!row) throw new PublicError('Canal não encontrado.');
  const ctx = await context(session, row.data.org_id);
  return { row, ctx };
}

/** Confere a conexão e (WhatsApp) aponta o webhook da instância para cá. */
async function refreshChannel(row: FlowChannelRow): Promise<FlowChannelRow> {
  if (row.data.tipo === 'EMAIL') {
    await flowChannels.update(row, { status: 'CONNECTED', verificado_em: now(), webhook: '' });
    return (await flowChannels.byId(row.data.id))!;
  }
  const provider = providerOf(row);
  let patch: Partial<Record<string, string>>;
  try {
    const status = await provider.status();
    patch = { status: status.connected ? 'CONNECTED' : 'DISCONNECTED', telefone: status.phone, perfil: status.profileName, verificado_em: now() };
    if (status.connected) {
      await provider.setWebhook(webhookUrl(row));
      patch.webhook = 'SIM';
    }
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    patch = { status: 'DISCONNECTED', verificado_em: now() };
    await flowChannels.update(row, patch);
    throw new PublicError(error.message);
  }
  await flowChannels.update(row, patch);
  return (await flowChannels.byId(row.data.id))!;
}

export async function saveFlowChannel(session: AuthSession, orgId: string, input: FlowChannelInput): Promise<FlowChannel> {
  const ctx = await context(session, orgId);
  requireAppRole(ctx, 'ADMIN', 'Só o Administrador do Flow conecta canais.');
  const name = String(input.name ?? '').trim().slice(0, 60);
  if (!name) throw new PublicError('Dê um nome ao canal.');
  const kind = input.kind === 'EMAIL' ? 'EMAIL' : 'WHATSAPP_UAZAPI';
  const current = input.id ? await flowChannels.byId(input.id) : null;
  if (input.id && (!current || current.data.org_id !== orgId)) throw new PublicError('Canal não encontrado.');
  let server = '';
  let token = current?.data.token ?? '';
  if (kind === 'WHATSAPP_UAZAPI') {
    server = cleanServerUrl(input.serverUrl) ?? '';
    if (!server) throw new PublicError('Endereço do servidor inválido: use o https da sua uazapi (ex.: https://minhaempresa.uazapi.com).');
    const typed = String(input.token ?? '').trim();
    if (typed) {
      if (!/^[\w-]{8,200}$/.test(typed)) throw new PublicError('Token inválido.');
      token = typed;
    }
    if (!token) throw new PublicError('Informe o token da instância.');
  }
  // E-mail: remetente com o nome da marca, respostas para onde a org quiser e a assinatura.
  const senderName = kind === 'EMAIL' ? String(input.senderName ?? '').replace(/["<>\r\n]/g, '').trim().slice(0, FLOW_EMAIL_LIMITS.senderName) : '';
  const replyTo = kind === 'EMAIL' ? String(input.replyTo ?? '').trim().toLowerCase() : '';
  if (replyTo && !isFlowEmail(replyTo)) throw new PublicError('"Responder para" precisa ser um e-mail válido.');
  const signature = kind === 'EMAIL' ? String(input.signature ?? '').replace(/\r/g, '').trim() : '';
  if (signature.length > FLOW_EMAIL_LIMITS.signature) throw new PublicError(`A assinatura pode ter até ${FLOW_EMAIL_LIMITS.signature} caracteres.`);
  const layout = kind === 'EMAIL' && input.layout === 'BRAND' ? 'BRAND' : 'SIMPLE';
  const color = kind === 'EMAIL' && isSafeColor(String(input.color ?? '')) ? String(input.color).toLowerCase() : FLOW_EMAIL_DEFAULT_COLOR;
  const logo = kind === 'EMAIL' ? String(input.logo ?? '') : '';
  if (logo && (logo.length > FLOW_EMAIL_LOGO_MAX_CHARS || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo))) throw new PublicError('Logo inválido: use PNG ou JPEG (a tela já reduz a imagem).');
  const footer = kind === 'EMAIL' ? String(input.footer ?? '').replace(/\r/g, '').trim() : '';
  if (footer.length > FLOW_EMAIL_FOOTER_MAX) throw new PublicError(`O rodapé pode ter até ${FLOW_EMAIL_FOOTER_MAX} caracteres.`);
  const signatureImage = kind === 'EMAIL' ? String(input.signatureImage ?? '') : '';
  if (signatureImage && (signatureImage.length > FLOW_EMAIL_SIGNATURE_IMAGE_MAX_CHARS || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signatureImage)))
    throw new PublicError('Imagem da assinatura inválida: use PNG ou JPEG (a tela já reduz a imagem).');
  const dailyRaw = input.dailyLimit === undefined ? (current ? channelDailyLimit(current) : FLOW_CHANNEL_DAILY.default) : Math.round(Number(input.dailyLimit));
  if (kind === 'WHATSAPP_UAZAPI' && (!Number.isFinite(dailyRaw) || dailyRaw < 1 || dailyRaw > FLOW_CHANNEL_DAILY.max))
    throw new PublicError(`Limite por dia do número: de 1 a ${FLOW_CHANNEL_DAILY.max} mensagens.`);
  const mail = { limite_dia: kind === 'WHATSAPP_UAZAPI' ? String(dailyRaw) : '', remetente: senderName, responder_para: replyTo, assinatura: signature, layout, cor: color, logo, rodape: footer, assinatura_img: signatureImage };
  const id = current?.data.id ?? uuid();
  const secret = current?.data.segredo || randomBytes(24).toString('hex');
  // WhatsApp: confere a conexão e aponta o webhook ANTES de gravar; se falhar, nada muda (nem é criado).
  const conn = { status: 'CONNECTED', telefone: '', perfil: '', verificado_em: now(), webhook: '' };
  if (kind === 'WHATSAPP_UAZAPI') {
    const provider = uazapi(server, token);
    try {
      const status = await provider.status();
      if (!status.connected) throw new PublicError('O token e o servidor estão certos, mas o WhatsApp dessa instância não está conectado: no painel da uazapi, conecte a instância (QR code) e tente de novo.');
      await provider.setWebhook(`${appUrl()}/hook/flow/${id}/${secret}`);
      Object.assign(conn, { telefone: status.phone, perfil: status.profileName, webhook: 'SIM' });
    } catch (error) {
      if (error instanceof ProviderError) throw new PublicError(error.message);
      throw error;
    }
  }
  if (current) await flowChannels.update(current, { nome: name, servidor: server, token, tipo: kind, segredo: secret, ...conn, ...mail });
  else
    await flowChannels.insert({ id, org_id: orgId, tipo: kind, nome: name, servidor: server, token, segredo: secret, ...conn, ...mail, proximo_envio: '', dia: '', enviados_dia: '', criado_em: now(), criado_por: ctx.email });
  return toChannel((await flowChannels.byId(id))!);
}

export async function checkFlowChannel(session: AuthSession, channelId: string): Promise<FlowChannel> {
  const { row, ctx } = await requireChannel(session, channelId);
  requireAppRole(ctx, 'ADMIN', 'Só o Administrador do Flow mexe nos canais.');
  return toChannel(await refreshChannel(row));
}

export async function deleteFlowChannel(session: AuthSession, channelId: string): Promise<void> {
  const { row, ctx } = await requireChannel(session, channelId);
  requireAppRole(ctx, 'ADMIN', 'Só o Administrador do Flow mexe nos canais.');
  const using = (await flows.listWhere(ctx.orgId, { canal_id: channelId })).filter((f) => f.data.estado !== 'FINISHED');
  if (using.length) throw new PublicError(`O canal está em uso em ${using.length === 1 ? 'um fluxo' : `${using.length} fluxos`} (${using.map((f) => f.data.nome).join(', ')}). Troque o canal ou conclua o fluxo antes.`);
  await flowChannels.remove([row]);
}

/* ------------------------------------------------------------------------------------------------- fluxos */

function crmOf(row: FlowRow): FlowCrmSettings {
  const saved = json<Partial<FlowCrmSettings> & { finishLost?: boolean }>(row.data.crm, {});
  // Fluxos gravados antes de `finishAction` tinham só `finishLost` (ligado = perdida; desligado = não mexe).
  const finishAction = saved.finishAction ?? (saved.finishLost === undefined ? FLOW_DEFAULT_CRM.finishAction : saved.finishLost ? 'LOST' : 'NONE');
  return { saveContacts: saved.saveContacts ?? FLOW_DEFAULT_CRM.saveContacts, replyStageId: saved.replyStageId ?? null, finishAction };
}

/** Apps da org que a automação pode usar agora (instalados; o bloqueio por perfil vale para pessoas, não para o fluxo). */
async function orgApps(orgId: string) {
  const org = await findOrgById(orgId);
  const apps = org ? enabledApps(org) : [];
  return { org, contacts: apps.includes('contatos'), crm: apps.includes('crm') };
}

const scheduleOf = (row: FlowRow): FlowSchedule => ({ ...FLOW_DEFAULT_SCHEDULE, ...json<Partial<FlowSchedule>>(row.data.ritmo, {}) });
const stepsOf = (row: FlowRow): FlowStep[] => json<FlowStep[]>(row.data.etapas, []);

async function statsOf(row: FlowRow): Promise<FlowStats> {
  const counts = await Promise.all(LEAD_STATES.map((estado) => flowLeads.countWhere(row.data.org_id, { fluxo_id: row.data.id, estado })));
  const stats = Object.fromEntries(LEAD_STATES.map((s, i) => [s, counts[i]!])) as FlowStats;
  stats.sentToday = row.data.dia === brazilClock().date ? Number(row.data.enviados_dia) || 0 : 0;
  return stats;
}

function canEdit(row: FlowRow, ctx: Ctx) {
  return ctx.appRole === 'ADMIN' || (ctx.appRole === 'EDITOR' && row.data.dono === ctx.email);
}

async function toSummary(row: FlowRow, ctx: Ctx, channels: Map<string, FlowChannelRow>, names: Map<string, string>): Promise<FlowSummary> {
  const channel = channels.get(row.data.canal_id);
  return {
    id: row.data.id,
    name: row.data.nome,
    channelId: row.data.canal_id,
    channelKind: channel ? toChannel(channel).kind : null,
    channelName: channel?.data.nome ?? '',
    status: (['DRAFT', 'RUNNING', 'PAUSED', 'FINISHED'].includes(row.data.estado) ? row.data.estado : 'DRAFT') as FlowSummary['status'],
    notice: row.data.aviso,
    owner: row.data.dono,
    ownerName: names.get(row.data.dono) ?? row.data.dono,
    stats: await statsOf(row),
    steps: stepsOf(row).length,
    canEdit: canEdit(row, ctx),
    createdAt: row.data.criado_em,
  };
}

async function toDefinition(row: FlowRow, ctx: Ctx): Promise<FlowDefinition> {
  const [channels, names] = await Promise.all([flowChannels.list(ctx.orgId), activeMemberNames(ctx.orgId)]);
  return {
    ...(await toSummary(row, ctx, new Map(channels.map((c) => [c.data.id, c])), names)),
    stepsList: stepsOf(row),
    schedule: scheduleOf(row),
    notify: json<string[]>(row.data.avisar, []),
    crm: crmOf(row),
  };
}

async function requireFlow(session: AuthSession, flowId: string): Promise<{ row: FlowRow; ctx: Ctx }> {
  const row = await flows.byId(flowId);
  if (!row) throw new PublicError(NOT_FOUND);
  const ctx = await context(session, row.data.org_id);
  return { row, ctx };
}

function requireEdit(row: FlowRow, ctx: Ctx) {
  if (!canEdit(row, ctx)) throw new PublicError('Só quem criou o fluxo (ou o Administrador do Flow) mexe nele.');
}

export async function getFlowHome(session: AuthSession, orgId: string) {
  const ctx = await context(session, orgId);
  const [rows, channels, names] = await Promise.all([flows.list(orgId), flowChannels.list(orgId), activeMemberNames(orgId)]);
  const byId = new Map(channels.map((c) => [c.data.id, c]));
  const summaries = await Promise.all(rows.map((r) => toSummary(r, ctx, byId, names)));
  return {
    flows: summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    channels: channels.map(toChannel).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    canCreate: ctx.appRole !== 'VIEWER',
    canManageChannels: ctx.appRole === 'ADMIN',
    people: [...names].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  };
}

export async function getFlow(session: AuthSession, flowId: string): Promise<FlowDefinition> {
  const { row, ctx } = await requireFlow(session, flowId);
  return toDefinition(row, ctx);
}

function cleanSteps(steps: FlowStep[], email: boolean): FlowStep[] {
  if (!Array.isArray(steps) || !steps.length) throw new PublicError('A jornada precisa de pelo menos uma mensagem.');
  if (steps.length > FLOW_LIMITS.steps) throw new PublicError(`Até ${FLOW_LIMITS.steps} mensagens na jornada.`);
  return steps.map((step, i) => {
    const variants = (Array.isArray(step?.variants) ? step.variants : []).map((v) => String(v ?? '').trim()).filter(Boolean).slice(0, FLOW_LIMITS.variants);
    if (!variants.length) throw new PublicError(`Escreva o texto da mensagem ${i + 1}.`);
    if (variants.some((v) => v.length > FLOW_LIMITS.text)) throw new PublicError(`Mensagem com no máximo ${FLOW_LIMITS.text} caracteres.`);
    const subject = String(step?.subject ?? '').trim().slice(0, FLOW_LIMITS.subject);
    if (email && !subject && i === 0) throw new PublicError('Dê um assunto ao primeiro e-mail.');
    const wait = i === 0 ? 0 : Math.round(Number(step?.waitDays));
    if (i > 0 && (!Number.isFinite(wait) || wait < 1 || wait > FLOW_LIMITS.maxWaitDays)) throw new PublicError(`Espera da mensagem ${i + 1}: de 1 a ${FLOW_LIMITS.maxWaitDays} dias.`);
    return { id: String(step?.id || uuid()).slice(0, 40), waitDays: wait, variants, subject };
  });
}

function cleanSchedule(input: FlowSchedule): FlowSchedule {
  const int = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const d = FLOW_DEFAULT_SCHEDULE;
  const days = [...new Set((Array.isArray(input?.days) ? input.days : d.days).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  if (!days.length) throw new PublicError('Escolha pelo menos um dia da semana.');
  const startHour = int(input?.startHour, 0, 23, d.startHour);
  const endHour = int(input?.endHour, 1, 24, d.endHour);
  if (endHour <= startHour) throw new PublicError('O horário de envio termina antes de começar.');
  return {
    newPerDay: int(input?.newPerDay, 1, FLOW_LIMITS.maxNewPerDay, d.newPerDay),
    intervalMinutes: int(input?.intervalMinutes, 1, 240, d.intervalMinutes),
    days,
    startHour,
    endHour,
    finishAfterDays: int(input?.finishAfterDays, 0, 30, d.finishAfterDays),
    saveToPhone: input?.saveToPhone !== false,
    waLabels: input?.waLabels !== false,
    humanRoutine: input?.humanRoutine !== false,
  };
}

export async function saveFlow(session: AuthSession, orgId: string, input: FlowInput): Promise<FlowDefinition> {
  const ctx = await context(session, orgId);
  requireAppRole(ctx, 'EDITOR');
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new PublicError('Dê um nome ao fluxo.');
  const channel = await flowChannels.byId(String(input.channelId ?? ''));
  if (!channel || channel.data.org_id !== orgId) throw new PublicError('Escolha o canal do fluxo.');
  const steps = cleanSteps(input.steps, channel.data.tipo === 'EMAIL');
  const schedule = cleanSchedule(input.schedule);
  const names = await activeMemberNames(orgId);
  const notifyList = [...new Set((input.notify ?? []).map((e) => String(e).toLowerCase()))].filter((e) => names.has(e)).slice(0, FLOW_LIMITS.notify);
  const current = input.id ? await flows.byId(input.id) : null;
  if (input.id && (!current || current.data.org_id !== orgId)) throw new PublicError(NOT_FOUND);
  if (current) requireEdit(current, ctx);
  const crm: FlowCrmSettings = { saveContacts: input.crm?.saveContacts !== false, replyStageId: null, finishAction: input.crm?.finishAction ?? FLOW_DEFAULT_CRM.finishAction };
  if (input.crm?.replyStageId) {
    const apps = enabledApps(ctx.org);
    if (!apps.includes('crm')) throw new PublicError('Instale o app CRM para criar oportunidades nas respostas.');
    const stage = (await automationStages(orgId)).find((st) => st.id === input.crm.replyStageId);
    if (!stage || stage.kind === 'WON' || stage.kind === 'LOST') throw new PublicError('Escolha uma etapa em andamento do CRM.');
    crm.replyStageId = stage.id;
  }
  const id = current?.data.id ?? uuid();
  const cols = { nome: name, canal_id: channel.data.id, etapas: JSON.stringify(steps), ritmo: JSON.stringify(schedule), avisar: JSON.stringify(notifyList), crm: JSON.stringify(crm), atualizado_em: now() };
  if (current) await flows.update(current, cols);
  else
    await flows.insert({
      id,
      org_id: orgId,
      ...cols,
      estado: 'DRAFT',
      aviso: '',
      falhas: '',
      dono: ctx.email,
      proximo_envio: '',
      proximo_seguimento: '',
      fila_pos: '0',
      fila_total: '0',
      dia: '',
      novos_dia: '0',
      enviados_dia: '0',
      criado_em: now(),
    });
  if (current && channel.data.id !== current.data.canal_id) {
    // As pessoas seguem pelo canal novo (o webhook do canal novo é que casa as respostas daqui em diante).
    const leads = await flowLeads.listWhere(orgId, { fluxo_id: id });
    await Promise.all(leads.map((l) => flowLeads.update(l, { canal_id: channel.data.id })));
  }
  return toDefinition((await flows.byId(id))!, ctx);
}

export async function deleteFlow(session: AuthSession, flowId: string): Promise<void> {
  const { row, ctx } = await requireFlow(session, flowId);
  requireEdit(row, ctx);
  await withScriptLock(async () => {
    const leads = await flowLeads.listWhere(ctx.orgId, { fluxo_id: flowId });
    await flowLeads.remove(leads);
    await flows.remove([row]);
  }, `flow.${flowId}`);
}

export async function setFlowStatus(session: AuthSession, flowId: string, status: 'RUNNING' | 'PAUSED'): Promise<FlowDefinition> {
  const { row, ctx } = await requireFlow(session, flowId);
  requireEdit(row, ctx);
  if (status === 'RUNNING') {
    const channel = await flowChannels.byId(row.data.canal_id);
    if (!channel) throw new PublicError('O canal do fluxo não existe mais: escolha outro.');
    if (channel.data.tipo !== 'EMAIL' && channel.data.status !== 'CONNECTED') throw new PublicError('O WhatsApp do canal está desconectado. Confira o canal (aba Canais) antes de iniciar.');
    if (!stepsOf(row).length) throw new PublicError('Escreva a jornada antes de iniciar.');
    const pending = (await flowLeads.countWhere(ctx.orgId, { fluxo_id: flowId, estado: 'QUEUED' })) + (await flowLeads.countWhere(ctx.orgId, { fluxo_id: flowId, estado: 'ACTIVE' }));
    if (!pending) throw new PublicError('Adicione pessoas ao fluxo (aba Público) antes de iniciar.');
  }
  await withScriptLock(async () => {
    const fresh = (await flows.byId(flowId))!;
    await flows.update(fresh, { estado: status, aviso: '', falhas: '', proximo_envio: status === 'RUNNING' ? '' : fresh.data.proximo_envio, atualizado_em: now() });
  }, `flow.${flowId}`);
  return toDefinition((await flows.byId(flowId))!, ctx);
}

/* ------------------------------------------------------------------------------------------------- público */

function toLead(row: FlowLeadRow): FlowLead {
  const d = row.data;
  return {
    id: d.id,
    name: d.nome,
    phone: d.telefone,
    email: d.email,
    company: d.empresa,
    state: (LEAD_STATES.includes(d.estado as FlowLeadState) ? d.estado : 'QUEUED') as FlowLeadState,
    sent: Number(d.passo) || 0,
    nextAt: d.proximo_em || null,
    lastSentAt: d.ultimo_envio || null,
    repliedAt: d.respondeu_em || null,
    reply: d.resposta,
    error: d.erro,
    source: (['LIST', 'CONTACT', 'CRM'].includes(d.origem) ? d.origem : 'LIST') as FlowLead['source'],
    sourceId: d.origem_id,
    contactId: d.contato_id,
    dealId: d.oportunidade_id,
    history: json<FlowLeadHistory[]>(d.historico, []),
  };
}

export async function listFlowLeads(session: AuthSession, flowId: string, state: FlowLeadState | null): Promise<FlowLead[]> {
  const { ctx } = await requireFlow(session, flowId);
  const rows = await flowLeads.listWhere(ctx.orgId, state ? { fluxo_id: flowId, estado: state } : { fluxo_id: flowId });
  return rows
    .sort((a, b) => (b.data.respondeu_em || b.data.ultimo_envio || '').localeCompare(a.data.respondeu_em || a.data.ultimo_envio || '') || a.data.ordem.localeCompare(b.data.ordem))
    .slice(0, 1000)
    .map(toLead);
}

export async function getFlowSources(session: AuthSession, orgId: string): Promise<FlowSources> {
  const ctx = await context(session, orgId);
  const apps = enabledApps(ctx.org);
  const contacts = apps.includes('contatos') && !ctx.blockedApps.includes('contatos');
  const crm = apps.includes('crm') && !ctx.blockedApps.includes('crm');
  const [tags, stages, dealTags] = await Promise.all([
    contacts ? listContactTagRows(orgId) : Promise.resolve(null),
    crm ? automationStages(orgId) : Promise.resolve(null),
    crm ? crmTags.list(orgId) : Promise.resolve(null),
  ]);
  return {
    contactTags: tags?.map((t) => ({ id: t.data.id, name: t.data.nome })) ?? null,
    crmStages: stages?.map((s) => ({ id: s.id, name: s.name, kind: s.kind })) ?? null,
    crmTags: dealTags?.map((t) => ({ id: t.data.id, name: t.data.nome })) ?? null,
  };
}

interface Candidate {
  name: string;
  phone: string;
  email: string;
  company: string;
  source: 'LIST' | 'CONTACT' | 'CRM';
  sourceId: string;
  contactId?: string;
  dealId?: string;
}

async function candidatesOf(ctx: Ctx, audience: FlowAudience): Promise<Candidate[]> {
  if (audience?.kind === 'LIST') {
    return parseFlowList(String(audience.text ?? '').slice(0, 500_000)).map((p) => ({ ...p, source: 'LIST', sourceId: '' }));
  }
  const apps = enabledApps(ctx.org);
  if (audience?.kind === 'CONTACT') {
    if (!apps.includes('contatos') || ctx.blockedApps.includes('contatos')) throw new PublicError('Instale o app Contatos para usar os marcadores.');
    const tags = new Set((audience.tagIds ?? []).map(String));
    if (!tags.size) throw new PublicError('Escolha pelo menos um marcador.');
    const rows = await listContactRows(ctx.orgId);
    const companies = new Map(rows.filter((r) => r.data.tipo === 'EMPRESA').map((r) => [r.data.id, r.data.nome]));
    return rows
      .filter((r) => r.data.marcadores.split(',').some((t) => tags.has(t.trim())))
      .map((r) => ({
        name: r.data.nome,
        phone: r.data.telefone,
        email: r.data.email,
        company: r.data.tipo === 'EMPRESA' ? r.data.nome : (companies.get(r.data.empresa_id) ?? ''),
        source: 'CONTACT' as const,
        sourceId: r.data.id,
        contactId: r.data.id,
      }));
  }
  if (audience?.kind === 'CRM') {
    if (!apps.includes('crm') || ctx.blockedApps.includes('crm')) throw new PublicError('Instale o app CRM para usar as oportunidades.');
    const stages = (audience.stageIds ?? []).map(String);
    const tags = new Set((audience.tagIds ?? []).map(String));
    if (!stages.length && !tags.size) throw new PublicError('Escolha etapas ou marcadores do CRM.');
    const deals = stages.length ? (await Promise.all(stages.map((etapa_id) => crmDeals.listWhere(ctx.orgId, { etapa_id })))).flat() : await crmDeals.list(ctx.orgId);
    const picked = deals.filter((d) => !tags.size || d.data.marcadores.split(',').some((t) => tags.has(t.trim())));
    const out: Candidate[] = [];
    for (const deal of picked) {
      const contact = deal.data.contato_id ? await findContactById(deal.data.contato_id) : null;
      if (!contact || contact.data.org_id !== ctx.orgId) continue;
      const company = contact.data.empresa_id ? await findContactById(contact.data.empresa_id) : null;
      // Contato que é a própria empresa: {{empresa}} = o nome dela (como na origem Contatos).
      const companyName = contact.data.tipo === 'EMPRESA' ? contact.data.nome : (company?.data.nome ?? '');
      out.push({ name: contact.data.nome, phone: contact.data.telefone, email: contact.data.email, company: companyName, source: 'CRM', sourceId: deal.data.id, contactId: contact.data.id, dealId: deal.data.id });
    }
    return out;
  }
  throw new PublicError('Origem inválida.');
}

export async function addFlowLeads(session: AuthSession, flowId: string, audience: FlowAudience): Promise<FlowImportResult> {
  const { row, ctx } = await requireFlow(session, flowId);
  requireEdit(row, ctx);
  const channel = await flowChannels.byId(row.data.canal_id);
  const email = channel?.data.tipo === 'EMAIL';
  const candidates = await candidatesOf(ctx, audience);
  if (candidates.length > FLOW_LIMITS.importAtOnce) throw new PublicError(`Até ${FLOW_LIMITS.importAtOnce} pessoas por vez.`);
  const result: FlowImportResult = { added: 0, duplicated: 0, invalid: 0, blocked: 0 };
  await withScriptLock(async () => {
    const fresh = (await flows.byId(flowId))!;
    const existing = await flowLeads.listWhere(ctx.orgId, { fluxo_id: flowId });
    // Quem foi removido do fluxo pode voltar (entra de novo no fim da fila).
    const seen = new Set(existing.filter((l) => l.data.estado !== 'REMOVED').map((l) => (email ? l.data.email : l.data.telefone)));
    let total = Number(fresh.data.fila_total) || 0;
    if (existing.length + candidates.length > FLOW_LIMITS.leadsPerFlow) throw new PublicError(`Um fluxo tem até ${FLOW_LIMITS.leadsPerFlow} pessoas; crie outro fluxo.`);
    const blocks = new Set((await flowBlocks().where('org_id', ctx.orgId)).map((b) => b.data.contato));
    const accepted: (Candidate & { contact: string })[] = [];
    for (const c of candidates) {
      const contact = email ? (isFlowEmail(c.email) ? c.email.trim().toLowerCase() : '') : (normalizePhone(c.phone) ?? '');
      if (!contact) {
        result.invalid++;
        continue;
      }
      if (seen.has(contact)) {
        result.duplicated++;
        continue;
      }
      if (blocks.has(contact)) {
        result.blocked++;
        continue;
      }
      seen.add(contact);
      accepted.push({ ...c, contact });
      result.added++;
    }
    // Ligação com os Contatos: acha ou cria cada pessoa, com o marcador do fluxo.
    const settings = crmOf(fresh);
    const contactIds =
      settings.saveContacts && enabledApps(ctx.org).includes('contatos') && accepted.length
        ? await automationUpsertContacts(
            ctx.orgId,
            accepted.map((c) => ({ name: c.name, phone: email ? c.phone : c.contact, email: email ? c.contact : c.email, company: c.company, contactId: c.contactId })),
            [flowContactTag(fresh.data.nome)],
            ctx.email,
          )
        : accepted.map((c) => c.contactId ?? '');
    const inserts: Promise<unknown>[] = [];
    accepted.forEach((c, i) => {
      const contact = c.contact;
      inserts.push(
        flowLeads.insert({
          id: leadId(flowId, total),
          org_id: ctx.orgId,
          fluxo_id: flowId,
          canal_id: fresh.data.canal_id,
          ordem: String(total).padStart(6, '0'),
          nome: c.name.trim().slice(0, 120),
          telefone: email ? '' : contact,
          wa: '',
          email: email ? contact : c.email.trim().toLowerCase().slice(0, 200),
          empresa: c.company.trim().slice(0, 120),
          estado: 'QUEUED',
          passo: '0',
          proximo_em: '',
          ultimo_envio: '',
          respondeu_em: '',
          resposta: '',
          erro: '',
          origem: c.source,
          origem_id: c.sourceId,
          contato_id: contactIds[i] ?? '',
          oportunidade_id: c.dealId ?? '',
          historico: '[]',
          criado_em: now(),
        }),
      );
      total++;
    });
    await Promise.all(inserts);
    await flows.update(fresh, { fila_total: String(total), ...(fresh.data.estado === 'FINISHED' && result.added ? { estado: 'PAUSED', aviso: 'Pessoas novas entraram: inicie de novo para continuar.' } : {}) });
  }, `flow.${flowId}`);
  return result;
}

export async function removeFlowLead(session: AuthSession, id: string): Promise<void> {
  const lead = await flowLeads.byId(id);
  if (!lead) throw new PublicError('Pessoa não encontrada.');
  const { row, ctx } = await requireFlow(session, lead.data.fluxo_id);
  requireEdit(row, ctx);
  await flowLeads.update(lead, { estado: 'REMOVED', proximo_em: '' });
}

export async function listFlowBlocks(session: AuthSession, orgId: string): Promise<FlowBlock[]> {
  await context(session, orgId);
  return (await flowBlocks().where('org_id', orgId))
    .map((b) => ({ id: b.data.id, contact: b.data.contato, reason: b.data.motivo, createdAt: b.data.criado_em }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeFlowBlock(session: AuthSession, orgId: string, blockId: string): Promise<void> {
  const ctx = await context(session, orgId);
  requireAppRole(ctx, 'ADMIN', 'Só o Administrador do Flow tira alguém do "Não contatar".');
  const row = await flowBlocks().byDocId(blockId);
  if (!row || row.data.org_id !== orgId) throw new PublicError('Registro não encontrado.');
  await flowBlocks().deleteRows([row]);
}

async function addBlock(orgId: string, contact: string, reason: string) {
  const id = blockKey(orgId, contact);
  if (await flowBlocks().byDocId(id)) return;
  await flowBlocks().insert({ id, org_id: orgId, contato: contact, motivo: reason, criado_em: now() });
}

/* ------------------------------------------------------------------------------------------------- envio */

function pushHistory(row: FlowLeadRow, entry: FlowLeadHistory): string {
  const list = json<FlowLeadHistory[]>(row.data.historico, []);
  list.push({ ...entry, text: entry.text.slice(0, 500) });
  return JSON.stringify(list.slice(-FLOW_LIMITS.history));
}

async function unsubscribeUrl(lead: FlowLeadRow): Promise<string> {
  const sig = hmacHex(await getAuthSecret(), `flow-sair:${lead.data.id}`).slice(0, 32);
  return `${appUrl()}/hook/sair/${lead.data.id}/${sig}`;
}

/** Nome na agenda do número: "Maria · Clínica Bem Estar" (sem repetir quando o nome já é a empresa). */
function phoneContactName(lead: FlowLeadRow): string {
  const name = String(lead.data.nome ?? '').trim();
  const company = String(lead.data.empresa ?? '').trim();
  const parts = name && company && name.toLowerCase() !== company.toLowerCase() ? [name, company] : [name || company];
  return parts.filter(Boolean).join(' · ').slice(0, 60);
}

/**
 * Manda a mensagem `step` para a pessoa. Lança ProviderError do canal. `first`: 1ª mensagem de verdade (não o teste):
 * no WhatsApp, salva o contato antes e põe a etiqueta depois, se o fluxo pede (melhor esforço: nunca impede o envio).
 */
async function deliver(flow: FlowRow, channel: FlowChannelRow, lead: FlowLeadRow, step: FlowStep, ownerName: string, first = false): Promise<{ text: string; wa?: string }> {
  const variant = step.variants[Math.floor(Math.random() * step.variants.length)] ?? '';
  const text = renderFlowText(variant, { name: lead.data.nome, company: lead.data.empresa });
  if (channel.data.tipo === 'EMAIL') {
    const steps = stepsOf(flow);
    const subject = renderFlowText(step.subject || steps.find((s) => s.subject)?.subject || flow.data.nome, { name: lead.data.nome, company: lead.data.empresa });
    const leave = await unsubscribeUrl(lead);
    const orgName = (await findOrgById(flow.data.org_id))?.data.nome ?? '';
    // Sem assinatura em texto: a imagem basta; sem nenhuma das duas, quem criou o fluxo e a organização.
    const signature = channel.data.assinatura || (channel.data.assinatura_img ? '' : [ownerName, orgName].filter(Boolean).join('\n'));
    const design = toChannel(channel);
    const brandName = channel.data.remetente || orgName;
    await sendEmail({
      to: lead.data.email,
      subject,
      text: flowEmailText(text, signature, design.layout === 'BRAND' ? design.footer : '', leave),
      html: flowEmailHtml(
        { layout: design.layout, color: design.color, logoUrl: emailImageUrl(channel, 'logo'), brandName, signature, footer: design.footer, signatureImageUrl: emailImageUrl(channel, 'assinatura') },
        text,
        leave,
      ),
      fromName: brandName,
      replyTo: channel.data.responder_para || flow.data.dono,
      headers: { 'List-Unsubscribe': `<${leave}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
    return { text: `${subject}\n${text}` };
  }
  const provider = providerOf(channel);
  let wa = lead.data.wa;
  if (!wa) {
    const checked = await provider.check(lead.data.telefone);
    if (!checked) throw new ProviderError('Número sem WhatsApp.', false, false, true);
    wa = checked;
  }
  const schedule = scheduleOf(flow);
  let pause = 0;
  const contactName = phoneContactName(lead);
  if (first && schedule.saveToPhone && contactName) {
    try {
      await provider.addContact(wa, contactName);
      pause = 2_000 + Math.random() * 2_000; // quem salva o contato leva uns segundos para abrir a conversa
    } catch (error) {
      console.warn(`[flow] salvar contato ${lead.data.id}`, error instanceof Error ? error.message : error);
    }
  }
  await provider.sendText(wa, text, pause);
  if (first && schedule.waLabels) {
    await provider.labelChat(wa, FLOW_WA_LABELS.sent).catch((error) => console.warn(`[flow] etiqueta ${lead.data.id}`, error instanceof Error ? error.message : error));
  }
  return { text, wa };
}

const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

/** Próximo follow-up pendente (para o tick só ler as pessoas quando for a hora). */
async function nextFollowUp(flow: FlowRow): Promise<string> {
  const active = await flowLeads.listWhere(flow.data.org_id, { fluxo_id: flow.data.id, estado: 'ACTIVE' });
  return active.map((l) => l.data.proximo_em).filter(Boolean).sort()[0] ?? '';
}

async function stopFlow(flow: FlowRow, notice: string, estado: 'PAUSED' | 'FINISHED') {
  await flows.update(flow, { estado, aviso: notice, atualizado_em: now() });
  const org = await findOrgById(flow.data.org_id);
  await notify(flow.data.org_id, [flow.data.dono], {
    kind: 'flow',
    title: estado === 'FINISHED' ? `Fluxo concluído: ${flow.data.nome}` : `Fluxo pausado: ${flow.data.nome}`,
    body: notice,
    path: `/o/${org?.data.chave ?? ''}/flow/${flow.data.id}`,
    tag: `flow.${flow.data.id}`,
  });
}

/**
 * Uma rodada de um fluxo (sob a trava dele): se já passou o intervalo e está no horário, manda **uma** mensagem: o
 * follow-up vencido mais antigo ou, se ainda cabe hoje, a 1ª mensagem da próxima pessoa da fila. Pessoa cuja jornada
 * acabou (e o prazo de resposta venceu) é encerrada sem envio. Sem ninguém na fila nem em andamento, conclui.
 */
async function tickFlow(flowId: string, at: Date): Promise<void> {
  const flow = await flows.byId(flowId);
  if (!flow || flow.data.estado !== 'RUNNING') return;
  const iso = at.toISOString();
  if (flow.data.proximo_envio && flow.data.proximo_envio > iso) return;
  const schedule = scheduleOf(flow);
  if (!inFlowWindow(schedule, at)) return;
  const channel = await flowChannels.byId(flow.data.canal_id);
  if (!channel) return stopFlow(flow, 'O canal do fluxo foi excluído.', 'PAUSED');
  const whatsapp = channel.data.tipo !== 'EMAIL';
  // Um número, uma mensagem por vez: o intervalo vale somando os fluxos que usam o mesmo WhatsApp.
  if (whatsapp && channel.data.proximo_envio && channel.data.proximo_envio > iso) return;
  // Rotina de gente: começa e para em horas um pouco diferentes a cada dia, almoça (a mesma para os fluxos do número).
  if (whatsapp && schedule.humanRoutine && !inHumanRoutine(channel.data.id, schedule, at)) return;
  // Limite do número por dia, somando todos os fluxos dele.
  const channelSentToday = channel.data.dia === brazilClock(at).date ? Number(channel.data.enviados_dia) || 0 : 0;
  if (whatsapp && channelSentToday >= channelDailyLimit(channel)) return;
  const steps = stepsOf(flow);
  const today = brazilClock(at).date;
  let newToday = flow.data.dia === today ? Number(flow.data.novos_dia) || 0 : 0;
  let sentToday = flow.data.dia === today ? Number(flow.data.enviados_dia) || 0 : 0;
  let followUp = flow.data.proximo_seguimento;
  let queuePos = Number(flow.data.fila_pos) || 0;
  const queueTotal = Number(flow.data.fila_total) || 0;
  const names = await activeMemberNames(flow.data.org_id);
  const ownerName = names.get(flow.data.dono) ?? flow.data.dono;
  let failures = json<{ id: string; passo: number }[]>(flow.data.falhas, []);
  const save = (patch: Partial<Record<string, string>>) =>
    flows.update(flow, {
      dia: today,
      novos_dia: String(newToday),
      enviados_dia: String(sentToday),
      fila_pos: String(queuePos),
      proximo_seguimento: followUp,
      falhas: failures.length ? JSON.stringify(failures) : '',
      ...patch,
    });

  // Até algumas tentativas por rodada: pula quem não tem WhatsApp ou cuja jornada só precisava encerrar.
  for (let attempt = 0; attempt < 6; attempt++) {
    let lead: FlowLeadRow | null = null;
    let due: FlowLeadRow[] = [];
    if (followUp && followUp <= iso) {
      const active = await flowLeads.listWhere(flow.data.org_id, { fluxo_id: flowId, estado: 'ACTIVE' });
      due = active.filter((l) => l.data.proximo_em && l.data.proximo_em <= iso).sort((a, b) => a.data.proximo_em.localeCompare(b.data.proximo_em));
      if (!due.length) followUp = active.map((l) => l.data.proximo_em).filter(Boolean).sort()[0] ?? '';
    }
    // Follow-up vencido ou pessoa nova: sorteia (as categorias se misturam, como alguém trabalhando a lista). Com
    // follow-ups acumulando (3 ou mais), eles vão na frente.
    const canNew = newToday < schedule.newPerDay && queuePos < queueTotal;
    const newFirst = canNew && (!due.length || (due.length < 3 && Math.random() < 0.5));
    if (!newFirst) lead = due[0] ?? null;
    if (!lead && newToday < schedule.newPerDay) {
      while (queuePos < queueTotal && !lead) {
        const candidate = await flowLeads.byId(leadId(flowId, queuePos));
        queuePos++;
        if (candidate?.data.estado === 'QUEUED') lead = candidate;
      }
    }
    if (!lead) lead = due[0] ?? null;
    if (!lead) {
      if (queuePos >= queueTotal) {
        // Fila vazia: se ninguém mais está em andamento (responderam, saíram...), o fluxo acabou.
        const active = await flowLeads.countWhere(flow.data.org_id, { fluxo_id: flowId, estado: 'ACTIVE' });
        if (!active) {
          followUp = '';
          await save({});
          return stopFlow((await flows.byId(flowId))!, 'Todas as pessoas passaram pela jornada.', 'FINISHED');
        }
        if (!followUp) followUp = await nextFollowUp(flow);
      }
      await save({});
      return;
    }

    const sent = Number(lead.data.passo) || 0;
    if (sent >= steps.length) {
      // Jornada acabou e o prazo de resposta venceu.
      await flowLeads.update(lead, { estado: 'FINISHED', proximo_em: '', historico: pushHistory(lead, { at: iso, kind: 'INFO', text: 'Encerrado sem resposta.' }) });
      await onFinished(flow, lead, ownerName).catch((e) => console.error('[flow] fim sem resposta: CRM/Contatos falhou', e));
      followUp = await nextFollowUp(flow);
      continue;
    }
    const contact = channel.data.tipo === 'EMAIL' ? lead.data.email : lead.data.telefone;
    if (await flowBlocks().byDocId(blockKey(flow.data.org_id, contact))) {
      await flowLeads.update(lead, { estado: 'OPTED_OUT', proximo_em: '', historico: pushHistory(lead, { at: iso, kind: 'INFO', text: 'Está no "Não contatar".' }) });
      followUp = sent ? await nextFollowUp(flow) : followUp;
      continue;
    }
    try {
      const out = await deliver(flow, channel, lead, steps[sent]!, ownerName, !sent);
      const last = sent + 1 >= steps.length;
      const next = last ? addDays(iso, schedule.finishAfterDays) : addDays(iso, steps[sent + 1]!.waitDays);
      await flowLeads.update(lead, {
        estado: 'ACTIVE',
        passo: String(sent + 1),
        ultimo_envio: iso,
        proximo_em: next,
        erro: '',
        ...(out.wa ? { wa: out.wa } : {}),
        historico: pushHistory(lead, { at: iso, kind: 'SENT', text: out.text }),
      });
      if (!sent) newToday++;
      sentToday++;
      failures = [];
      followUp = !followUp || next < followUp ? next : followUp;
      if (sent) followUp = await nextFollowUp(flow);
      // Intervalo com ±20% de variação (parece gente; e não manda tudo no mesmo segundo).
      // De vez em quando (1 em 7), uma pausa bem maior: alguém que levantou para um café ou atendeu outra coisa.
      const coffee = whatsapp && schedule.humanRoutine && Math.random() < 1 / 7 ? 2 + Math.random() * 1.5 : 1;
      const gap = schedule.intervalMinutes * 60_000 * (0.8 + Math.random() * 0.4) * coffee;
      const nextSend = new Date(at.getTime() + gap).toISOString();
      if (whatsapp) {
        const fresh = (await flowChannels.byId(channel.data.id)) ?? channel;
        const count = fresh.data.dia === today ? Number(fresh.data.enviados_dia) || 0 : 0;
        await flowChannels.update(fresh, { proximo_envio: nextSend, dia: today, enviados_dia: String(count + 1) });
      }
      await save({ proximo_envio: nextSend });
      return;
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.disconnected) {
        await flowChannels.update(channel, { status: 'DISCONNECTED', verificado_em: iso });
        if (!sent) queuePos--; // tenta a mesma pessoa quando voltar
        await save({});
        return stopFlow((await flows.byId(flowId))!, `O WhatsApp do canal "${channel.data.nome}" desconectou: reconecte na uazapi, confira o canal e inicie de novo.`, 'PAUSED');
      }
      if (error.retry) {
        if (!sent) queuePos--;
        await save({ proximo_envio: new Date(at.getTime() + 5 * 60_000).toISOString() });
        return;
      }
      await flowLeads.update(lead, { estado: 'FAILED', proximo_em: '', erro: error.message, historico: pushHistory(lead, { at: iso, kind: 'ERROR', text: error.message }) });
      if (sent) followUp = await nextFollowUp(flow);
      if (error.personal) continue;
      failures = [...failures, { id: lead.data.id, passo: sent }];
      if (failures.length >= FLOW_LIMITS.failPause) return pauseOnFailures(flow, failures, error.message, iso, queuePos, save);
    }
  }
  await save({});
}

/**
 * Envios seguidos falharam (não por ser "sem WhatsApp"): costuma ser a conta restrita por spam. Pausa o fluxo e devolve
 * essas pessoas (a 1ª mensagem volta para a fila; o follow-up fica para a próxima rodada), em vez de queimar a lista.
 */
async function pauseOnFailures(
  flow: FlowRow,
  failures: { id: string; passo: number }[],
  lastError: string,
  iso: string,
  queuePos: number,
  save: (patch: Partial<Record<string, string>>) => Promise<unknown>,
): Promise<void> {
  let backTo = queuePos;
  for (const f of failures) {
    const row = await flowLeads.byId(f.id);
    if (!row || row.data.fluxo_id !== flow.data.id || row.data.estado !== 'FAILED') continue;
    const text = 'Voltou para o fluxo: ele pausou depois de envios seguidos com erro.';
    if (f.passo === 0) {
      await flowLeads.update(row, { estado: 'QUEUED', erro: '', historico: pushHistory(row, { at: iso, kind: 'INFO', text }) });
      backTo = Math.min(backTo, Number(row.data.ordem) || 0);
    } else {
      await flowLeads.update(row, { estado: 'ACTIVE', proximo_em: iso, erro: '', historico: pushHistory(row, { at: iso, kind: 'INFO', text }) });
    }
  }
  await save({ fila_pos: String(backTo), proximo_seguimento: (await nextFollowUp(flow)) || '', falhas: '' });
  await stopFlow(
    (await flows.byId(flow.data.id))!,
    `${failures.length} envios seguidos falharam (último erro: ${lastError.slice(0, 160)}). Pode ser o WhatsApp restringindo a conta por spam: abra o WhatsApp do número e confira. As pessoas voltaram para o fluxo; inicie de novo quando estiver liberado.`,
    'PAUSED',
  );
}

/** Function agendada `flowTick` (a cada minuto): uma rodada de cada fluxo rodando. */
export async function runFlowTick(): Promise<void> {
  const running = await listRunningFlows();
  const at = new Date();
  // Um envio leva até ~25 s ("digitando…"): canais em paralelo, e os fluxos do mesmo canal um depois do outro (o
  // número não "digita" duas mensagens ao mesmo tempo).
  const byChannel = new Map<string, FlowRow[]>();
  for (const flow of running) byChannel.set(flow.data.canal_id, [...(byChannel.get(flow.data.canal_id) ?? []), flow]);
  await Promise.all(
    [...byChannel.values()].map(async (group) => {
      for (const flow of group) {
        try {
          await withScriptLock(() => tickFlow(flow.data.id, at), `flow.${flow.data.id}`);
        } catch (error) {
          console.error(`[flow] rodada do fluxo ${flow.data.id} falhou`, error);
        }
      }
    }),
  );
}

/** Teste: manda a 1ª mensagem (com os dados de exemplo) para um número/e-mail, sem mexer no fluxo. */
export async function sendFlowTest(session: AuthSession, flowId: string, to: string): Promise<void> {
  const { row, ctx } = await requireFlow(session, flowId);
  requireEdit(row, ctx);
  const channel = await flowChannels.byId(row.data.canal_id);
  if (!channel) throw new PublicError('Escolha o canal do fluxo.');
  const steps = stepsOf(row);
  if (!steps.length) throw new PublicError('Escreva a jornada antes.');
  const email = channel.data.tipo === 'EMAIL';
  const contact = email ? (isFlowEmail(to) ? to.trim().toLowerCase() : '') : (normalizePhone(to) ?? '');
  if (!contact) throw new PublicError(email ? 'E-mail inválido.' : 'Telefone inválido.');
  const fake = { data: { id: `teste_${flowId}`, nome: session.user.name, empresa: ctx.org.data.nome, email: contact, telefone: contact, wa: '' } } as unknown as FlowLeadRow;
  try {
    await deliver(row, channel, fake, steps[0]!, session.user.name);
  } catch (error) {
    if (error instanceof ProviderError) throw new PublicError(error.message);
    throw error;
  }
}

/* ------------------------------------------------------------------------------------------------- respostas */

/** Telefone do remetente no webhook (o chat com @s.whatsapp.net; @lid não tem o número). */
function senderOf(payload: Record<string, unknown>): string | null {
  const message = (payload.message ?? {}) as Record<string, unknown>;
  const chat = (payload.chat ?? {}) as Record<string, unknown>;
  for (const value of [message.chatid, message.sender_pn, message.sender, chat.wa_chatid]) {
    if (typeof value === 'string' && value.endsWith('@s.whatsapp.net')) return value.split('@')[0]!.split(':')[0]!.replace(/\D/g, '');
  }
  return null;
}

/**
 * Webhook da uazapi (`/hook/flow/<canal>/<segredo>`, Function `flowHook`): mensagem recebida de alguém em andamento
 * num fluxo deste canal → "Respondeu" (sai da jornada), aviso para quem criou e para a lista do fluxo, nota na
 * oportunidade (se veio do CRM). "Sair"/"parar" → "Não contatar" da org.
 */
export async function handleFlowWebhook(channelId: string, secret: string, payload: unknown): Promise<number> {
  const channel = await flowChannels.byId(channelId);
  if (!channel || !channel.data.segredo || !safeEqual(channel.data.segredo, secret)) return 404;
  const body = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const event = String(body.EventType ?? body.event ?? '');
  if (event !== 'messages') return 200;
  const message = (body.message ?? {}) as Record<string, unknown>;
  if (message.fromMe === true || message.isGroup === true || message.wasSentByApi === true) return 200;
  const phone = senderOf(body);
  if (!phone) return 200;
  const text = String(message.text ?? message.content ?? '').slice(0, FLOW_LIMITS.reply) || `[${String(message.messageType ?? 'mensagem')}]`;
  const orgId = channel.data.org_id;
  const [byWa, byPhone] = await Promise.all([flowLeads.listWhere(orgId, { canal_id: channelId, wa: phone }), flowLeads.listWhere(orgId, { canal_id: channelId, telefone: phone })]);
  const leads = [...new Map([...byWa, ...byPhone].map((l) => [l.data.id, l])).values()].filter((l) => l.data.estado === 'ACTIVE');
  const optOut = FLOW_OPT_OUT.test(text);
  if (optOut) await addBlock(orgId, leads[0]?.data.telefone || phone, `Pediu para sair: "${text.slice(0, 80)}"`);
  if (!leads.length) return 200;
  const org = await findOrgById(orgId);
  const at = now();
  for (const lead of leads) {
    await withScriptLock(async () => {
      const fresh = (await flowLeads.byId(lead.data.id))!;
      if (fresh.data.estado !== 'ACTIVE') return;
      await flowLeads.update(fresh, {
        estado: optOut ? 'OPTED_OUT' : 'REPLIED',
        respondeu_em: at,
        resposta: text,
        proximo_em: '',
        historico: pushHistory(fresh, { at, kind: 'REPLY', text }),
      });
    }, `flow.${lead.data.fluxo_id}`);
    const flow = await flows.byId(lead.data.fluxo_id);
    if (!flow) continue;
    const who = lead.data.nome || `+${lead.data.telefone}`;
    const recipients = [...new Set([flow.data.dono, ...json<string[]>(flow.data.avisar, [])])];
    await notify(orgId, recipients, {
      kind: 'flow',
      title: optOut ? `${who} pediu para sair (${flow.data.nome})` : `${who} respondeu (${flow.data.nome})`,
      body: text,
      path: `/o/${org?.data.chave ?? ''}/flow/${flow.data.id}?pessoa=${lead.data.id}`,
      tag: `flow.lead.${lead.data.id}`,
    });
    await onReplied(flow, (await flowLeads.byId(lead.data.id))!, text, optOut).catch((e) => console.error('[flow] resposta: CRM/Contatos falhou', e));
    if (!optOut && scheduleOf(flow).waLabels) {
      await providerOf(channel)
        .labelChat(lead.data.wa || phone, FLOW_WA_LABELS.replied, FLOW_WA_LABELS.sent)
        .catch((error) => console.warn(`[flow] etiqueta da resposta ${lead.data.id}`, error instanceof Error ? error.message : error));
    }
  }
  return 200;
}

/** Descadastro do e-mail (`/hook/sair/<pessoa>/<assinatura>`). Devolve se valeu. */
export async function handleFlowUnsubscribe(leadIdValue: string, sig: string): Promise<boolean> {
  const lead = await flowLeads.byId(leadIdValue);
  if (!lead) return false;
  const expected = hmacHex(await getAuthSecret(), `flow-sair:${lead.data.id}`).slice(0, 32);
  if (!safeEqual(expected, sig)) return false;
  await addBlock(lead.data.org_id, lead.data.email || lead.data.telefone, 'Descadastrou-se pelo link do e-mail');
  if (lead.data.contato_id && (await orgApps(lead.data.org_id)).contacts) await automationTagContact(lead.data.org_id, lead.data.contato_id, [FLOW_RESULT_TAGS.optOut], 'flow').catch(() => undefined);
  if (['ACTIVE', 'QUEUED'].includes(lead.data.estado)) await flowLeads.update(lead, { estado: 'OPTED_OUT', proximo_em: '', historico: pushHistory(lead, { at: now(), kind: 'INFO', text: 'Descadastrou-se pelo link do e-mail.' }) });
  return true;
}

/* ------------------------------------------------------------------------------------------- CRM e Contatos */

async function ownerOf(flow: FlowRow): Promise<{ email: string; name: string }> {
  const names = await activeMemberNames(flow.data.org_id);
  return { email: flow.data.dono, name: names.get(flow.data.dono) ?? flow.data.dono };
}

/**
 * Respondeu (ou pediu para sair): marcador do resultado no contato; com a etapa configurada, a oportunidade da pessoa
 * vai para ela (com a resposta como nota) ou nasce lá, ligada ao contato, com quem criou o fluxo de responsável.
 */
async function onReplied(flow: FlowRow, lead: FlowLeadRow, text: string, optOut: boolean): Promise<void> {
  const orgId = flow.data.org_id;
  const apps = await orgApps(orgId);
  const owner = await ownerOf(flow);
  const channel = await flowChannels.byId(lead.data.canal_id);
  const medium = channel?.data.tipo === 'EMAIL' ? 'E-mail' : 'WhatsApp';
  if (apps.contacts && lead.data.contato_id) await automationTagContact(orgId, lead.data.contato_id, [optOut ? FLOW_RESULT_TAGS.optOut : FLOW_RESULT_TAGS.replied], owner.email);
  if (!apps.crm) return;
  const note = `💬 ${optOut ? 'Pediu para sair' : 'Respondeu'} no ${medium} (Flow "${flow.data.nome}"): ${text}`;
  const settings = crmOf(flow);
  if (lead.data.oportunidade_id) {
    await automationMoveDeal(orgId, lead.data.oportunidade_id, optOut ? '' : (settings.replyStageId ?? ''), '', note, owner);
    return;
  }
  if (optOut || !settings.replyStageId) return;
  const title = [lead.data.nome || (lead.data.telefone ? `+${lead.data.telefone}` : lead.data.email), lead.data.empresa].filter(Boolean).join(' · ');
  const dealId = await automationCreateDeal(
    orgId,
    { title, stageId: settings.replyStageId, contactId: apps.contacts ? lead.data.contato_id : '', owner: owner.email, source: `Flow: ${flow.data.nome}`.slice(0, 80), campaign: flow.data.nome, medium, note },
    owner,
  );
  if (dealId) await flowLeads.update(lead, { oportunidade_id: dealId, historico: pushHistory(lead, { at: now(), kind: 'INFO', text: 'Oportunidade criada no CRM.' }) });
}

/** Sem resposta no fim da jornada: marcador no contato e, se configurado, a oportunidade vai para os Adormecidos ou vira perdida. */
async function onFinished(flow: FlowRow, lead: FlowLeadRow, ownerName: string): Promise<void> {
  const orgId = flow.data.org_id;
  const apps = await orgApps(orgId);
  const owner = { email: flow.data.dono, name: ownerName };
  if (apps.contacts && lead.data.contato_id) await automationTagContact(orgId, lead.data.contato_id, [FLOW_RESULT_TAGS.noReply], owner.email);
  const action = crmOf(flow).finishAction;
  if (!apps.crm || action === 'NONE' || !lead.data.oportunidade_id) return;
  const reason = `Sem resposta na prospecção (Flow "${flow.data.nome}")`;
  const target = (await automationStages(orgId)).find((st) => st.kind === action);
  if (target) await automationMoveDeal(orgId, lead.data.oportunidade_id, target.id, action === 'LOST' ? reason : '', action === 'SLEEPING' ? `${reason}.` : '', owner);
}

/** Bloco "Flow" na ficha do contato ou da oportunidade: em quais fluxos a pessoa está. Sem o app Flow: vazio. */
export async function getFlowActivity(session: AuthSession, orgId: string, ref: { contactId?: string; dealId?: string }): Promise<FlowActivity[]> {
  let ctx: Ctx;
  try {
    ctx = await context(session, orgId);
  } catch {
    return [];
  }
  const filter = ref.dealId ? { oportunidade_id: ref.dealId } : ref.contactId ? { contato_id: ref.contactId } : null;
  if (!filter) return [];
  const leads = (await flowLeads.listWhere(ctx.orgId, filter)).filter((l) => l.data.estado !== 'REMOVED');
  const names = new Map<string, string>();
  for (const id of new Set(leads.map((l) => l.data.fluxo_id))) names.set(id, (await flows.byId(id))?.data.nome ?? '');
  return leads
    .filter((l) => names.get(l.data.fluxo_id))
    .map((l) => ({
      flowId: l.data.fluxo_id,
      flowName: names.get(l.data.fluxo_id)!,
      leadId: l.data.id,
      state: toLead(l).state,
      sent: Number(l.data.passo) || 0,
      lastSentAt: l.data.ultimo_envio || null,
      reply: l.data.resposta,
      repliedAt: l.data.respondeu_em || null,
    }))
    .sort((a, b) => (b.lastSentAt ?? '').localeCompare(a.lastSentAt ?? ''));
}
