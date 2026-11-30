import { orgRepository } from './repository';
import { platform } from '../platform/context';
import { defineTable, type TableRow } from './table';

/**
 * App Conversas.
 * - `chat_conversas`: `tipo` CANAL | DIRETA; `membros` = JSON dos e-mails (canal público: quem entrou); `nome_chave` =
 *   nome em minúsculas (nome único por org); `chave_direta` = e-mails ordenados (acha a direta existente); `seq` =
 *   último evento, `total` = mensagens; `fixadas` = JSON de seqs.
 * - `chat_membros` (id `<conversa>_<chave do e-mail>`): leitura (`lida_seq`, `lida_total`), `avisar` (TUDO | MENCOES |
 *   NADA) e `vendo_em` (última leitura com a conversa aberta: segura o push de quem está nela).
 * - `chat_mensagens` (id `<conversa>_<seq 9 dígitos>`): `tipo` MSG ou ATUALIZA (estado novo da mensagem `alvo`, para
 *   quem está com a conversa aberta); `pagina` = ⌊seq/10⌋ (o filtro do Firestore é por igualdade); `numero` = total de mensagens da conversa até este evento (não lidas).
 * - `chat_envios`: link de envio emitido e ainda não usado (some ao usar ou ao vencer).
 * - `chat_avisos`: e-mail pendente para quem não tem push (resumo depois de 15 min sem ler).
 * - `chat_status` (id `<org>_<chave do e-mail>`): não perturbe e frase de status.
 * - `chat_push` (de fora das orgs; id = hash do endpoint): inscrições de notificação de cada pessoa.
 */
export const chatConversations = orgRepository('chat_conversas', [
  'id',
  'org_id',
  'tipo',
  'nome',
  'nome_chave',
  'descricao',
  'privado',
  'chave_direta',
  'membros',
  'criado_por',
  'criado_em',
  'seq',
  'total',
  'ultima_em',
  'ultima_previa',
  'ultimo_autor',
  'fixadas',
  'arquivada',
  'voz',
] as const);

export const chatMembers = orgRepository('chat_membros', [
  'id',
  'org_id',
  'conversa_id',
  'email',
  'lida_seq',
  'lida_total',
  'avisar',
  'vendo_em',
  'entrou_em',
] as const);

export const chatMessages = orgRepository('chat_mensagens', [
  'id',
  'org_id',
  'conversa_id',
  'seq',
  'pagina',
  'numero',
  'tipo',
  'alvo',
  'autor',
  'texto',
  'resposta_a',
  'anexos',
  'reacoes',
  'mencoes',
  'editada_em',
  'apagada',
  'criado_em',
  'chamada',
] as const);

export const chatUploads = orgRepository('chat_envios', [
  'id',
  'org_id',
  'conversa_id',
  'autor',
  'arquivo',
  'nome',
  'tipo_mime',
  'tamanho',
  'vence_em',
] as const);

export const chatNotices = orgRepository('chat_avisos', ['id', 'org_id', 'email', 'conversa_id', 'vence_em'] as const);

export const chatStatus = orgRepository('chat_status', ['id', 'org_id', 'email', 'nao_perturbe', 'frase'] as const);

const PUSH_COLUMNS = ['id', 'email', 'endpoint', 'p256dh', 'auth', 'criado_em'] as const;
export const chatPushTable = defineTable('chat_push', PUSH_COLUMNS);
export type ChatPushRow = TableRow<(typeof PUSH_COLUMNS)[number]>;

export type ChatConversationRow = NonNullable<Awaited<ReturnType<typeof chatConversations.byId>>>;
export type ChatMemberRow = NonNullable<Awaited<ReturnType<typeof chatMembers.byId>>>;
export type ChatMessageRow = NonNullable<Awaited<ReturnType<typeof chatMessages.byId>>>;
export type ChatUploadRow = NonNullable<Awaited<ReturnType<typeof chatUploads.byId>>>;

/** Todos os registros de uma coleção do Conversas (tarefas agendadas: avisos e envios, coleções pequenas). */
export async function allChatRows(collection: 'chat_avisos' | 'chat_envios'): Promise<TableRow<string>[]> {
  return (await platform().store.all(collection)).map((d) => ({ docId: d.id, data: d.data }));
}

/**
 * Feed das Conversas. `chat_feed`: `mes` (AAAA-MM do criado_em; a busca é por mês), `anexos` (JSON como nas mensagens,
 * com o caminho no Storage), `mencoes` e `reacoes` (JSON), `fixado` SIM, `comentarios` (contagem). Comentários em
 * `chat_feed_comentarios` (`post_id`, `resposta_a` = comentário de cima, `curtidas` JSON de e-mails). `todos` SIM = @todos.
 */
export const chatFeed = orgRepository('chat_feed', ['id', 'org_id', 'autor', 'texto', 'anexos', 'mencoes', 'todos', 'kudos', 'reacoes', 'fixado', 'comentarios', 'mes', 'criado_em', 'editado_em'] as const);
export type ChatFeedRow = NonNullable<Awaited<ReturnType<typeof chatFeed.byId>>>;

export const chatFeedComments = orgRepository('chat_feed_comentarios', ['id', 'org_id', 'post_id', 'resposta_a', 'autor', 'texto', 'mencoes', 'curtidas', 'criado_em'] as const);
