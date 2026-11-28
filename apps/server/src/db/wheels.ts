import { orgRepository } from './repository';

/**
 * Roletas (app Roleta). `itens`: JSON (WheelEntry[]). `opcoes`: JSON `{removeWinner, duration}`.
 * `historico`: JSON (WheelResult[], do mais novo para o mais antigo).
 */
export const wheels = orgRepository('roletas', [
  'id',
  'org_id',
  'nome',
  'itens',
  'opcoes',
  'historico',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
] as const);

export type WheelRow = NonNullable<Awaited<ReturnType<typeof wheels.byId>>>;
