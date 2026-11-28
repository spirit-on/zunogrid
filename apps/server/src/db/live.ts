import { defineTable, type TableRow } from './table';

/**
 * Convidados dos apps ao vivo (ver shared/live.ts). `tipo`: quiz, poker ou retro; `recurso_id`: id da partida/sala/
 * quadro; `convite`: token do convite em que entrou (trocar ou desligar o convite invalida); `segredo`: SHA-256 do
 * segredo que fica no navegador (nunca o segredo).
 */
const GUEST_COLUMNS = ['id', 'org_id', 'tipo', 'recurso_id', 'convite', 'apelido', 'segredo', 'criado_em'] as const;
export type GuestColumn = (typeof GUEST_COLUMNS)[number];
export type GuestRow = TableRow<GuestColumn>;
export const guestsTable = defineTable('convidados', GUEST_COLUMNS);

/** PIN de 6 dígitos → convite (id do documento = o PIN). `expira_em`: ISO. */
const PIN_COLUMNS = ['pin', 'tipo', 'recurso_id', 'convite', 'expira_em'] as const;
export type PinColumn = (typeof PIN_COLUMNS)[number];
export type PinRow = TableRow<PinColumn>;
export const pinsTable = defineTable('convites_pin', PIN_COLUMNS, (d) => d.pin);
