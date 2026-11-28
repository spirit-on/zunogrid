/* --------------------------------------------------------- Planning Poker */

/**
 * App Planning Poker: o time estima histórias votando com cartas. Os votos ficam escondidos até quem conduz (quem
 * criou a sala ou quem gerencia a org) revelar. "Ao vivo" por consulta periódica, como a Retrospectiva.
 */
export type PokerDeckId = 'fibonacci' | 'tshirt' | 'potencias' | 'livre';

export const POKER_DECKS: { id: PokerDeckId; name: string; cards: string[] }[] = [
  { id: 'fibonacci', name: 'Fibonacci (0, 1, 2, 3, 5, 8…)', cards: ['0', '½', '1', '2', '3', '5', '8', '13', '21', '40', '100', '?', '☕'] },
  { id: 'tshirt', name: 'Camisetas (PP, P, M, G, GG)', cards: ['PP', 'P', 'M', 'G', 'GG', '?', '☕'] },
  { id: 'potencias', name: 'Potências de 2 (1, 2, 4, 8…)', cards: ['0', '1', '2', '4', '8', '16', '32', '64', '?', '☕'] },
  { id: 'livre', name: 'Do meu jeito', cards: [] },
];

export const POKER_LIMITS = {
  title: 80,
  items: 100,
  itemTitle: 200,
  itemDetail: 1000,
  /** Cartas de um baralho próprio. */
  cardsMin: 2,
  cards: 16,
  cardLength: 4,
} as const;

export interface PokerRoomInput {
  title: string;
  deck: PokerDeckId;
  /** Só para o baralho "livre"; nos outros o servidor usa o do modelo. */
  cards: string[];
}

export interface PokerPerson {
  email: string;
  name: string;
}

export interface PokerItem {
  id: string;
  title: string;
  /** Descrição ou link (texto livre). */
  detail: string;
  /** Estimativa combinada (uma carta do baralho) ou vazio. */
  estimate: string;
  revealed: boolean;
  voteCount: number;
}

export interface PokerVote extends PokerPerson {
  /** null até revelar (o seu vem em `myVote`). */
  value: string | null;
}

/** Votação da história atual. */
export interface PokerRound {
  itemId: string;
  revealed: boolean;
  myVote: string | null;
  votes: PokerVote[];
}

export interface PokerRoom {
  id: string;
  organizationId: string;
  title: string;
  deck: PokerDeckId;
  cards: string[];
  facilitatorName: string;
  /** Pode revelar, votar de novo, escolher a história, mexer nas histórias e nas opções. */
  canFacilitate: boolean;
  canDelete: boolean;
  items: PokerItem[];
  currentItemId: string | null;
  round: PokerRound | null;
  createdAt: string;
  /** Muda a cada alteração da sala. */
  version: string;
}

export interface PokerPoll {
  version: string;
  /** null: nada mudou desde a versão informada. */
  room: PokerRoom | null;
  /** Quem está com a sala aberta agora. */
  online: PokerPerson[];
}

export interface PokerRoomSummary {
  id: string;
  title: string;
  deck: PokerDeckId;
  itemCount: number;
  estimatedCount: number;
  facilitatorName: string;
  canDelete: boolean;
  createdAt: string;
}

/** Valor numérico de uma carta ("½" = 0,5); null para cartas sem número (?, ☕, camisetas). */
export function pokerNumber(card: string): number | null {
  if (card === '½') return 0.5;
  const n = Number(card.replace(',', '.'));
  return card.trim() !== '' && Number.isFinite(n) ? n : null;
}

/** Cartas que não estimam nada (dúvida, pausa): ficam fora da média e da sugestão. */
export const POKER_SPECIAL = ['?', '☕'];

export interface PokerStats {
  /** [carta, votos], na ordem do baralho. */
  counts: [string, number][];
  /** Média das cartas com número, ou null. */
  average: number | null;
  /** Todos que estimaram votaram igual (e houve pelo menos 2 votos). */
  consensus: boolean;
  /** Carta mais votada (empate: a maior); null se ninguém estimou. */
  suggestion: string | null;
}

export function pokerStats(values: string[], cards: string[]): PokerStats {
  const order = (card: string) => {
    const i = cards.indexOf(card);
    return i === -1 ? cards.length : i;
  };
  const tally = new Map<string, number>();
  for (const v of values) tally.set(v, (tally.get(v) ?? 0) + 1);
  const counts = [...tally.entries()].sort((a, b) => order(a[0]) - order(b[0]));
  const real = counts.filter(([card]) => !POKER_SPECIAL.includes(card));
  const numbers = values.map(pokerNumber).filter((n): n is number => n !== null);
  const top = real.reduce<[string, number] | null>((best, entry) => (!best || entry[1] >= best[1] ? entry : best), null);
  const estimated = real.reduce((sum, [, n]) => sum + n, 0);
  return {
    counts,
    average: numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null,
    consensus: real.length === 1 && estimated >= 2,
    suggestion: top?.[0] ?? null,
  };
}
