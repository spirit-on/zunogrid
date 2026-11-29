import type { AttachmentInfo } from './attachments';

/**
 * App RH: diretório de pessoas da org (cargo, departamento, filial, gestor, admissão, aniversário), organograma (pelo
 * gestor), perfil profissional (skills, formação, experiência, links, currículo; a própria pessoa edita), alocação
 * em projetos do Kanban e ausências com aprovação. Aniversário só dia e mês (sem ano); nada de documentos ou salário.
 * Dados pessoais (contato pessoal, endereço, contato de emergência) só para a pessoa e o Administrador do app. Motivo
 * sensível (atestado, licença) aparece só como "Ausente" para quem não é a pessoa, o gestor dela ou o Administrador.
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

export const HR_LIMITS = {
  name: 80,
  text: 80,
  note: 1000,
  phone: 30,
  about: 2000,
  description: 1000,
  url: 300,
  skills: 60,
  education: 20,
  experience: 30,
  links: 10,
  allocations: 20,
  catalog: 300,
} as const;

/* ------------------------------------------------------------------ estrutura (Administrador do app) */

export type HrCatalogKind = 'DEPARTMENT' | 'BRANCH' | 'SKILL';
export const HR_CATALOG_KINDS: { value: HrCatalogKind; label: string; plural: string; detail: string }[] = [
  { value: 'DEPARTMENT', label: 'Departamento', plural: 'Departamentos', detail: 'Descrição' },
  { value: 'BRANCH', label: 'Filial', plural: 'Filiais', detail: 'Cidade / UF' },
  { value: 'SKILL', label: 'Skill', plural: 'Skills', detail: 'Categoria' },
];

export interface HrCatalogItem {
  id: string;
  kind: HrCatalogKind;
  name: string;
  /** Departamento: descrição; filial: cidade/UF; skill: categoria. */
  detail: string;
  /** Departamento dentro de outro. */
  parentId: string | null;
  /** Departamento: quem lidera (ficha). */
  headId: string | null;
}

export interface HrCatalogInput {
  id: string | null;
  kind: HrCatalogKind;
  name: string;
  detail: string;
  parentId: string | null;
  headId: string | null;
}

/* ------------------------------------------------------------------ perfil profissional (a pessoa edita) */

export const HR_SKILL_LEVELS = [
  { value: 1, label: 'Básico' },
  { value: 2, label: 'Intermediário' },
  { value: 3, label: 'Avançado' },
  { value: 4, label: 'Especialista' },
] as const;
export type HrSkillLevel = 1 | 2 | 3 | 4;

export interface HrSkill {
  name: string;
  level: HrSkillLevel;
}

export type HrDegree = 'MEDIO' | 'TECNICO' | 'GRADUACAO' | 'POS' | 'MBA' | 'MESTRADO' | 'DOUTORADO' | 'CURSO' | 'CERTIFICACAO' | 'IDIOMA';
export const HR_DEGREES: { value: HrDegree; label: string }[] = [
  { value: 'MEDIO', label: 'Ensino médio' },
  { value: 'TECNICO', label: 'Técnico' },
  { value: 'GRADUACAO', label: 'Graduação' },
  { value: 'POS', label: 'Pós-graduação' },
  { value: 'MBA', label: 'MBA' },
  { value: 'MESTRADO', label: 'Mestrado' },
  { value: 'DOUTORADO', label: 'Doutorado' },
  { value: 'CURSO', label: 'Curso livre' },
  { value: 'CERTIFICACAO', label: 'Certificação' },
  { value: 'IDIOMA', label: 'Idioma' },
];

export interface HrEducation {
  institution: string;
  course: string;
  degree: HrDegree;
  /** AAAA-MM ou vazio. */
  start: string;
  /** AAAA-MM; vazio = em andamento. */
  end: string;
}

export interface HrExperience {
  company: string;
  role: string;
  start: string;
  /** Vazio = atual. */
  end: string;
  description: string;
}

export type HrLinkKind = 'LINKEDIN' | 'GITHUB' | 'INSTAGRAM' | 'PORTFOLIO' | 'LATTES' | 'OUTRO';
export const HR_LINK_KINDS: { value: HrLinkKind; label: string }[] = [
  { value: 'LINKEDIN', label: 'LinkedIn' },
  { value: 'GITHUB', label: 'GitHub' },
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'PORTFOLIO', label: 'Portfólio' },
  { value: 'LATTES', label: 'Lattes' },
  { value: 'OUTRO', label: 'Outro' },
];

export interface HrLink {
  kind: HrLinkKind;
  url: string;
}

export interface HrProfessional {
  about: string;
  skills: HrSkill[];
  education: HrEducation[];
  experience: HrExperience[];
  links: HrLink[];
}

/* ------------------------------------------------------------------ dados pessoais (pessoa e Administrador) */

export interface HrAddress {
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export interface HrPersonal {
  personalEmail: string;
  personalPhone: string;
  address: HrAddress;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelation: string;
}

export const emptyHrAddress = (): HrAddress => ({ zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' });
export const emptyHrPersonal = (): HrPersonal => ({ personalEmail: '', personalPhone: '', address: emptyHrAddress(), emergencyName: '', emergencyPhone: '', emergencyRelation: '' });
export const emptyHrProfessional = (): HrProfessional => ({ about: '', skills: [], education: [], experience: [], links: [] });

/* ------------------------------------------------------------------ projetos (Kanban) */

export interface HrAllocation {
  /** Projeto do app Kanban. */
  projectId: string;
  /** Papel no projeto (texto livre). */
  role: string;
  /** Dedicação em % (vazio = não informada). */
  percent: number | null;
}

export interface HrPerson {
  id: string;
  name: string;
  /** E-mail de login no Zunogrid (liga a pessoa ao usuário: "eu" e o gestor que aprova). */
  email: string | null;
  jobTitle: string;
  /** Texto livre (fichas antigas); o departamento do catálogo vem em `departmentId`. */
  department: string;
  departmentId: string | null;
  branchId: string | null;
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
  /** Nomes das skills (filtro e busca); níveis na ficha. */
  skills: string[];
  allocations: HrAllocation[];
}

/** Ficha completa (`getHrPerson`). */
export interface HrPersonDetail extends HrPerson {
  professional: HrProfessional;
  /** null = não pode ver (só a pessoa e o Administrador). */
  personal: HrPersonal | null;
  /** Currículo e documentos do perfil (anexos com dono `rh`); null = não pode ver (pessoa, gestor e Administrador). */
  files: AttachmentInfo[] | null;
  /** É a minha ficha ou sou Administrador: edita o perfil profissional e os dados pessoais. */
  canEditSelf: boolean;
  canManage: boolean;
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
  /** Departamentos, filiais e skills sugeridas. */
  catalog: HrCatalogItem[];
  /** Administrador do app: cadastra pessoas e aprova qualquer ausência. */
  canManage: boolean;
}

export interface HrPersonInput {
  id: string | null;
  name: string;
  email: string | null;
  jobTitle: string;
  department: string;
  departmentId: string | null;
  branchId: string | null;
  managerId: string | null;
  startDate: string | null;
  birthday: string | null;
  phone: string;
  location: string;
  contract: HrContract;
  active: boolean;
  endDate: string | null;
  allocations: HrAllocation[];
  /** Ficha nova: o Administrador já pode preencher; ao editar, null mantém o que estava. */
  personal: HrPersonal | null;
  professional: HrProfessional | null;
}

/** O que a própria pessoa (ou o Administrador) edita na ficha. */
export interface HrSelfInput {
  personal: HrPersonal;
  professional: HrProfessional;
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
