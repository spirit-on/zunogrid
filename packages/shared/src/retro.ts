/* --------------------------------------------------------- Retrospectiva */

/**
 * App Retrospectiva: quadro com colunas onde o time escreve cartões, vota e tira ações. "Ao vivo": a tela escuta a
 * versão do quadro no Firestore (live/retro.<id>) e, quando ela muda, busca o quadro por `pollRetro` (que só manda os
 * dados se a versão mudou e aplica o sigilo).
 *
 * Etapas: escrever → votar → discutir → concluída. Quem conduz (quem criou ou quem gerencia a org) muda a etapa.
 */
export type RetroPhase = 'write' | 'vote' | 'discuss' | 'done';
export const RETRO_PHASES: { value: RetroPhase; label: string }[] = [
  { value: 'write', label: 'Escrever' },
  { value: 'vote', label: 'Votar' },
  { value: 'discuss', label: 'Discutir' },
  { value: 'done', label: 'Concluída' },
];

export interface RetroColumn {
  id: string;
  name: string;
}

/** Modelos de colunas oferecidos ao criar. */
export const RETRO_TEMPLATES: { id: string; name: string; columns: string[] }[] = [
  { id: 'classica', name: 'Foi bem · A melhorar · Ideias', columns: ['Foi bem', 'A melhorar', 'Ideias'] },
  { id: 'ccp', name: 'Começar · Parar · Continuar', columns: ['Começar', 'Parar', 'Continuar'] },
  { id: '4l', name: 'Gostei · Aprendi · Faltou · Desejei', columns: ['Gostei', 'Aprendi', 'Faltou', 'Desejei'] },
  { id: 'humor', name: 'Alegre · Triste · Bravo', columns: ['Alegre', 'Triste', 'Bravo'] },
];

export interface RetroInput {
  title: string;
  /** Nomes das colunas (só ao criar). */
  columns: string[];
  votesPerPerson: number;
  /** Na etapa "escrever", cada um só vê o texto dos próprios cartões. */
  hidden: boolean;
  /** Ninguém vê quem escreveu cada cartão. */
  anonymous: boolean;
}

/** O que dá para mudar depois de criada (colunas não mudam). */
export type RetroSettings = Omit<RetroInput, 'columns'>;

export interface RetroCard {
  id: string;
  columnId: string;
  /** Vazio quando escondido (cartão de outra pessoa na etapa "escrever"). */
  text: string;
  hidden: boolean;
  mine: boolean;
  /** Vazio se anônimo ou escondido. */
  authorName: string;
  /** Total de votos; null enquanto a votação está aberta (para não influenciar). */
  votes: number | null;
  myVotes: number;
  /**
   * Cartão que encabeça o grupo deste (mesma coluna) ou null. Grupo vira uma coisa só: votar nele vota no cartão de
   * cima, e o total do grupo é a soma dos votos de todos.
   */
  groupId: string | null;
  createdAt: string;
}

export interface RetroAction {
  id: string;
  text: string;
  /** E-mail de quem cuida (membro da org) ou null. */
  assignee: string | null;
  assigneeName: string;
  /** AAAA-MM-DD ou vazio. */
  due: string;
  done: boolean;
  /** Cartão de onde a ação saiu, se houver. */
  cardId: string | null;
  /** Quando foi marcada como feita (ISO) ou vazio. */
  doneAt: string;
}

/** Ação vista fora do quadro dela (tela de ações, revisão na retro seguinte). */
export interface RetroActionItem extends RetroAction {
  retroId: string;
  retroTitle: string;
  retroCreatedAt: string;
}

export interface RetroActionInput {
  text: string;
  assignee: string | null;
  due: string;
  done: boolean;
  cardId: string | null;
}

export interface RetroPerson {
  email: string;
  name: string;
}

export interface RetroBoard extends RetroSettings {
  id: string;
  organizationId: string;
  phase: RetroPhase;
  columns: RetroColumn[];
  /** Fim do cronômetro (ISO) ou null. */
  timerEndsAt: string | null;
  facilitatorName: string;
  /** Pode mudar etapa, cronômetro e opções. */
  canFacilitate: boolean;
  canDelete: boolean;
  cards: RetroCard[];
  actions: RetroAction[];
  /**
   * Ações das retrospectivas anteriores (da mesma org) para revisar: as que estão em aberto e as feitas desde que
   * esta começou. Ficam guardadas na retro de origem; não são copiadas.
   */
  previousActions: RetroActionItem[];
  /** Membros da org (para o responsável das ações). */
  members: RetroPerson[];
  myVotesLeft: number;
  createdAt: string;
  /** Muda a cada alteração do quadro. */
  version: string;
}

export interface RetroPoll {
  version: string;
  /** null: nada mudou desde a versão informada. */
  board: RetroBoard | null;
  /** Nomes de quem está com o quadro aberto agora. */
  online: string[];
}

export interface RetroSummary {
  id: string;
  title: string;
  phase: RetroPhase;
  columns: string[];
  cardCount: number;
  openActions: number;
  facilitatorName: string;
  canDelete: boolean;
  createdAt: string;
}

export const RETRO_LIMITS = {
  title: 80,
  columns: 6,
  columnName: 40,
  card: 500,
  cardsPerRetro: 400,
  action: 200,
  actionsPerRetro: 100,
  previousActions: 50,
  votesMin: 1,
  votesMax: 20,
  timerMaxMinutes: 60,
} as const;
