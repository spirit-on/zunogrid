import type { AppId } from '@smarthub/shared';
import {
  declaredTables,
  deleteDocs,
  findOrgById,
  listOrgMembers,
  listOrgRows,
  listUserRows,
  userRole,
  markPublicGone,
  removeLiveDocs,
  takeDocs,
  updateMemberRow,
  updateOrgRow,
  type TableRow,
} from '../db';
import { withScriptLock } from '../lib/lock';
import { trashAppFiles, trashOrgFiles } from '../storage/files';
import { appRemovals, exceptionsToDb, memberAppExceptions } from './access';
import { appsLock } from './service';
import { chatInboxKey, chatMembersOf, chatPresenceKey } from '../chat/keys';

/**
 * Limpeza agendada dos apps desinstalados (Function `purgeApps`, de hora em hora). Para cada org com remoção vencida
 * (`apps_remocao`), apaga em lotes os dados daquele app naquela org; se o tempo da rodada acabar, a próxima continua do
 * que sobrou (tudo é idempotente). Quando não sobra nada, tira o app de `apps_remocao` e a exceção de papel dele nos
 * vínculos. Instalar o app enquanto isso é recusado (orgs/service.ts `setOrgApps`).
 *
 * Para um app novo ter dados apagados, declare os passos dele em PURGE (filhos antes dos pais).
 */

/** Um passo apaga até `batch` registros e diz quantos apagou (0 = acabou). */
type Step = (orgId: string, batch: number) => Promise<number>;

/** Registros de uma coleção da org (com filtros a mais, se houver). */
const plain =
  (collection: string, extra: Record<string, string> = {}): Step =>
  async (orgId, batch) => {
    const rows = await takeDocs(collection, { ...extra, org_id: orgId }, batch);
    await deleteDocs(collection, rows.map((r) => r.docId));
    return rows.length;
  };

/** Registros-pai em lotes; para cada um, apaga antes o que pendura nele. */
const parent =
  (collection: string, children: (orgId: string, row: TableRow<string>) => Promise<void>): Step =>
  async (orgId, batch) => {
    const rows = await takeDocs(collection, { org_id: orgId }, batch);
    for (const row of rows) await children(orgId, row);
    await deleteDocs(collection, rows.map((r) => r.docId));
    return rows.length;
  };

async function removeAll(collection: string, filters: Record<string, string>, keep: (row: TableRow<string>) => boolean = () => false) {
  const rows = (await takeDocs(collection, filters)).filter((r) => !keep(r));
  await deleteDocs(collection, rows.map((r) => r.docId));
}

/** Convidados e PINs de uma sessão ao vivo (retro, poker, quiz). */
async function removeGuests(orgId: string, resourceId: string) {
  await removeAll('convidados', { org_id: orgId, recurso_id: resourceId });
  await removeAll('convites_pin', { recurso_id: resourceId });
}

/** Linhas de anexos do app e, por último, os arquivos (pasta inteira do app na org, inclusive órfãos). */
const attachmentRows = (owner: string) => plain('anexos', { dono: owner });
const attachmentFiles =
  (owner: string): Step =>
  async (orgId) => {
    await trashAppFiles(orgId, owner);
    return 0;
  };

const PURGE: Partial<Record<AppId, Step[]>> = {
  projetos: [
    attachmentRows('projetos'),
    plain('kanban_historico'),
    plain('kanban_comentarios'),
    plain('kanban_itens'),
    plain('projetos'),
    attachmentFiles('projetos'),
  ],
  rh: [attachmentRows('rh'), plain('rh_ausencias'), plain('rh_pessoas'), plain('rh_catalogo'), attachmentFiles('rh')],
  desempenho: [plain('desempenho_pedidos'), plain('desempenho_feedbacks'), plain('desempenho_avaliacoes'), plain('desempenho_ciclos')],
  agenda: [plain('agenda_convites'), plain('agenda_eventos')],
  flow: [plain('flow_leads'), plain('flow_bloqueios'), plain('flow_fluxos'), plain('flow_canais')],
  okrs: [plain('okr_checkins'), plain('okr_krs'), plain('okr_objetivos'), plain('okr_ciclos')],
  contatos: [plain('contatos'), plain('marcadores_contato')],
  crm: [
    attachmentRows('crm'),
    // Links individuais (só o CRM gera) e as respostas deles.
    parent('formularios_links', async (orgId, link) => removeAll('formularios_respostas', { org_id: orgId, link_id: link.docId })),
    plain('crm_historico'),
    plain('crm_tarefas'),
    plain('crm_oportunidades'),
    plain('crm_etapas'),
    plain('crm_marcadores'),
    attachmentFiles('crm'),
  ],
  formularios: [
    attachmentRows('formularios'),
    // Respostas do link aberto; as dos links do CRM (com oportunidade) são do CRM e ficam.
    parent('formularios', async (orgId, form) =>
      removeAll('formularios_respostas', { org_id: orgId, formulario_id: form.docId }, (r) => !!r.data.oportunidade_id || !!r.data.link_id),
    ),
    attachmentFiles('formularios'),
  ],
  documentos: [
    attachmentRows('documentos'),
    plain('docs_atualizacoes'),
    plain('docs_conteudo'),
    parent('docs_itens', async (_orgId, item) => removeLiveDocs([`docs.${item.docId}`])),
    attachmentFiles('documentos'),
  ],
  conversas: [
    plain('chat_feed_comentarios'),
    plain('chat_feed'),
    plain('chat_mensagens'),
    plain('chat_membros'),
    plain('chat_envios'),
    plain('chat_avisos'),
    plain('chat_status'),
    // Canal de cada conversa e o canal "minhas conversas" de quem estava nela.
    parent('chat_conversas', async (orgId, row) => removeLiveDocs([`chat.${row.docId}`, ...chatMembersOf(row).map((email) => chatInboxKey(orgId, email))])),
    async (orgId) => {
      await removeLiveDocs([chatPresenceKey(orgId), `chatf.${orgId}`]);
      return 0;
    },
    attachmentFiles('conversas'),
  ],
  reunioes: [
    // Convidados esperando: a tela deles vê "não vale mais".
    parent('reunioes_espera', async (_orgId, row) => markPublicGone(row.data.pub_id ?? '')),
    parent('reunioes_salas', async (orgId, room) => {
      await removeGuests(orgId, room.docId);
      await removeLiveDocs([`meet.${room.docId}`]);
    }),
  ],
  roleta: [plain('roletas')],
  retro: [
    parent('retros', async (orgId, retro) => {
      await removeAll('retro_cartoes', { org_id: orgId, retro_id: retro.docId });
      await removeAll('retro_acoes', { org_id: orgId, retro_id: retro.docId });
      await removeGuests(orgId, retro.docId);
      await removeLiveDocs([`retro.${retro.docId}`]);
    }),
    plain('retro_cartoes'),
    plain('retro_acoes'),
  ],
  poker: [
    parent('poker_salas', async (orgId, room) => {
      await removeAll('poker_itens', { org_id: orgId, sala_id: room.docId });
      await removeGuests(orgId, room.docId);
      await removeLiveDocs([`poker.${room.docId}`]);
    }),
    plain('poker_itens'),
  ],
  quiz: [
    parent('quiz_partidas', async (orgId, game) => {
      await removeAll('quiz_respostas', { org_id: orgId, partida_id: game.docId });
      await removeAll('quiz_jogadores', { org_id: orgId, partida_id: game.docId });
      await removeGuests(orgId, game.docId);
      await markPublicGone(game.data.live_id ?? '');
    }),
    plain('quiz_respostas'),
    plain('quiz_jogadores'),
    plain('quizzes'),
  ],
};

/** Coleções com `org_id` (declaradas em db/): o que sobrar delas depois dos passos dos apps sai na exclusão da org. */
const orgCollections = () => [...declaredTables.entries()].filter(([name, cols]) => cols.includes('org_id') && name !== 'organizacoes').map(([name]) => name);

/**
 * Apaga tudo de uma org excluída (`excluida_em`): os passos de todos os apps (canais ao vivo, convidados, arquivos),
 * depois qualquer registro com o `org_id` dela em qualquer coleção, a pasta de anexos inteira e, por último, o
 * documento da org (a chave fica livre). Idempotente: parando no meio, a próxima rodada continua.
 */
export async function purgeDeletedOrg(orgId: string, { batch = 300, maxBatches = Infinity, budgetMs = 420_000 }: PurgeOptions = {}): Promise<{ done: boolean }> {
  const started = Date.now();
  let batches = 0;
  const outOfBudget = () => batches >= maxBatches || Date.now() - started >= budgetMs;
  // Canal "minhas conversas" de cada pessoa da org (e dos OWNER/ADMIN globais), antes de os vínculos saírem.
  if (!outOfBudget()) {
    const emails = [...(await listOrgMembers(orgId)).map((m) => m.data.email), ...(await listUserRows()).filter((u) => userRole(u) !== 'MEMBER').map((u) => u.data.email)];
    await removeLiveDocs([...new Set(emails)].map((email) => chatInboxKey(orgId, email)));
  }
  const steps: Step[] = [...Object.values(PURGE).flat(), ...orgCollections().map((name) => plain(name))];
  for (const step of steps) {
    for (;;) {
      if (outOfBudget()) return { done: false };
      if ((await step(orgId, batch)) === 0) break;
      batches++;
    }
  }
  await trashOrgFiles(orgId);
  const org = await findOrgById(orgId);
  if (org?.data.excluida_em) await deleteDocs('organizacoes', [org.docId]);
  return { done: true };
}

export interface PurgeOptions {
  /** Registros por lote. */
  batch?: number;
  /** Para depois de tantos lotes (testes). */
  maxBatches?: number;
  /** Tempo máximo da rodada, em ms (a Function tem 540 s). */
  budgetMs?: number;
}

/** Uma rodada da limpeza. `done`: não sobrou remoção vencida por fazer. */
export async function runPurge({ batch = 300, maxBatches = Infinity, budgetMs = 420_000 }: PurgeOptions = {}): Promise<{ done: boolean }> {
  const started = Date.now();
  let batches = 0;
  const outOfBudget = () => batches >= maxBatches || Date.now() - started >= budgetMs;

  for (const org of await listOrgRows()) {
    if (org.data.excluida_em) {
      const left = budgetMs - (Date.now() - started);
      if (left <= 0 || batches >= maxBatches) return { done: false };
      const result = await purgeDeletedOrg(org.data.id, { batch, maxBatches: maxBatches - batches, budgetMs: left });
      if (!result.done) return { done: false };
      continue;
    }
    const now = Date.now();
    const due = Object.entries(appRemovals(org)).filter(([, at]) => Date.parse(at!) <= now) as [AppId, string][];
    for (const [app] of due) {
      for (const step of PURGE[app] ?? []) {
        for (;;) {
          if (outOfBudget()) return { done: false };
          // Passo já vazio custa só uma consulta: conta como lote só o que apagou algo.
          if ((await step(org.data.id, batch)) === 0) break;
          batches++;
        }
      }
      await finish(org.data.id, app);
    }
  }
  return { done: true };
}

/** Tira o app das remoções pendentes e das exceções de papel (sob a trava dos apps da org). */
async function finish(orgId: string, app: AppId) {
  await withScriptLock(async () => {
    const org = await findOrgById(orgId);
    if (!org) return;
    const removals = appRemovals(org);
    if (!removals[app]) return;
    delete removals[app];
    await updateOrgRow(org, { apps_remocao: JSON.stringify(removals) });
    for (const member of await listOrgMembers(orgId)) {
      const exceptions = memberAppExceptions(member);
      if (!(app in exceptions)) continue;
      delete exceptions[app];
      await updateMemberRow(member, { apps: exceptionsToDb(exceptions) });
    }
  }, appsLock(orgId));
}
