/**
 * App Desempenho (depende do RH: as pessoas e os gestores vêm das fichas). Ciclos de avaliação **180°** (a pessoa se
 * avalia e o gestor dela avalia) em pilares (competências do ciclo) e nas **metas que a própria pessoa define**, numa
 * escala de 4 conceitos. Feedbacks contínuos (elogio, ponto de melhoria e **Client input**), pedidos de feedback e o
 * histórico na ficha da pessoa.
 *
 * Sigilo: a avaliação do gestor só aparece para a pessoa quando o ciclo encerra; a autoavaliação só aparece para o
 * gestor depois de enviada. Feedback privado: a pessoa, quem escreveu, os gestores acima dela e o Administrador.
 */

export type PerfRating = 'SUPERA' | 'ATENDE' | 'ABAIXO' | 'INSATISFATORIO';
export const PERF_RATINGS: { value: PerfRating; label: string; description: string; color: string; score: number }[] = [
  { value: 'SUPERA', label: 'Supera', description: 'Vai além do esperado: referência para o time.', color: 'teal', score: 4 },
  { value: 'ATENDE', label: 'Atende', description: 'Faz tudo dentro do esperado, com consistência.', color: 'blue', score: 3 },
  { value: 'ABAIXO', label: 'Abaixo do esperado', description: 'Ainda não chega lá, mas ajustando alguns pontos pode melhorar.', color: 'yellow', score: 2 },
  { value: 'INSATISFATORIO', label: 'Insatisfatório', description: 'Muito abaixo do esperado: precisa de mudança séria.', color: 'red', score: 1 },
];
export const perfRating = (value: PerfRating | null | undefined) => PERF_RATINGS.find((r) => r.value === value) ?? null;

export const PERF_DEFAULT_PILLARS = ['Entrega de resultados', 'Qualidade do trabalho', 'Colaboração', 'Comunicação', 'Autonomia e iniciativa', 'Cultura e valores'];

export const PERF_LIMITS = { name: 80, pillars: 12, pillar: 60, goals: 6, goalTitle: 120, text: 3000, feedback: 3000, question: 500, asked: 10 } as const;

export type PerfCycleStatus = 'DRAFT' | 'GOALS' | 'REVIEW' | 'CLOSED';
export const PERF_STATUS: { value: PerfCycleStatus; label: string; description: string }[] = [
  { value: 'DRAFT', label: 'Rascunho', description: 'Só o Administrador vê. Ajuste nome, datas e pilares.' },
  { value: 'GOALS', label: 'Metas', description: 'Cada pessoa define as próprias metas do período.' },
  { value: 'REVIEW', label: 'Avaliação', description: 'Autoavaliação e avaliação do gestor (180°).' },
  { value: 'CLOSED', label: 'Encerrado', description: 'Resultados liberados para cada pessoa.' },
];

export interface PerfCycle {
  id: string;
  name: string;
  /** AAAA-MM-DD. */
  start: string;
  end: string;
  status: PerfCycleStatus;
  pillars: string[];
}

export interface PerfCycleInput {
  id: string | null;
  name: string;
  start: string;
  end: string;
  pillars: string[];
}

export interface PerfGoal {
  id: string;
  title: string;
  description: string;
}

export interface PerfEvaluation {
  /** Pilar → conceito. */
  pillars: Record<string, PerfRating>;
  /** Meta (id) → conceito. */
  goals: Record<string, PerfRating>;
  strengths: string;
  improvements: string;
  overall: PerfRating | null;
  /** Enviada (não muda mais). */
  submitted: boolean;
  submittedAt: string;
}

export interface PerfReviewSummary {
  id: string;
  cycleId: string;
  cycleName: string;
  cycleStatus: PerfCycleStatus;
  personId: string;
  personName: string;
  personEmail: string | null;
  managerId: string | null;
  goals: number;
  selfSubmitted: boolean;
  managerSubmitted: boolean;
  /** Conceito final (do gestor), só quando quem vê pode ver. */
  result: PerfRating | null;
}

export interface PerfReview extends PerfReviewSummary {
  pillars: string[];
  goalList: PerfGoal[];
  /** null = ainda não pode ver. */
  self: PerfEvaluation | null;
  manager: PerfEvaluation | null;
  /** Sou a pessoa avaliada / o gestor dela / Administrador. */
  isSelf: boolean;
  isManager: boolean;
  canEditGoals: boolean;
}

export type PerfFeedbackKind = 'PRAISE' | 'IMPROVE' | 'CLIENT';
export const PERF_FEEDBACK_KINDS: { value: PerfFeedbackKind; label: string; color: string; emoji: string }[] = [
  { value: 'PRAISE', label: 'Elogio', color: 'teal', emoji: '👏' },
  { value: 'IMPROVE', label: 'Ponto de melhoria', color: 'orange', emoji: '🎯' },
  { value: 'CLIENT', label: 'Client input', color: 'grape', emoji: '🤝' },
];

export type PerfVisibility = 'PRIVATE' | 'PUBLIC';

export interface PerfFeedback {
  id: string;
  personId: string;
  personName: string;
  kind: PerfFeedbackKind;
  text: string;
  author: string;
  authorName: string;
  /** Client input: quem disse (cliente) e a empresa. */
  clientName: string;
  clientCompany: string;
  visibility: PerfVisibility;
  requestId: string | null;
  createdAt: string;
  canDelete: boolean;
}

export interface PerfFeedbackInput {
  personId: string;
  kind: PerfFeedbackKind;
  text: string;
  visibility: PerfVisibility;
  clientName: string;
  clientCompany: string;
  /** Respondendo a um pedido. */
  requestId: string | null;
}

export interface PerfRequest {
  id: string;
  personId: string;
  personName: string;
  question: string;
  asked: { personId: string; name: string; answered: boolean }[];
  createdAt: string;
}

export interface PerfPerson {
  id: string;
  name: string;
  email: string | null;
  managerId: string | null;
  jobTitle: string;
}

export interface PerfHome {
  /** Ciclos que vejo (rascunho só o Administrador). */
  cycles: PerfCycle[];
  /** Minhas avaliações e as da minha equipe (direta), dos ciclos abertos e encerrados. */
  mine: PerfReviewSummary[];
  team: PerfReviewSummary[];
  /** Pedidos de feedback para mim ainda sem resposta; e os que eu fiz. */
  requestsToMe: PerfRequest[];
  myRequests: PerfRequest[];
  /** Feedbacks recentes que recebi e que dei. */
  received: PerfFeedback[];
  given: PerfFeedback[];
  people: PerfPerson[];
  meId: string | null;
  canManage: boolean;
  /** O RH está instalado (sem ele não há pessoas). */
  hasHr: boolean;
}

export interface PerfCycleDetail {
  cycle: PerfCycle;
  /** Todas (Administrador) ou as minhas e da minha linha de gestão. */
  reviews: PerfReviewSummary[];
  canManage: boolean;
}

export interface PerfPersonView {
  feedbacks: PerfFeedback[];
  /** Ciclos encerrados (e o andamento dos abertos, para quem pode ver). */
  reviews: PerfReviewSummary[];
  requests: PerfRequest[];
}
