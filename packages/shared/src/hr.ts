/**
 * App RH: diretório de pessoas da org (cargo, área, gestor, admissão, aniversário), organograma (pelo gestor) e
 * ausências com aprovação. Dados pessoais no mínimo: aniversário só dia e mês (sem ano), nada de documentos ou salário.
 * Motivo sensível (atestado, licença) aparece só como "Ausente" para quem não é a pessoa, o gestor dela ou o
 * Administrador do app.
 */

export type HrContract = 'CLT' | 'PJ' | 'ESTAGIO' | 'TEMPORARIO' | 'OUTRO';
export const HR_CONTRACTS: { value: HrContract; label: string }[] = [
  { value: 'CLT', label: 'CLT' },
  { value: 'PJ', label: 'PJ' },
  { value: 'ESTAGIO', label: 'Estágio' },
  { value: 'TEMPORARIO', label: 'Temporário' },
  { value: 'OUTRO', label: 'Outro' },
];

export type HrAbsenceType = 'FERIAS' | 'FOLGA' | 'ATESTADO' | 'LICENCA' | 'OUTRO' | 'AUSENTE';
/** `AUSENTE` é só a forma "escondida" (motivo sensível visto por quem não pode ver o motivo); não se escolhe. */
export const HR_ABSENCE_TYPES: { value: Exclude<HrAbsenceType, 'AUSENTE'>; label: string; color: string; sensitive: boolean }[] = [
  { value: 'FERIAS', label: 'Férias', color: 'teal', sensitive: false },
  { value: 'FOLGA', label: 'Folga', color: 'blue', sensitive: false },
  { value: 'ATESTADO', label: 'Atestado médico', color: 'red', sensitive: true },
  { value: 'LICENCA', label: 'Licença', color: 'grape', sensitive: true },
  { value: 'OUTRO', label: 'Outro', color: 'gray', sensitive: false },
];
export const hrAbsenceLabel = (type: HrAbsenceType) => (type === 'AUSENTE' ? 'Ausente' : (HR_ABSENCE_TYPES.find((t) => t.value === type)?.label ?? type));

export type HrAbsenceStatus = 'PENDING' | 'APPROVED' | 'DENIED' | 'CANCELED';
export const HR_ABSENCE_STATUS: Record<HrAbsenceStatus, { label: string; color: string }> = {
  PENDING: { label: 'Aguardando aprovação', color: 'yellow' },
  APPROVED: { label: 'Aprovada', color: 'green' },
  DENIED: { label: 'Recusada', color: 'red' },
  CANCELED: { label: 'Cancelada', color: 'gray' },
};

export const HR_LIMITS = { name: 80, text: 80, note: 1000, phone: 30 } as const;

export interface HrPerson {
  id: string;
  name: string;
  /** E-mail de login no Zunogrid (liga a pessoa ao usuário: "eu" e o gestor que aprova). */
  email: string | null;
  jobTitle: string;
  department: string;
  managerId: string | null;
  /** AAAA-MM-DD. */
  startDate: string | null;
  /** MM-DD (sem ano). */
  birthday: string | null;
  phone: string;
  location: string;
  /** Só para o Administrador do app (null para os outros). */
  contract: HrContract | null;
  active: boolean;
  /** AAAA-MM-DD (desligadas). */
  endDate: string | null;
}

export interface HrAbsence {
  id: string;
  personId: string;
  type: HrAbsenceType;
  /** AAAA-MM-DD, inclusive. */
  start: string;
  end: string;
  status: HrAbsenceStatus;
  /** Vazio para quem não vê o motivo. */
  note: string;
  decisionNote: string;
  requestedBy: string;
  decidedBy: string;
  createdAt: string;
  /** Quem pode aprovar/recusar (gestor da pessoa ou Administrador). */
  canDecide: boolean;
  /** Quem pediu (ou o Administrador) cancela enquanto não terminou. */
  canCancel: boolean;
}

export interface HrOverview {
  people: HrPerson[];
  /** Ausências do ano pedido (as que encostam nele): aprovadas de todos; pendentes/recusadas só de quem pode ver. */
  absences: HrAbsence[];
  year: number;
  /** Minha ficha (pelo e-mail de login), se houver. */
  meId: string | null;
  /** Administrador do app: cadastra pessoas e aprova qualquer ausência. */
  canManage: boolean;
}

export interface HrPersonInput {
  id: string | null;
  name: string;
  email: string | null;
  jobTitle: string;
  department: string;
  managerId: string | null;
  startDate: string | null;
  birthday: string | null;
  phone: string;
  location: string;
  contract: HrContract;
  active: boolean;
  endDate: string | null;
}

export interface HrAbsenceInput {
  /** Vazio = a minha ficha. Para outra pessoa: Administrador (já entra aprovada). */
  personId: string | null;
  type: Exclude<HrAbsenceType, 'AUSENTE'>;
  start: string;
  end: string;
  note: string;
}

/** Dias corridos entre duas datas AAAA-MM-DD, inclusive. */
export function hrDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000) + 1;
}

/** Anos completos de casa em `today`. */
export function hrYearsOfService(startDate: string, today: string): number {
  const [y1, m1, d1] = startDate.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = today.split('-').map(Number) as [number, number, number];
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0);
}
