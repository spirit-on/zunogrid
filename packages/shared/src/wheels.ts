/* ------------------------------------------------------------------ Roleta */

/**
 * App Roleta: listas de nomes salvas por org, sorteadas numa roleta. O giro acontece no navegador (sem chamada ao
 * servidor); o servidor só guarda a lista, as opções e os últimos resultados.
 */

/** Um nome da roleta. `out`: já saiu num sorteio com "tirar quem sair" e está fora da roleta até recolocar. */
export interface WheelEntry {
  id: string;
  label: string;
  out: boolean;
}

/** Um resultado de sorteio. */
export interface WheelResult {
  label: string;
  /** ISO 8601 */
  at: string;
}

export interface WheelInput {
  name: string;
  entries: WheelEntry[];
  /** Tira da roleta quem for sorteado (fica marcado como `out`). */
  removeWinner: boolean;
  /** Duração do giro, em segundos. */
  duration: number;
  /** Do mais novo para o mais antigo, até `WHEEL_LIMITS.history`. */
  history: WheelResult[];
}

export interface Wheel extends WheelInput {
  id: string;
  organizationId: string;
  createdBy: string;
  createdByName: string;
  /** Quem criou ou quem gerencia a org. */
  canDelete: boolean;
  updatedAt: string;
  updatedByName: string;
}

export interface WheelList {
  wheels: Wheel[];
  /** Nomes dos membros da org (para encher a roleta com um toque). */
  members: string[];
}

export const WHEEL_LIMITS = {
  name: 60,
  entries: 200,
  label: 60,
  history: 50,
  durationMin: 2,
  durationMax: 15,
} as const;

export const DEFAULT_WHEEL_DURATION = 5;

export const WHEEL_ENTRY_ID_PATTERN = /^[A-Za-z0-9][\w-]{0,39}$/;
