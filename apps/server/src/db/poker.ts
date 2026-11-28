import { orgRepository } from './repository';

/**
 * Salas do Planning Poker. `baralho`: id do modelo (fibonacci, tshirt, potencias, livre); `cartas`: JSON com as
 * cartas (cópia, para o baralho não mudar por baixo de quem já votou). `item_atual`: id da história em votação.
 */
export const pokerRooms = orgRepository('poker_salas', [
  'id',
  'org_id',
  'titulo',
  'baralho',
  'cartas',
  'item_atual',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);

/**
 * Histórias de uma sala. `votos`: JSON `{email: carta}` da rodada atual (outra rodada apaga). `revelado`: SIM ou
 * vazio. `estimativa`: carta combinada ou vazio. `ordem`: número (texto) para a lista.
 */
export const pokerItems = orgRepository('poker_itens', [
  'id',
  'org_id',
  'sala_id',
  'titulo',
  'detalhe',
  'ordem',
  'votos',
  'revelado',
  'estimativa',
  'criado_em',
] as const);

export type PokerRoomRow = NonNullable<Awaited<ReturnType<typeof pokerRooms.byId>>>;
export type PokerItemRow = NonNullable<Awaited<ReturnType<typeof pokerItems.byId>>>;
