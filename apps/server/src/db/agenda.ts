import { defineTable, type TableRow } from './table';
import { orgRepository } from './repository';

/**
 * App Agenda.
 * - `agenda_eventos`: `inicio`/`fim` (ISO; dia inteiro: AAAA-MM-DD), `dia_todo` SIM, `organizador`, `participantes`
 *   (JSON `AgendaAttendee[]` sem o nome), `reuniao_id`, `privado` SIM, `lembrete_min` (vazio = sem), `cancelado` SIM,
 *   `sequencia` (muda a cada alteração: SEQUENCE do .ics).
 * - `agenda_convites`: índice por pessoa e mês (o Firestore só filtra por igualdade): um por pessoa da org (quem
 *   organiza e quem foi convidado) por mês que o evento toca, id `<evento>_<chave>_<mês>`; `lembrete` = janela de 10
 *   min (UTC, AAAA-MM-DDTHH:M) em que o lembrete sai, `lembrado` SIM.
 */
export const agendaEvents = orgRepository('agenda_eventos', [
  'id',
  'org_id',
  'titulo',
  'descricao',
  'local',
  'inicio',
  'fim',
  'dia_todo',
  'organizador',
  'participantes',
  'reuniao_id',
  'privado',
  'lembrete_min',
  'cancelado',
  'sequencia',
  'criado_em',
  'atualizado_em',
] as const);
export type AgendaEventRow = NonNullable<Awaited<ReturnType<typeof agendaEvents.byId>>>;

const INVITE_COLUMNS = ['id', 'org_id', 'evento_id', 'email', 'mes', 'lembrete', 'lembrado'] as const;
export type AgendaInviteRow = TableRow<(typeof INVITE_COLUMNS)[number]>;
export const agendaInvites = defineTable('agenda_convites', INVITE_COLUMNS);
