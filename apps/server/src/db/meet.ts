import { orgRepository } from './repository';

/**
 * App Reuniões.
 * - `reunioes_salas`: `avulsa` SIM = "Reunião agora"; `espera` SIM = convidados passam pela sala de espera;
 *   `convite` (64 hex) e `codigo` (o do link `/r/<código>`): vazios = link de convidados desligado; `usada_em` =
 *   última vez que alguém entrou.
 * - `reunioes_espera` (id = id do convidado em `convidados`, tipo `meet`): `status` ESPERA | ACEITO | RECUSADO |
 *   REMOVIDO; `pub_id` = documento público (`live_pub`) onde a tela do convidado vê o status.
 */
export const meetRooms = orgRepository('reunioes_salas', [
  'id',
  'org_id',
  'nome',
  'avulsa',
  'espera',
  'convite',
  'codigo',
  'criado_por',
  'criado_em',
  'usada_em',
] as const);

export const meetWaiting = orgRepository('reunioes_espera', ['id', 'org_id', 'sala_id', 'nome', 'status', 'pub_id', 'criado_em'] as const);
