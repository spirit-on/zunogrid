import {
  CRM_LIMITS,
  DEAL_TASK_KINDS,
  DEFAULT_CRM_STAGES,
  addDays,
  todayInBrazil,
  type CrmTaskItem,
  type DealTask,
  type DealTaskInput,
  type DealTaskKind,
  type StageTaskTemplate,
  TAG_COLORS,
  isTagColor,
  type AppRole,
  type AuthSession,
  type CrmBoard,
  type CrmPerson,
  type CrmStage,
  type CrmStageInput,
  type CrmStageKind,
  type CrmTag,
  type Deal,
  type DealHistoryEntry,
  type DealHistoryKind,
  type DealInput,
  type DealMoveInput,
  type DealSummary,
  type TagColor,
} from '@smarthub/shared';
import { listAttachmentInfos, removeAllAttachments } from '../attachments/store';
import {
  crmDeals,
  crmHistory,
  crmStages,
  crmTags,
  crmTasks,
  findContactById,
  findOrgById,
  listContactRows,
  listOrgMembers,
  type CrmDealRow,
  type CrmHistoryRow,
  type CrmStageRow,
  type CrmTagRow,
  type CrmTaskRow,
  userNames,
} from '../db';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { listDealForms, removeDealForms } from '../forms/service';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { notify } from '../notifications/service';
import { enabledApps, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

const APP = 'crm';
const NOT_FOUND = 'Oportunidade não encontrada.';
const now = () => new Date().toISOString();

const splitList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/* ---------------------------------------------------------------- Etapas */

const KIND_TO_SHEET: Record<CrmStageKind, string> = { SLEEPING: 'ADORMECIDO', OPEN: 'ABERTA', WON: 'GANHO', LOST: 'PERDIDO' };
const SHEET_TO_KIND: Record<string, CrmStageKind> = { ADORMECIDO: 'SLEEPING', ABERTA: 'OPEN', GANHO: 'WON', PERDIDO: 'LOST' };

function toStage(row: CrmStageRow): CrmStage {
  const probability = Number(row.data.probabilidade);
  return {
    id: row.data.id,
    name: row.data.nome,
    kind: SHEET_TO_KIND[row.data.tipo.toUpperCase()] ?? 'OPEN',
    probability: Number.isFinite(probability) ? Math.min(100, Math.max(0, Math.round(probability))) : 0,
    tasks: parseTemplates(row.data.tarefas),
  };
}

const TASK_KINDS = new Set<string>(DEAL_TASK_KINDS.map((k) => k.value));
const isTaskKind = (value: unknown): value is DealTaskKind => typeof value === 'string' && TASK_KINDS.has(value);

/** Roteiro guardado em JSON na célula; o que não fizer sentido é ignorado (célula editada à mão). */
function parseTemplates(json: string): StageTaskTemplate[] {
  if (!json) return [];
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list)) return [];
    return list
      .filter((t): t is { title: string; kind: unknown; days: unknown } => !!t && typeof t === 'object' && typeof t.title === 'string' && !!t.title.trim())
      .slice(0, CRM_LIMITS.stageTasks)
      .map((t) => ({
        title: t.title.trim().slice(0, CRM_LIMITS.taskTitle),
        kind: isTaskKind(t.kind) ? t.kind : 'TODO',
        days: typeof t.days === 'number' && Number.isInteger(t.days) ? Math.min(CRM_LIMITS.taskDays, Math.max(0, t.days)) : 0,
      }));
  } catch {
    return [];
  }
}

const stageRows = async (orgId: string) => (await crmStages.list(orgId)).sort((a, b) => Number(a.data.ordem) - Number(b.data.ordem));

/** Etapas da organização; na primeira vez, cria o funil padrão. */
async function ensureStages(orgId: string): Promise<CrmStage[]> {
  const rows = await stageRows(orgId);
  if (rows.length) return rows.map(toStage);
  return withScriptLock(async () => {
    const again = await stageRows(orgId);
    if (again.length) return again.map(toStage);
    for (const [index, stage] of DEFAULT_CRM_STAGES.entries())
      await crmStages.insert({
        id: uuid(),
        org_id: orgId,
        nome: stage.name,
        tipo: KIND_TO_SHEET[stage.kind],
        probabilidade: String(stage.probability),
        ordem: String(index + 1),
        tarefas: '',
      });
    return (await stageRows(orgId)).map(toStage);
  });
}

export async function saveCrmStages(session: AuthSession, orgId: string, input: CrmStageInput[]): Promise<CrmStage[]> {
  requireAppRole(await requireOrgApp(session, orgId, APP), 'ADMIN', 'Só administradores deste app podem mudar o funil.');
  await ensureStages(orgId);
  return withScriptLock(async () => {
    const existing = new Map((await stageRows(orgId)).map((row) => [row.data.id, row] as const));

    for (const stage of input) {
      if (stage.id && !existing.has(stage.id)) throw new PublicError('Etapa não encontrada. Recarregue a página.');
      const before = stage.id ? toStage(existing.get(stage.id)!).kind : null;
      const terminal = (k: CrmStageKind | null) => k === 'WON' || k === 'LOST';
      if ((terminal(before) || terminal(stage.kind)) && before !== stage.kind) {
        throw new PublicError('As etapas de ganho e perda são fixas: dá para renomear, não para trocar o tipo.');
      }
    }
    const count = (kind: CrmStageKind) => input.filter((s) => s.kind === kind).length;
    if (count('WON') !== 1 || count('LOST') !== 1) throw new PublicError('O funil precisa de uma etapa de ganho e uma de perda.');
    if (count('SLEEPING') > 1) throw new PublicError('Só pode haver uma etapa de adormecidos.');
    if (!count('OPEN')) throw new PublicError('O funil precisa de pelo menos uma etapa de venda.');
    if (input.findIndex((s) => s.kind === 'SLEEPING') > 0) throw new PublicError('Adormecidos fica no começo do funil.');
    if (input[input.length - 2]?.kind !== 'WON' || input[input.length - 1]?.kind !== 'LOST') {
      throw new PublicError('Ganho e Perdido ficam no fim do funil, nessa ordem.');
    }
    const names = new Set<string>();
    for (const stage of input) {
      const key = stage.name.toLowerCase();
      if (names.has(key)) throw new PublicError(`Há duas etapas chamadas "${stage.name}".`);
      names.add(key);
    }

    const keep = new Set(input.map((s) => s.id).filter(Boolean));
    const removed = [...existing.values()].filter((row) => !keep.has(row.data.id));
    if (removed.length) {
      const deals = await crmDeals.list(orgId);
      for (const row of removed) {
        const inStage = deals.filter((d) => d.data.etapa_id === row.data.id).length;
        if (inStage) throw new PublicError(`A etapa "${row.data.nome}" tem ${inStage} oportunidade(s). Mova-as antes de excluir.`);
      }
    }

    for (const [index, stage] of input.entries()) {
      const columns = {
        nome: stage.name,
        tipo: KIND_TO_SHEET[stage.kind],
        probabilidade: String(stage.probability),
        ordem: String(index + 1),
        tarefas: stage.tasks.length ? JSON.stringify(stage.tasks) : '',
      };
      if (stage.id) await crmStages.update(existing.get(stage.id)!, columns);
      else await crmStages.insert({ id: uuid(), org_id: orgId, ...columns });
    }
    await crmStages.remove(removed);
    return (await stageRows(orgId)).map(toStage);
  });
}

/* ---------------------------------------------------------------- Leitura */

interface Lookups {
  stages: Map<string, CrmStage>;
  contacts: Map<string, string>;
  /** Tarefas por oportunidade. */
  tasks: Map<string, CrmTaskRow[]>;
}

/** O contato da oportunidade vem do app Contatos: sem ele instalado, o CRM não lista nem grava contato. */
async function contactsInstalled(orgId: string): Promise<boolean> {
  const org = await findOrgById(orgId);
  return !!org && enabledApps(org).includes('contatos');
}

async function lookups(orgId: string): Promise<Lookups> {
  // Leituras independentes vão juntas (cada ida ao Firestore custa dezenas de ms).
  const [taskRows, stageRows, contactRows] = await Promise.all([crmTasks.list(orgId), ensureStages(orgId), contactsInstalled(orgId).then((on) => (on ? listContactRows(orgId) : []))]);
  const tasks = new Map<string, CrmTaskRow[]>();
  for (const row of taskRows) {
    const list = tasks.get(row.data.oportunidade_id);
    if (list) list.push(row);
    else tasks.set(row.data.oportunidade_id, [row]);
  }
  return {
    stages: new Map(stageRows.map((s) => [s.id, s] as const)),
    contacts: new Map(contactRows.map((c) => [c.data.id, c.data.nome] as const)),
    tasks,
  };
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

function cents(value: string): number | null {
  return /^\d+$/.test(value) ? Number(value) : null;
}

function toSummary(row: CrmDealRow, { stages, contacts, tasks }: Lookups): DealSummary {
  const d = row.data;
  const own = tasks.get(d.id) ?? [];
  const open = own.filter((t) => !t.data.feita_em);
  const dues = open.map((t) => t.data.prazo).filter(isDate).sort();
  const stage = stages.get(d.etapa_id);
  const manual = /^\d+$/.test(d.probabilidade);
  return {
    id: d.id,
    organizationId: d.org_id,
    title: d.titulo,
    priority: /^[0-3]$/.test(d.prioridade) ? Number(d.prioridade) : 0,
    stageId: d.etapa_id,
    contactId: d.contato_id && contacts.has(d.contato_id) ? d.contato_id : null,
    contactName: (d.contato_id && contacts.get(d.contato_id)) || null,
    expectedRevenue: cents(d.receita_centavos),
    probability: manual ? Math.min(100, Number(d.probabilidade)) : (stage?.probability ?? 0),
    probabilityIsManual: manual,
    owners: splitList(d.responsaveis),
    expectedClose: /^\d{4}-\d{2}-\d{2}$/.test(d.fechamento_previsto) ? d.fechamento_previsto : '',
    tagIds: splitList(d.marcadores),
    lostReason: d.motivo_perda,
    stageSince: d.etapa_desde || d.criado_em,
    openTasks: open.length,
    doneTasks: own.length - open.length,
    nextTaskDue: dues[0] ?? '',
    createdAt: d.criado_em,
    updatedAt: d.atualizado_em || d.criado_em,
  };
}


async function people(orgId: string, extra: string[] = []): Promise<CrmPerson[]> {
  const [names, members] = await Promise.all([userNames(), listOrgMembers(orgId)]);
  const emails = new Set([...members.map((m) => m.data.email.toLowerCase()), ...extra]);
  return [...emails]
    .map((email) => ({ email, name: names.get(email) || email.split('@')[0]! }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function toTag(row: CrmTagRow): CrmTag {
  return { id: row.data.id, organizationId: row.data.org_id, name: row.data.nome, color: isTagColor(row.data.cor) ? row.data.cor : 'gray' };
}

const distinct = (values: string[]) =>
  [...new Map(values.filter(Boolean).map((v) => [v.toLowerCase(), v] as const)).values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));

export async function getCrmBoard(session: AuthSession, orgId: string): Promise<CrmBoard> {
  await requireOrgApp(session, orgId, APP);
  const [look, rows, tagRows] = await Promise.all([lookups(orgId), crmDeals.list(orgId), crmTags.list(orgId)]);
  const deals = rows.map((row) => toSummary(row, look)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    stages: [...look.stages.values()],
    deals,
    tags: tagRows
      .filter((t) => t.data.nome)
      .map(toTag)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    // Quem está usando entra na lista mesmo sem ser membro (OWNER/ADMIN global enxerga todas as orgs).
    people: await people(orgId, [session.user.email, ...deals.flatMap((d) => d.owners)]),
    campaigns: distinct(rows.map((r) => r.data.campanha)),
    sources: distinct(rows.map((r) => r.data.origem)),
  };
}

/**
 * Acha a oportunidade e confere o acesso ("não é sua" = "não existe") e, se pedido, o papel mínimo no CRM. Usado
 * também pelos anexos e pelos links de formulário.
 */
export async function requireDeal(session: AuthSession, id: string, min: AppRole = 'VIEWER'): Promise<{ row: CrmDealRow; access: AppAccess }> {
  const row = await crmDeals.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  let access: AppAccess;
  try {
    access = await requireOrgApp(session, row.data.org_id, APP);
  } catch (error) {
    if (error instanceof PublicError && error.message === 'Organização não encontrada.') throw new PublicError(NOT_FOUND);
    throw error;
  }
  requireAppRole(access, min);
  return { row, access };
}

function toHistory(row: CrmHistoryRow, names: Map<string, string>): DealHistoryEntry {
  const email = row.data.autor.toLowerCase();
  return {
    id: row.data.id,
    kind: (row.data.tipo as DealHistoryKind) || 'NOTE',
    text: row.data.texto,
    authorEmail: email,
    authorName: email.includes('@') ? names.get(email) || email.split('@')[0] || '' : row.data.autor,
    createdAt: row.data.criado_em,
  };
}

async function toDeal(row: CrmDealRow, look: Lookups): Promise<Deal> {
  const d = row.data;
  const names = await userNames();
  return {
    ...toSummary(row, look),
    description: d.descricao,
    campaign: d.campanha,
    medium: d.meio,
    source: d.origem,
    referredById: d.indicado_por && look.contacts.has(d.indicado_por) ? d.indicado_por : null,
    referredByName: (d.indicado_por && look.contacts.get(d.indicado_por)) || null,
    history: (await crmHistory.listWhere(d.org_id, { oportunidade_id: d.id }))
      .map((h) => toHistory(h, names))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    attachments: await listAttachmentInfos(d.org_id, APP, d.id),
    tasks: (look.tasks.get(d.id) ?? []).map((t) => toTask(t, names)).sort(compareTasks),
    forms: await listDealForms(d.org_id, d.id, names),
  };
}

function toTask(row: CrmTaskRow, names: Map<string, string>): DealTask {
  const t = row.data;
  const assignee = t.responsavel.toLowerCase() || null;
  return {
    id: t.id,
    dealId: t.oportunidade_id,
    title: t.titulo,
    kind: isTaskKind(t.tipo) ? t.tipo : 'TODO',
    assignee,
    assigneeName: assignee ? names.get(assignee) || assignee.split('@')[0]! : null,
    due: isDate(t.prazo) ? t.prazo : '',
    stageId: t.etapa_id || null,
    doneAt: t.feita_em,
    doneBy: t.feita_por,
    createdAt: t.criado_em,
    createdBy: t.criado_por,
  };
}

/** Em aberto primeiro (por prazo; sem prazo no fim), depois as concluídas (mais recentes primeiro). */
function compareTasks(a: DealTask, b: DealTask): number {
  if (!a.doneAt !== !b.doneAt) return a.doneAt ? 1 : -1;
  if (a.doneAt) return b.doneAt.localeCompare(a.doneAt);
  return (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt.localeCompare(b.createdAt);
}

export async function getDeal(session: AuthSession, id: string): Promise<Deal> {
  const { row } = await requireDeal(session, id);
  return await toDeal(row, await lookups(row.data.org_id));
}

/* ---------------------------------------------------------------- Escrita */

/** Registra um evento no histórico da oportunidade. Usado também pelos anexos. */
export async function addHistory(orgId: string, dealId: string, kind: DealHistoryKind, text: string, author: string): Promise<CrmHistoryRow> {
  const id = uuid();
  await crmHistory.insert({ id, org_id: orgId, oportunidade_id: dealId, tipo: kind, texto: text, autor: author, criado_em: now() });
  return (await crmHistory.byId(id))!;
}

async function resolveTags(orgId: string, names: string[]): Promise<string[]> {
  const existing = await crmTags.list(orgId);
  const byName = new Map(existing.map((t) => [t.data.nome.toLowerCase(), t.data.id] as const));
  const ids: string[] = [];
  for (const name of names) {
    let id = byName.get(name.toLowerCase());
    if (!id) {
      id = uuid();
      await crmTags.insert({ id, org_id: orgId, nome: name, cor: TAG_COLORS[(existing.length + ids.length) % (TAG_COLORS.length - 1)]! });
      byName.set(name.toLowerCase(), id);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

async function checkContact(orgId: string, id: string | null, what: string): Promise<string> {
  if (!id) return '';
  if (!(await contactsInstalled(orgId))) throw new PublicError('O app Contatos não está instalado nesta organização.');
  const contact = await findContactById(id);
  if (!contact || contact.data.org_id !== orgId) throw new PublicError(`${what} não encontrado. Escolha outro.`);
  return id;
}

/** Responsáveis: membros da org, quem está salvando, ou quem já é responsável desta oportunidade. */
async function checkOwners(orgId: string, session: AuthSession, owners: string[], current: string[] = []): Promise<string> {
  const allowed = new Set([...(await people(orgId)).map((p) => p.email), session.user.email, ...current]);
  const unknown = owners.find((email) => !allowed.has(email));
  if (unknown) throw new PublicError(`${unknown} não é membro da organização.`);
  return owners.join(',');
}

async function stageOf(orgId: string, stageId: string): Promise<CrmStage> {
  const stage = (await ensureStages(orgId)).find((s) => s.id === stageId);
  if (!stage) throw new PublicError('Etapa não encontrada. Recarregue a página.');
  return stage;
}

async function dataColumns(orgId: string, session: AuthSession, input: DealInput, currentOwners: string[] = [], current?: { contato_id: string; indicado_por: string }) {
  // Sem o app Contatos, a tela não mostra os campos de contato: o que já estava gravado fica como estava (volta a
  // aparecer se o app for reinstalado no prazo).
  const keep = current && !(await contactsInstalled(orgId));
  return {
    titulo: input.title,
    prioridade: String(input.priority),
    contato_id: keep ? current.contato_id : await checkContact(orgId, input.contactId, 'Contato'),
    receita_centavos: input.expectedRevenue === null ? '' : String(input.expectedRevenue),
    probabilidade: input.probability === null ? '' : String(input.probability),
    responsaveis: await checkOwners(orgId, session, input.owners, currentOwners),
    fechamento_previsto: input.expectedClose,
    marcadores: (await resolveTags(orgId, input.tags)).join(','),
    descricao: input.description,
    campanha: input.campaign,
    meio: input.medium,
    origem: input.source,
    indicado_por: keep ? current.indicado_por : await checkContact(orgId, input.referredById, 'Contato que indicou'),
  };
}

/** Aviso (central e push) sobre uma oportunidade, sem avisar quem fez a ação. */
async function notifyDeal(orgKey: string, orgId: string, dealId: string, emails: string[], title: string, body: string, session: AuthSession): Promise<void> {
  await notify(orgId, emails, { kind: 'crm', title, body: body.slice(0, 160), path: `/o/${orgKey}/crm/${dealId}`, tag: `crm.${dealId}` }, session.user.email);
}

export async function createDeal(session: AuthSession, orgId: string, input: DealInput): Promise<Deal> {
  const createAccess = await requireOrgApp(session, orgId, APP);
  requireAppRole(createAccess, 'EDITOR');
  const stage = await stageOf(orgId, input.stageId);
  if (stage.kind === 'WON' || stage.kind === 'LOST') throw new PublicError('Crie a oportunidade numa etapa em andamento.');
  return withScriptLock(async () => {
    const id = uuid();
    const at = now();
    await crmDeals.insert({
      ...(await dataColumns(orgId, session, input)),
      id,
      org_id: orgId,
      etapa_id: stage.id,
      motivo_perda: '',
      etapa_desde: at,
      ganho_em: '',
      perdido_em: '',
      criado_em: at,
      criado_por: session.user.email,
      atualizado_em: at,
      atualizado_por: session.user.email,
    });
    await addHistory(orgId, id, 'CREATED', `Criou a oportunidade em ${stage.name}.`, session.user.email);
    await applyStageTasks(orgId, id, stage, input.owners, session);
    const created = (await crmDeals.byId(id))!;
    await notifyDeal(createAccess.org.data.chave, orgId, id, splitList(created.data.responsaveis), `${session.user.name} pôs você numa oportunidade`, created.data.titulo, session);
    return await toDeal(created, await lookups(orgId));
  });
}

/** Edita os dados. A etapa não muda aqui (use moveDeal, que registra no histórico e cuida de ganho/perda). */
export async function updateDeal(session: AuthSession, id: string, input: DealInput): Promise<Deal> {
  const { row: found, access } = await requireDeal(session, id, 'EDITOR');
  const orgId = found.data.org_id;
  return withScriptLock(async () => {
    const row = await crmDeals.byId(id);
    if (!row) throw new PublicError(NOT_FOUND);
    await crmDeals.update(row, {
      ...(await dataColumns(orgId, session, input, splitList(row.data.responsaveis), row.data)),
      atualizado_em: now(),
      atualizado_por: session.user.email,
    });
    const before = new Set(splitList(found.data.responsaveis));
    const added = splitList(row.data.responsaveis).filter((e) => !before.has(e));
    await notifyDeal(access.org.data.chave, orgId, id, added, `${session.user.name} pôs você numa oportunidade`, row.data.titulo, session);
    return await toDeal(row, await lookups(orgId));
  });
}

export async function setDealPriority(session: AuthSession, id: string, priority: number): Promise<DealSummary> {
  const { row: found } = await requireDeal(session, id, 'EDITOR');
  return withScriptLock(async () => {
    const row = await crmDeals.byId(id);
    if (!row) throw new PublicError(NOT_FOUND);
    await crmDeals.update(row, { prioridade: String(priority), atualizado_em: now(), atualizado_por: session.user.email });
    return toSummary(row, await lookups(found.data.org_id));
  });
}

export async function moveDeal(session: AuthSession, id: string, input: DealMoveInput): Promise<DealSummary> {
  const { row: found } = await requireDeal(session, id, 'EDITOR');
  const orgId = found.data.org_id;
  const stages = await ensureStages(orgId);
  const target = stages.find((s) => s.id === input.stageId);
  if (!target) throw new PublicError('Etapa não encontrada. Recarregue a página.');
  const reason = (input.lostReason ?? '').trim();
  if (target.kind === 'LOST' && !reason) throw new PublicError('Informe o motivo da perda.');
  if (reason.length > 200) throw new PublicError('O motivo pode ter no máximo 200 caracteres.');

  return withScriptLock(async () => {
    const row = await crmDeals.byId(id);
    if (!row) throw new PublicError(NOT_FOUND);
    const from = stages.find((s) => s.id === row.data.etapa_id);
    const at = now();
    const sameStage = from?.id === target.id;
    if (sameStage && target.kind !== 'LOST') return toSummary(row, await lookups(orgId));

    await crmDeals.update(row, {
      etapa_id: target.id,
      etapa_desde: sameStage ? row.data.etapa_desde : at,
      motivo_perda: target.kind === 'LOST' ? reason : '',
      ganho_em: target.kind === 'WON' ? at : '',
      perdido_em: target.kind === 'LOST' ? at : '',
      atualizado_em: at,
      atualizado_por: session.user.email,
    });

    const closed = (k?: CrmStageKind) => k === 'WON' || k === 'LOST';
    const [kind, text]: [DealHistoryKind, string] =
      target.kind === 'WON'
        ? ['WON', 'Marcou como ganha.']
        : target.kind === 'LOST'
          ? ['LOST', `Marcou como perdida. Motivo: ${reason}`]
          : closed(from?.kind)
            ? ['REOPENED', `Reabriu em ${target.name}.`]
            : ['STAGE', `Moveu de ${from?.name ?? '—'} para ${target.name}.`];
    await addHistory(orgId, id, kind, text, session.user.email);
    if (!sameStage) (await applyStageTasks(orgId, id, target, splitList(row.data.responsaveis), session));
    return toSummary(row, await lookups(orgId));
  });
}

/**
 * Roteiro da etapa: cria as tarefas-modelo na oportunidade que acabou de entrar. Não repete uma tarefa do mesmo
 * roteiro que ainda esteja em aberto (ida e volta entre etapas). Responsável: o primeiro da oportunidade.
 */
async function applyStageTasks(orgId: string, dealId: string, stage: CrmStage, owners: string[], session: AuthSession): Promise<void> {
  if (!stage.tasks.length || stage.kind === 'WON' || stage.kind === 'LOST') return;
  const open = (await crmTasks.listWhere(orgId, { oportunidade_id: dealId, etapa_id: stage.id })).filter((t) => !t.data.feita_em);
  const already = new Set(open.map((t) => t.data.titulo.toLowerCase()));
  const today = todayInBrazil();
  const at = now();
  for (const template of stage.tasks) {
    if (already.has(template.title.toLowerCase())) continue;
    await crmTasks.insert({
      id: uuid(),
      org_id: orgId,
      oportunidade_id: dealId,
      titulo: template.title,
      tipo: template.kind,
      responsavel: owners[0] ?? session.user.email,
      prazo: addDays(today, template.days),
      etapa_id: stage.id,
      feita_em: '',
      feita_por: '',
      criado_em: at,
      criado_por: session.user.email,
    });
  }
}

/* ---------------------------------------------------------------- Automações (app Flow) */

/** Quem a automação representa (quem criou o fluxo): os registros e as tarefas saem no nome dele. */
const actorSession = (actor: { email: string; name: string }) => ({ user: { email: actor.email, name: actor.name } }) as unknown as AuthSession;

/** Etapas do funil da org (cria o padrão se faltar), para as automações escolherem. */
export async function automationStages(orgId: string): Promise<CrmStage[]> {
  return ensureStages(orgId);
}

/**
 * Cria a oportunidade sem conferir papel (quem configurou a automação já tinha acesso): etapa em andamento, contato,
 * responsável e origem. Registra no histórico, aplica o roteiro da etapa e avisa o responsável. Devolve o id.
 */
export async function automationCreateDeal(
  orgId: string,
  input: { title: string; stageId: string; contactId: string; owner: string; source: string; campaign: string; medium: string; note: string },
  actor: { email: string; name: string },
): Promise<string | null> {
  const stages = await ensureStages(orgId);
  const stage = stages.find((s) => s.id === input.stageId);
  if (!stage || stage.kind === 'WON' || stage.kind === 'LOST') return null;
  const session = actorSession(actor);
  const id = uuid();
  await withScriptLock(async () => {
    const at = now();
    await crmDeals.insert({
      id,
      org_id: orgId,
      titulo: input.title.slice(0, 120),
      prioridade: '0',
      etapa_id: stage.id,
      contato_id: input.contactId,
      receita_centavos: '',
      probabilidade: '',
      responsaveis: input.owner,
      fechamento_previsto: '',
      marcadores: '',
      descricao: '',
      campanha: input.campaign.slice(0, 80),
      meio: input.medium.slice(0, 80),
      origem: input.source.slice(0, 80),
      indicado_por: '',
      motivo_perda: '',
      etapa_desde: at,
      ganho_em: '',
      perdido_em: '',
      criado_em: at,
      criado_por: actor.email,
      atualizado_em: at,
      atualizado_por: actor.email,
    });
    await addHistory(orgId, id, 'CREATED', `Criou a oportunidade em ${stage.name} (${input.source}).`, actor.email);
    if (input.note) await addHistory(orgId, id, 'NOTE', input.note, actor.email);
    await applyStageTasks(orgId, id, stage, [input.owner], session);
  }, `crm.${orgId}`);
  return id;
}

/** Move a oportunidade (automação): mesma regra do moveDeal (histórico, ganho/perda, roteiro), sem conferir papel. */
export async function automationMoveDeal(orgId: string, dealId: string, stageId: string, lostReason: string, note: string, actor: { email: string; name: string }): Promise<void> {
  const stages = await ensureStages(orgId);
  const target = stages.find((s) => s.id === stageId);
  const row = await crmDeals.byId(dealId);
  if (!row || row.data.org_id !== orgId) return;
  if (note) await addHistory(orgId, dealId, 'NOTE', note, actor.email);
  if (!target || row.data.etapa_id === target.id) return;
  const from = stages.find((s) => s.id === row.data.etapa_id);
  // Oportunidade já fechada (ganha/perdida) não é reaberta por automação.
  if (from?.kind === 'WON' || from?.kind === 'LOST') return;
  const at = now();
  await crmDeals.update(row, {
    etapa_id: target.id,
    etapa_desde: at,
    motivo_perda: target.kind === 'LOST' ? lostReason.slice(0, 200) : '',
    ganho_em: target.kind === 'WON' ? at : '',
    perdido_em: target.kind === 'LOST' ? at : '',
    atualizado_em: at,
    atualizado_por: actor.email,
  });
  const [kind, text]: [DealHistoryKind, string] =
    target.kind === 'WON' ? ['WON', 'Marcou como ganha.'] : target.kind === 'LOST' ? ['LOST', `Marcou como perdida. Motivo: ${lostReason}`] : ['STAGE', `Moveu de ${from?.name ?? '—'} para ${target.name}.`];
  await addHistory(orgId, dealId, kind, text, actor.email);
  await applyStageTasks(orgId, dealId, target, splitList(row.data.responsaveis), actorSession(actor));
}

export async function deleteDeal(session: AuthSession, id: string): Promise<void> {
  const { row, access } = await requireDeal(session, id);
  requireAppRole(access, 'ADMIN', 'Só administradores deste app podem excluir oportunidades.');
  const orgId = row.data.org_id;
  await withScriptLock(async () => {
    await crmHistory.remove(await crmHistory.listWhere(orgId, { oportunidade_id: id }));
    await crmTasks.remove(await crmTasks.listWhere(orgId, { oportunidade_id: id }));
    await removeDealForms(orgId, id);
    await removeAllAttachments(orgId, APP, id);
    const again = await crmDeals.byId(id);
    if (again) (await crmDeals.remove([again]));
  });
}

export async function addDealNote(session: AuthSession, id: string, text: string, mentions: string[] = []): Promise<DealHistoryEntry> {
  const { row, access } = await requireDeal(session, id, 'EDITOR');
  const orgId = row.data.org_id;
  const known = new Map((await people(orgId, splitList(row.data.responsaveis))).map((p) => [p.email, p.name] as const));
  const unknown = mentions.find((email) => !known.has(email));
  if (unknown) throw new PublicError(`${unknown} não é membro da organização.`);

  const entry = await withScriptLock(async () => {
    const created = await addHistory(orgId, id, 'NOTE', text, session.user.email);
    const again = await crmDeals.byId(id);
    if (again) (await crmDeals.update(again, { atualizado_em: now(), atualizado_por: session.user.email }));
    return toHistory(created, await userNames());
  });

  await notifyDeal(access.org.data.chave, orgId, id, mentions, `${entry.authorName} mencionou você em "${row.data.titulo}"`, text, session);
  // Fora do lock: e-mail é lento. Falha de envio não desfaz a nota (vai para o log).
  const url = `${appUrl()}/#/o/${access.org.data.chave}/crm/${id}`;
  const author = entry.authorName;
  for (const email of mentions) {
    if (email === session.user.email) continue;
    const name = known.get(email) ?? '';
    const subject = `${author} mencionou você em "${row.data.titulo}"`;
    try {
      await sendEmail({
        to: email,
        subject,
        text: `Olá${name ? `, ${name.split(' ')[0]}` : ''}!\n\n${author} mencionou você numa nota da oportunidade "${row.data.titulo}":\n\n${text}\n\nAbrir: ${url}`,
        html: emailHtml({
          title: `${author} mencionou você`,
          paragraphs: [`Na oportunidade "${row.data.titulo}" (${access.org.data.nome}):`, text],
          action: { label: 'Abrir a oportunidade', url },
          footer: 'Você recebeu este e-mail porque alguém mencionou você no CRM do Zunogrid.',
        }),
      });
    } catch (error) {
      console.error(`Falha ao avisar ${email} da menção: ${error}`);
    }
  }
  return entry;
}

export async function deleteDealNote(session: AuthSession, dealId: string, entryId: string): Promise<void> {
  const { row, access } = await requireDeal(session, dealId, 'EDITOR');
  const entry = await crmHistory.byId(entryId);
  if (!entry || entry.data.oportunidade_id !== row.data.id || entry.data.tipo !== 'NOTE') throw new PublicError('Nota não encontrada.');
  if (entry.data.autor.toLowerCase() !== session.user.email && access.appRole !== 'ADMIN') {
    throw new PublicError('Só quem escreveu a nota (ou administradores deste app) pode apagá-la.');
  }
  await withScriptLock(async () => {
    const again = await crmHistory.byId(entryId);
    if (again) (await crmHistory.remove([again]));
  });
}

/* ---------------------------------------------------------------- Tarefas */

/** Responsável da tarefa: membros da org, quem está salvando, responsáveis da oportunidade ou o atual. */
async function checkAssignee(orgId: string, session: AuthSession, deal: CrmDealRow, assignee: string | null, current = ''): Promise<string> {
  if (!assignee) return '';
  const allowed = new Set([...(await people(orgId)).map((p) => p.email), session.user.email, ...splitList(deal.data.responsaveis), current]);
  if (!allowed.has(assignee)) throw new PublicError(`${assignee} não é membro da organização.`);
  return assignee;
}

/** Tarefa e oportunidade dela; mexer em tarefa exige ser pelo menos Editor do CRM. */
async function requireTask(session: AuthSession, taskId: string): Promise<{ task: CrmTaskRow; deal: CrmDealRow; access: AppAccess }> {
  const task = await crmTasks.byId(taskId);
  if (!task) throw new PublicError('Tarefa não encontrada.');
  const { row, access } = await requireDeal(session, task.data.oportunidade_id, 'EDITOR');
  return { task, deal: row, access };
}

const touch = (deal: CrmDealRow, session: AuthSession) => crmDeals.update(deal, { atualizado_em: now(), atualizado_por: session.user.email });
async function reload(deal: CrmDealRow) {
  return await toDeal((await crmDeals.byId(deal.data.id))!, await lookups(deal.data.org_id));
}

export async function addDealTask(session: AuthSession, dealId: string, input: DealTaskInput): Promise<Deal> {
  const { row, access } = await requireDeal(session, dealId, 'EDITOR');
  const orgId = row.data.org_id;
  const result = await withScriptLock(async () => {
    if ((await crmTasks.listWhere(orgId, { oportunidade_id: dealId })).length >= CRM_LIMITS.dealTasks) {
      throw new PublicError(`No máximo ${CRM_LIMITS.dealTasks} tarefas por oportunidade.`);
    }
    await crmTasks.insert({
      id: uuid(),
      org_id: orgId,
      oportunidade_id: dealId,
      titulo: input.title,
      tipo: input.kind,
      responsavel: (await checkAssignee(orgId, session, row, input.assignee)),
      prazo: input.due,
      etapa_id: '',
      feita_em: '',
      feita_por: '',
      criado_em: now(),
      criado_por: session.user.email,
    });
    await touch(row, session);
    return await reload(row);
  });
  const assignee = result.tasks.find((t) => t.title === input.title)?.assignee;
  if (assignee) await notifyDeal(access.org.data.chave, orgId, dealId, [assignee], `${session.user.name} passou uma tarefa para você`, `${input.title} · ${row.data.titulo}`, session);
  return result;
}

export async function updateDealTask(session: AuthSession, taskId: string, input: DealTaskInput): Promise<Deal> {
  const { task, deal } = await requireTask(session, taskId);
  return withScriptLock(async () => {
    await crmTasks.update(task, {
      titulo: input.title,
      tipo: input.kind,
      responsavel: (await checkAssignee(deal.data.org_id, session, deal, input.assignee, task.data.responsavel.toLowerCase())),
      prazo: input.due,
    });
    await touch(deal, session);
    return await reload(deal);
  });
}

export async function setDealTaskDone(session: AuthSession, taskId: string, done: boolean): Promise<Deal> {
  const { task, deal } = await requireTask(session, taskId);
  return withScriptLock(async () => {
    if (!!task.data.feita_em === done) return await reload(deal);
    await crmTasks.update(task, { feita_em: done ? now() : '', feita_por: done ? session.user.email : '' });
    if (done) (await addHistory(deal.data.org_id, deal.data.id, 'TASK', `Concluiu a tarefa: ${task.data.titulo}`, session.user.email));
    await touch(deal, session);
    return await reload(deal);
  });
}

export async function deleteDealTask(session: AuthSession, taskId: string): Promise<Deal> {
  const { task, deal, access } = await requireTask(session, taskId);
  if (task.data.criado_por.toLowerCase() !== session.user.email && access.appRole !== 'ADMIN') {
    throw new PublicError('Só quem criou a tarefa (ou administradores deste app) pode excluí-la.');
  }
  return withScriptLock(async () => {
    const again = await crmTasks.byId(taskId);
    if (again) (await crmTasks.remove([again]));
    return await reload(deal);
  });
}

export async function listCrmTasks(session: AuthSession, orgId: string): Promise<CrmTaskItem[]> {
  await requireOrgApp(session, orgId, APP);
  const deals = new Map((await crmDeals.list(orgId)).map((d) => [d.data.id, d] as const));
  const names = await userNames();
  return (await crmTasks.list(orgId, (t) => !t.feita_em))
    .filter((t) => deals.has(t.data.oportunidade_id))
    .map((t) => {
      const deal = deals.get(t.data.oportunidade_id)!;
      return { ...toTask(t, names), dealTitle: deal.data.titulo, dealStageId: deal.data.etapa_id };
    })
    .sort(compareTasks);
}

/* ------------------------------------------------------------- Marcadores */

async function requireTagManager(session: AuthSession, id: string): Promise<CrmTagRow> {
  const row = await crmTags.byId(id);
  const notFound = new PublicError('Marcador não encontrado.');
  if (!row) throw notFound;
  let access: AppAccess;
  try {
    access = await requireOrgApp(session, row.data.org_id, APP);
  } catch (error) {
    if (error instanceof PublicError && error.message === 'Organização não encontrada.') throw notFound;
    throw error;
  }
  requireAppRole(access, 'ADMIN', 'Só administradores deste app podem mudar marcadores.');
  return row;
}

export async function updateCrmTag(session: AuthSession, id: string, input: { name: string; color: TagColor }): Promise<CrmTag> {
  const row = await requireTagManager(session, id);
  return withScriptLock(async () => {
    const clash = (await crmTags.list(row.data.org_id)).find((t) => t.data.id !== id && t.data.nome.toLowerCase() === input.name.toLowerCase());
    if (clash) throw new PublicError(`Já existe um marcador chamado "${clash.data.nome}".`);
    await crmTags.update(row, { nome: input.name, cor: input.color });
    return toTag(row);
  });
}

export async function deleteCrmTag(session: AuthSession, id: string): Promise<void> {
  const row = await requireTagManager(session, id);
  await withScriptLock(async () => {
    for (const deal of (await crmDeals.list(row.data.org_id))) {
      const ids = splitList(deal.data.marcadores);
      if (ids.includes(id)) (await crmDeals.update(deal, { marcadores: ids.filter((t) => t !== id).join(',') }));
    }
    await crmTags.remove([row]);
  });
}

export { CRM_LIMITS };
