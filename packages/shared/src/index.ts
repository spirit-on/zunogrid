/**
 * Tipos compartilhados entre front (apps/web) e back (apps/server).
 *
 * Tudo que trafega por google.script.run precisa ser serializável:
 * primitivos, arrays e objetos simples. Datas vão como string ISO.
 */

import type { AttachmentDownload, AttachmentInfo, AttachmentUpload } from './attachments';
import type { Contact, ContactInput, ContactSummary, ContactTag, TagColor } from './contacts';
import type {
  CrmBoard,
  CrmStage,
  CrmStageInput,
  CrmTag,
  CrmTaskItem,
  Deal,
  DealHistoryEntry,
  DealInput,
  DealMoveInput,
  DealSummary,
  DealTaskInput,
} from './crm';
import type {
  FormResponse,
  FormTemplate,
  FormTemplateInput,
  PublicForm,
  PublicFormAnswers,
  PublicFormFile,
  PublicFormUpload,
} from './forms';
import type { Wheel, WheelInput, WheelList } from './wheels';
import type { DocItem, DocItemInput, DocItemPatch, DocOpen, DocSync } from './docs';
import type {
  ChatChannelInput,
  ChatConversation,
  ChatHistory,
  ChatInbox,
  ChatNotify,
  ChatPresenceState,
  ChatPushSubscription,
  ChatSendInput,
  ChatSync,
  ChatCallStatus,
  ChatUploadRequest,
  ChatUploadTicket,
} from './chat';
import type { Quiz, QuizGameSummary, QuizInput, QuizList, QuizView } from './quiz';
import type { GuestJoin, LiveInvite, LiveKind, LiveShare } from './live';
import type { Meeting, MeetingGuestEntry, MeetingInput, MeetingInvite, MeetingJoin, MeetingList } from './meet';
import type { HrAbsence, HrAbsenceInput, HrCatalogInput, HrCatalogItem, HrOverview, HrPerson, HrPersonDetail, HrPersonInput, HrSelfInput } from './hr';
import type { ProfileInput, UserProfile } from './profile';
import type { NotificationPrefs, NotificationsPage } from './notifications';
import type { AgendaConflict, AgendaEvent, AgendaEventInput, AgendaResponse, AgendaView } from './agenda';
import type { FlowActivity, FlowAudience, FlowBlock, FlowChannel, FlowChannelInput, FlowDefinition, FlowImportResult, FlowInput, FlowLead, FlowLeadState, FlowSources, FlowSummary } from './flow';
import type { PerfCycleDetail, PerfCycleInput, PerfCycleStatus, PerfEvaluation, PerfFeedback, PerfFeedbackInput, PerfGoal, PerfHome, PerfPersonView, PerfRequest, PerfReview, PerfCycle } from './performance';
import type { FeedComment, FeedPage, FeedPost, FeedPostInput } from './feed';
import type { OkrCheckInInput, OkrCycle, OkrKeyResultInput, OkrObjective, OkrObjectiveDetail, OkrObjectiveInput, OkrOverview } from './okrs';
import type { KanbanBoard, KanbanConfig, KanbanItem, KanbanItemInput, KanbanItemPatch, KanbanItemSummary, KanbanMoveInput } from './kanban';
import type { PokerPoll, PokerRoom, PokerRoomInput, PokerRoomSummary } from './poker';
import type { RetroActionInput, RetroActionItem, RetroBoard, RetroInput, RetroPhase, RetroPoll, RetroSettings, RetroSummary } from './retro';

/**
 * Papel global no Zunogrid (coluna `papel` da aba usuarios).
 * OWNER e ADMIN administram o Zunogrid (ex.: criam e editam projetos); MEMBER é o padrão.
 */
export type UserRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface CurrentUser {
  email: string;
  name: string;
  role: UserRole;
}

/** OWNER/ADMIN do Zunogrid: criam e editam organizações e enxergam todas. O servidor aplica a mesma regra. */
export const isGlobalManager = (role: UserRole) => role === 'OWNER' || role === 'ADMIN';

/**
 * Mensagem padrão de sessão inválida/expirada. O front a reconhece para deslogar e voltar ao login.
 * Não mude o texto sem mudar os dois lados (é a forma de sinalizar isso pelo google.script.run).
 */
export const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre de novo.';

/**
 * Sessão autenticada. A identidade vem do Firebase Auth (o token dele acompanha cada chamada); `token` sobrou do
 * Apps Script e não vale nada (as funções protegidas ainda o recebem como 1º argumento e o ignoram).
 */
export interface AuthSession {
  token: string;
  user: CurrentUser;
  /** ISO 8601 */
  expiresAt: string;
}

export interface PasswordLoginInput {
  email: string;
  password: string;
}

export interface PasswordResetRequestInput {
  email: string;
}

export interface PasswordResetInput {
  email: string;
  /** Código de 6 dígitos enviado por e-mail. */
  code: string;
  newPassword: string;
}

/** Usuário do Zunogrid, na tela Usuários. */
export interface ManagedUser {
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  /** Já criou a senha (fez o primeiro acesso). */
  passwordSet: boolean;
  createdAt: string;
  lastLoginAt: string;
  /** Bloqueio de login vigente (senhas erradas seguidas): `until` = ISO do fim; total = só destrava em Usuários ou redefinindo a senha. */
  lock: { until: string | null; total: boolean } | null;
}

export interface UserInput {
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
}

export const USER_LIMITS = { name: 80 } as const;

/** Regras de senha, aplicadas no front (UX) e no back (garantia). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const RESET_CODE_LENGTH = 6;

/* ------------------------------------------------- Organizações e projetos */

/**
 * Hierarquia: Organização > Projetos. Organizações e projetos têm a mesma "cara": nome, chave e logo.
 * A chave da organização é única no Zunogrid; a do projeto, única dentro da organização.
 */
export interface EntityInput {
  name: string;
  key: string;
  /** Imagem quadrada como data URL (png/webp/jpeg), ou null. */
  logo: string | null;
}

/* -------------------------------------------------------------------- Apps */

/**
 * Apps (módulos) de cada organização, como no Odoo. O catálogo vive aqui; a organização guarda só quais
 * estão desligados (coluna `apps_desligados`), então um app novo nasce ligado em todas as orgs.
 */
export const APP_IDS = ['projetos', 'contatos', 'crm', 'formularios', 'produtos', 'financeiro', 'rh', 'desempenho', 'flow', 'agenda', 'documentos', 'conversas', 'reunioes', 'okrs', 'assinar', 'roleta', 'retro', 'poker', 'quiz'] as const;
export type AppId = (typeof APP_IDS)[number];

/** Categorias da loja de aplicativos, na ordem da barra lateral. */
export const APP_CATEGORIES = [
  { id: 'vendas', name: 'Vendas' },
  { id: 'financeiro', name: 'Financeiro' },
  { id: 'produtividade', name: 'Produtividade' },
  { id: 'pessoas', name: 'Recursos Humanos' },
  { id: 'dinamicas', name: 'Dinâmicas de time' },
] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number]['id'];

export interface AppDefinition {
  id: AppId;
  name: string;
  /** Uma linha, no card. */
  description: string;
  category: AppCategory;
  /** Texto do "Saiba mais". */
  details: string;
  /** O que o app faz (ou vai fazer, se `soon`). */
  features: string[];
  /** `soon`: aparece no lançador com uma tela "em breve". */
  status: 'ready' | 'soon';
}

/** Na ordem em que aparecem no lançador. */
export const APPS: readonly AppDefinition[] = [
  {
    id: 'projetos',
    name: 'Kanban',
    description: 'Quadros Kanban por projeto: épicos, histórias, tarefas e subtarefas.',
    category: 'produtividade',
    details:
      'Cada projeto vira um quadro com itens numerados (SHV-12): colunas e tipos configuráveis, épicos, subtarefas, comentários com menção, anexos, marcadores e histórico.',
    features: [
      'Quadro com arrastar (e "Mover" no celular)',
      'Épicos, histórias, tarefas, bugs e subtarefas',
      'Colunas, tipos e marcadores configuráveis',
      'Comentários com @menção, anexos e histórico',
      'Lista (backlog) com filtros',
    ],
    status: 'ready',
  },
  {
    id: 'contatos',
    name: 'Contatos',
    description: 'Pessoas e empresas com quem a organização se relaciona.',
    category: 'vendas',
    details: 'O cadastro único de pessoas e empresas da organização, que os outros apps (como o CRM) usam.',
    features: [
      'Pessoas ligadas às suas empresas',
      'CPF e CNPJ validados',
      'Endereço preenchido pelo CEP',
      'Marcadores coloridos',
      'Busca, filtros e colunas à sua escolha',
    ],
    status: 'ready',
  },
  {
    id: 'crm',
    name: 'CRM',
    description: 'Rastreie oportunidades e feche negócios.',
    category: 'vendas',
    details: 'Acompanhe cada oportunidade do primeiro contato ao fechamento, num funil em etapas.',
    features: [
      'Funil em colunas, arrastando entre etapas',
      'Etapas e probabilidades configuráveis',
      'Oportunidades ligadas aos contatos',
      'Receita, previsão de fechamento e responsáveis',
      'Histórico com notas, motivo de perda e anexos',
      'Campanha, meio e origem de cada oportunidade',
    ],
    status: 'ready',
  },
  {
    id: 'formularios',
    name: 'Formulários',
    description: 'Monte formulários e receba respostas por link.',
    category: 'produtividade',
    details: 'Crie formulários do seu jeito, compartilhe um link e acompanhe as respostas, sem o cliente precisar de conta.',
    features: [
      'Perguntas de texto, escolha, data, CPF/CNPJ e arquivo',
      'Link aberto para qualquer pessoa responder',
      'Links individuais enviados das oportunidades do CRM',
      'Resumo das respostas com gráficos e exportação em CSV',
    ],
    status: 'ready',
  },
  {
    id: 'produtos',
    name: 'Produtos',
    description: 'Catálogo de produtos e serviços.',
    category: 'vendas',
    details: 'Tudo o que a organização vende ou compra, num catálogo só.',
    features: ['Produtos e serviços', 'Preço e unidade', 'Categorias'],
    status: 'soon',
  },
  {
    id: 'financeiro',
    name: 'Financeiro',
    description: 'Contas a pagar e a receber, faturas e fluxo de caixa.',
    category: 'financeiro',
    details: 'O dinheiro da organização entrando e saindo, com vencimentos à vista.',
    features: ['Contas a pagar e a receber', 'Faturas', 'Fluxo de caixa'],
    status: 'soon',
  },
  {
    id: 'rh',
    name: 'RH',
    description: 'Pessoas, organograma, perfil profissional, projetos e ausências.',
    category: 'pessoas',
    details:
      'O diretório de quem trabalha na organização (cargo, departamento, filial, gestor, admissão, contato), o organograma em mapa mental, o perfil profissional que cada um completa (skills, formação, experiência, redes, currículo), os dados pessoais com sigilo, os projetos de cada pessoa, os aniversariantes e o tempo de casa, e as ausências com pedido e aprovação do gestor.',
    features: [
      'Diretório com busca por departamento, filial e skill',
      'Organograma em mapa mental pelo gestor de cada um',
      'Perfil profissional e currículo (a própria pessoa edita)',
      'Departamentos, filiais e skills da organização',
      'Quem está em cada projeto do Kanban, com dedicação',
      'Aniversariantes e tempo de casa do mês',
      'Pedido de férias e folgas com aprovação',
      'Agenda de quem está fora (motivo sensível fica oculto)',
    ],
    status: 'ready',
  },
  {
    id: 'desempenho',
    name: 'Desempenho',
    description: 'Avaliação 180°, metas de cada pessoa, feedbacks e Client input.',
    category: 'pessoas',
    details:
      'Ciclos de avaliação em que cada pessoa define as próprias metas, se autoavalia e é avaliada pelo gestor (180°) nos pilares da organização, numa escala de 4 conceitos (Supera, Atende, Abaixo do esperado, Insatisfatório). No dia a dia, feedbacks de elogio e de melhoria, pedidos de feedback para colegas e o Client input (o que o cliente disse da pessoa), tudo na ficha do RH. Precisa do app RH.',
    features: [
      'Ciclos com metas, autoavaliação e avaliação do gestor',
      'Escala de 4 conceitos nos pilares e nas metas',
      'Resultado liberado ao encerrar o ciclo',
      'Feedback contínuo e pedidos de feedback',
      'Client input na ficha da pessoa',
    ],
    status: 'ready',
  },
  {
    id: 'flow',
    name: 'Flow',
    description: 'Automações: prospecção ativa por WhatsApp e e-mail com follow-up.',
    category: 'vendas',
    details:
      'Monte fluxos de prospecção ativa: escolha o público (lista colada, contatos por marcador ou oportunidades do CRM), escreva a jornada com variações de texto e follow-ups, e deixe o Flow mandar no ritmo certo (ex.: 10 pessoas novas por dia, uma a cada 2 minutos, só em horário comercial). Quem responde sai da jornada na hora e você é avisado; quem pede para sair nunca mais recebe.',
    features: [
      'WhatsApp pela uazapi (conecte a sua instância) e e-mail',
      'Público da lista colada, dos Contatos ou do CRM',
      'Jornada com follow-ups, variações de texto e variáveis ({{primeiro_nome}})',
      'Ritmo: pessoas novas por dia, intervalo e horário de envio',
      'Para ao responder, com aviso no celular e nota na oportunidade',
      'Lista "Não contatar" de quem pediu para sair',
    ],
    status: 'ready',
  },
  {
    id: 'agenda',
    name: 'Agenda',
    description: 'Eventos e reuniões com convite, conflito de agenda e lembrete.',
    category: 'produtividade',
    details:
      'A agenda da organização: marque eventos com gente da org e de fora (obrigatórios ou opcionais), veja os conflitos de horário antes de marcar, receba as respostas (vai, talvez, não vai ou outro horário), crie a sala de reunião junto, veja a agenda dos colegas e abra tudo no seu calendário (Google, Outlook, Apple) pelo arquivo .ics.',
    features: [
      'Convites com resposta e sugestão de outro horário',
      'Aviso de conflito de agenda',
      'Participantes obrigatórios, opcionais e de fora da org',
      'Lembrete por notificação no celular e no computador',
      'Arquivo .ics e link para o Google Agenda',
      'Agenda dos colegas (evento privado aparece como "Ocupado")',
    ],
    status: 'ready',
  },
  {
    id: 'documentos',
    name: 'Documentos',
    description: 'Documentos do time no estilo Notion, com edição simultânea.',
    category: 'produtividade',
    details:
      'Páginas da organização numa árvore, com subpáginas, e páginas privadas só suas. O editor por blocos (Zuno Docs) deixa várias pessoas escreverem na mesma página ao mesmo tempo.',
    features: ['Páginas e subpáginas', 'Edição simultânea com cursores', 'Páginas privadas', 'Imagens e sumário'],
    status: 'ready',
  },
  {
    id: 'conversas',
    name: 'Conversas',
    description: 'Canais, conversas diretas e mídias do time, com avisos no celular.',
    category: 'produtividade',
    details:
      'A comunicação interna da organização: canais públicos e privados, conversas diretas, fotos, vídeos, áudios e documentos, com quem está online e notificações no computador e no celular.',
    features: ['Canais públicos e privados', 'Conversas diretas e em grupo', 'Fotos, vídeos, áudios e documentos', 'Reações, respostas e menções', 'Online, ausente e não perturbe', 'Notificações e resumo por e-mail'],
    status: 'ready',
  },
  {
    id: 'reunioes',
    name: 'Reuniões',
    description: 'Chamadas de voz e vídeo, com fundo desfocado e link para quem é de fora.',
    category: 'produtividade',
    details:
      'Salas de reunião da organização e "Reunião agora" num toque: vídeo, áudio e compartilhamento de tela, desfoque ou imagem de fundo, e um link para convidar clientes, que esperam na sala de espera até alguém aceitar.',
    features: ['Salas fixas e reunião na hora', 'Vídeo, áudio e compartilhar tela', 'Desfoque e imagem de fundo', 'Link para convidados com sala de espera', 'Até 16 pessoas por chamada'],
    status: 'ready',
  },
  {
    id: 'okrs',
    name: 'OKRs',
    description: 'Roadmap executivo: objetivos, resultados-chave e check-ins por ciclo.',
    category: 'produtividade',
    details:
      'Defina os objetivos de cada ciclo (empresa, times e pessoas, alinhados entre si), os resultados-chave que dizem se cada objetivo foi atingido e acompanhe com check-ins de progresso e confiança. O roadmap mostra os ciclos lado a lado.',
    features: [
      'Ciclos (trimestre, semestre ou o que fizer sentido)',
      'Objetivos da empresa, dos times e pessoais, alinhados',
      'Resultados-chave com meta numérica, %, valor ou marco',
      'Check-ins com confiança e histórico',
      'Roadmap dos ciclos',
    ],
    status: 'ready',
  },
  {
    id: 'assinar',
    name: 'Assinar',
    description: 'Envio de documentos para assinatura.',
    category: 'produtividade',
    details: 'Mande documentos para assinar e acompanhe quem já assinou.',
    features: ['Envio para assinatura', 'Acompanhamento de quem já assinou', 'Documento assinado guardado'],
    status: 'soon',
  },
  {
    id: 'roleta',
    name: 'Roleta',
    description: 'Sorteie nomes numa roleta: reuniões, brindes e dinâmicas.',
    category: 'dinamicas',
    details: 'Monte listas de nomes, gire a roleta e veja quem saiu. Bom para escolher quem fala primeiro, sortear brindes ou dividir tarefas.',
    features: [
      'Listas salvas para usar de novo',
      'Membros da organização com um toque',
      'Tirar da roleta quem já saiu',
      'Últimos resultados guardados',
      'Modo tela cheia para apresentar',
    ],
    status: 'ready',
  },
  {
    id: 'retro',
    name: 'Retrospectiva',
    description: 'O time escreve, vota e decide o que melhorar.',
    category: 'dinamicas',
    details: 'Conduza a retrospectiva do time num quadro ao vivo: cada um escreve seus cartões, todos votam no que mais importa e as ações saem com responsável e prazo.',
    features: [
      'Modelos de colunas prontos',
      'Cartões escondidos até a votação',
      'Votos limitados por pessoa',
      'Cronômetro para o time inteiro',
      'Ações com responsável e prazo',
      'Quem está no quadro agora',
    ],
    status: 'ready',
  },
  {
    id: 'poker',
    name: 'Planning Poker',
    description: 'Estimem as histórias juntos, votando com cartas.',
    category: 'dinamicas',
    details: 'Cada um escolhe sua carta sem ver a dos outros; quem conduz revela todas de uma vez. O time conversa sobre as diferenças e fecha a estimativa de cada história.',
    features: [
      'Baralhos Fibonacci, camisetas ou do seu jeito',
      'Votos escondidos até revelar',
      'Média, consenso e estimativa sugerida',
      'Lista de histórias com as estimativas',
      'Quem já votou, ao vivo',
    ],
    status: 'ready',
  },
  {
    id: 'quiz',
    name: 'Quiz',
    description: 'Perguntas e respostas ao vivo, com ranking.',
    category: 'dinamicas',
    details: 'Monte um quiz e jogue com o time: todos respondem ao mesmo tempo pelo celular, acertar rápido vale mais pontos e o ranking aparece a cada pergunta.',
    features: [
      'Perguntas de 2 a 4 alternativas',
      'Tempo por pergunta',
      'Pontos por acerto e rapidez',
      'Ranking a cada pergunta e pódio no fim',
      'Quizzes salvos para jogar de novo',
    ],
    status: 'ready',
  },
];

export const isAppId = (value: unknown): value is AppId => typeof value === 'string' && (APP_IDS as readonly string[]).includes(value);

/** Papel num app da organização. No banco: ADMIN, EDITOR, LEITOR. */
export type AppRole = 'ADMIN' | 'EDITOR' | 'VIEWER';
export const APP_ROLES: readonly AppRole[] = ['ADMIN', 'EDITOR', 'VIEWER'];
export const isAppRole = (value: unknown): value is AppRole => typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value);
export const APP_ROLE_LABELS: Record<AppRole, string> = { ADMIN: 'Administrador', EDITOR: 'Editor', VIEWER: 'Leitor' };
const APP_ROLE_RANK: Record<AppRole, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };
/** O papel alcança o mínimo pedido (ADMIN > EDITOR > VIEWER). */
export const atLeast = (role: AppRole, min: AppRole) => APP_ROLE_RANK[role] >= APP_ROLE_RANK[min];

/**
 * Papel padrão de quem é membro de uma organização (aba membros_organizacao). ADMIN = admin da org (gerencia
 * membros e apps e é Administrador em todos os apps); EDITOR/VIEWER valem em todo app sem exceção.
 */
export type OrgRole = AppRole;
/** Acesso a um app: um papel, ou `NONE` (o app some para a pessoa e o servidor recusa). No banco: NENHUM. */
export type AppAccessLevel = AppRole | 'NONE';
export const APP_ACCESS_LEVELS: readonly AppAccessLevel[] = ['NONE', 'VIEWER', 'EDITOR', 'ADMIN'];
export const isAppAccessLevel = (value: unknown): value is AppAccessLevel => value === 'NONE' || isAppRole(value);
export const APP_ACCESS_LABELS: Record<AppAccessLevel, string> = { NONE: 'Sem acesso', ...APP_ROLE_LABELS };
/** Exceções por app ao papel padrão (inclusive "sem acesso"). */
export type AppRoleExceptions = Partial<Record<AppId, AppAccessLevel>>;

/**
 * Perfil de acesso (cargo) da organização: o acesso padrão aos apps e as exceções por app. Membro com perfil segue o
 * perfil; as exceções do próprio membro ainda valem por cima. Admin da org e OWNER/ADMIN global: tudo, sempre.
 */
export interface AccessProfile {
  id: string;
  name: string;
  description: string;
  defaultAccess: AppAccessLevel;
  apps: AppRoleExceptions;
  /** Quantos membros usam. */
  members: number;
}

export interface AccessProfileInput {
  id: string | null;
  name: string;
  description: string;
  defaultAccess: AppAccessLevel;
  apps: AppRoleExceptions;
}

export const ACCESS_PROFILE_LIMITS = { name: 60, description: 200, perOrg: 50 } as const;

export interface Organization {
  /** Identificador fixo (use este em vínculos; a chave pode mudar). */
  id: string;
  key: string;
  name: string;
  logo: string | null;
  /** ISO 8601 */
  createdAt: string;
  updatedAt: string;
  /** Papel do usuário logado nesta organização (null: não é membro, mas enxerga por ser OWNER/ADMIN global). */
  myRole: OrgRole | null;
  /** Se o usuário logado gerencia a organização: membros e apps (loja). */
  canManage: boolean;
  /** Apps ligados nesta organização, na ordem do catálogo. */
  apps: AppId[];
  /** Papel efetivo do usuário logado em cada app (padrão + exceção; admin da org e OWNER/ADMIN global: ADMIN). */
  appRoles: Record<AppId, AppRole>;
  /** Apps instalados que o usuário logado não acessa (perfil ou exceção "sem acesso"): somem do menu dele. */
  blockedApps: AppId[];
  /** Apps desinstalados com dados à espera de serem apagados: id → quando (ISO). Reinstalar antes devolve tudo. */
  appRemovals: Partial<Record<AppId, string>>;
}

/** O que é apagado ao desinstalar (vencido o prazo), para a confirmação da loja. */
export const APP_DATA_SUMMARY: Partial<Record<AppId, string>> = {
  projetos: 'os projetos e os quadros (itens, comentários, histórico e anexos)',
  okrs: 'os ciclos, objetivos, resultados-chave e check-ins',
  desempenho: 'os ciclos, as avaliações, os feedbacks e os pedidos de feedback',
  agenda: 'os eventos e os convites',
  flow: 'os fluxos, os canais conectados, as pessoas de cada fluxo e a lista "Não contatar"',
  rh: 'as fichas das pessoas (com currículos), a estrutura (departamentos, filiais e skills) e as ausências',
  contatos: 'os contatos e marcadores',
  crm: 'o funil, as oportunidades, tarefas, histórico, anexos e os formulários enviados pelas oportunidades',
  formularios: 'os formulários, as respostas do link aberto e os arquivos enviados',
  roleta: 'as roletas e os resultados',
  retro: 'as retrospectivas, cartões e ações',
  poker: 'as salas, histórias e estimativas',
  quiz: 'os quizzes e as partidas',
  documentos: 'todas as páginas, inclusive as privadas, e as imagens delas',
  conversas: 'os canais, as conversas diretas, as mensagens e todas as mídias enviadas',
  reunioes: 'as salas de reunião e os links de convidados',
};

/** O que outro app deixa de fazer sem este (aviso na confirmação de desinstalar). */
/** Apps que precisam de outro para funcionar: a loja instala junto (e o servidor recusa sem). */
export const APP_REQUIRES: Partial<Record<AppId, AppId[]>> = {
  desempenho: ['rh'],
};

/**
 * Pacotes da loja: instalam vários apps de uma vez (só os prontos; os "em breve" entram quando ficarem prontos). Um
 * app pode estar em mais de um pacote.
 */
export interface AppBundle {
  id: string;
  name: string;
  description: string;
  apps: AppId[];
}
export const APP_BUNDLES: readonly AppBundle[] = [
  { id: 'pessoas', name: 'Gestão de Pessoas', description: 'Cadastro de pessoas, organograma, avaliação de desempenho, feedbacks e metas.', apps: ['rh', 'desempenho', 'okrs'] },
  { id: 'comunicacao', name: 'Comunicação', description: 'Chat, feed, chamadas e documentos do time.', apps: ['conversas', 'reunioes', 'documentos'] },
  { id: 'comercial', name: 'Comercial', description: 'Contatos, funil de vendas, formulários e prospecção automática.', apps: ['contatos', 'crm', 'formularios', 'flow'] },
  { id: 'projetos', name: 'Projetos e Agilidade', description: 'Kanban, metas, retrospectivas e estimativas.', apps: ['projetos', 'okrs', 'retro', 'poker'] },
  { id: 'dinamicas', name: 'Dinâmicas de time', description: 'Sorteios, quizzes, retrospectivas e planning poker.', apps: ['roleta', 'quiz', 'retro', 'poker'] },
];

export const APP_DEPENDENTS: Partial<Record<AppId, string>> = {
  rh: 'O Desempenho para de funcionar (as pessoas e os gestores vêm do RH).',
  contatos: 'O CRM deixa de mostrar e escolher o contato das oportunidades.',
  formularios: 'O CRM deixa de enviar formulários pelas oportunidades.',
};

/** Dias entre desinstalar um app e apagar os dados dele (o prazo de arrependimento). */
export const APP_REMOVAL_DAYS = 30;

export interface Project {
  id: string;
  organizationId: string;
  key: string;
  name: string;
  logo: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrgMember {
  email: string;
  name: string;
  /** Papel padrão. */
  role: OrgRole;
  /** Exceções por app. */
  apps: AppRoleExceptions;
  /** Perfil de acesso (cargo), ou null. */
  profileId: string | null;
  /** false se o usuário foi desativado na aba usuarios (continua na lista, mas não entra). */
  active: boolean;
  /** Ainda não definiu a senha (convite de primeiro acesso pendente). */
  pending: boolean;
}

export interface OrgMemberInput {
  email: string;
  /** Nome, para quem ainda não está no Zunogrid (vazio: a parte antes do @). */
  name?: string;
  role: OrgRole;
  apps: AppRoleExceptions;
  profileId: string | null;
}

export const ENTITY_NAME_MIN_LENGTH = 2;
export const ENTITY_NAME_MAX_LENGTH = 60;
/** Chave: começa com letra; depois letras ou dígitos; 2 a 10 caracteres; maiúsculas. */
export const ENTITY_KEY_PATTERN = '^[A-Z][A-Z0-9]{1,9}$';
export const ENTITY_KEY_MAX_LENGTH = 10;
/** Limite do data URL do logo (uma célula do Sheets guarda até 50 mil caracteres). */
export const ENTITY_LOGO_MAX_CHARS = 45_000;
export const ENTITY_LOGO_PATTERN = '^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$';

/**
 * Sugere uma chave a partir do nome: iniciais de cada palavra (várias palavras) ou as 4 primeiras letras
 * (uma palavra). Sem acentos, maiúsculas, começando com letra. "Smart Hub Vendas" → "SHV",
 * "Marketing" → "MARK", "App 2025" → "A2025" (dígitos de palavras numéricas entram inteiros).
 */
export function suggestKey(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (!words.length) return '';
  const raw =
    words.length === 1
      ? words[0]!.slice(0, 4)
      : words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
  let key = raw.replace(/^\d+/, '');
  // Uma letra só não é chave válida (ex.: "2025 Planejamento" → "P"): completa com as letras seguintes.
  if (key.length < 2) key = words.join('').replace(/^\d+/, '').slice(0, 3);
  return key.slice(0, ENTITY_KEY_MAX_LENGTH);
}

export * from './contacts';
export * from './flowEmail';
export * from './crm';
export * from './forms';
export * from './attachments';
export * from './wheels';
export * from './retro';
export * from './poker';
export * from './quiz';
export * from './live';
export * from './docs';
export * from './chat';
export * from './meet';
export * from './kanban';
export * from './okrs';
export * from './feed';
export * from './hr';
export * from './profile';
export * from './notifications';
export * from './agenda';
export * from './flow';
export * from './performance';

/**
 * Contrato das funções do servidor chamáveis pelo front.
 * O server implementa este tipo; o wrapper apps/web/src/api o consome.
 */
export interface ServerApi {
  /**
   * Envia um código de redefinição para o e-mail, se ele pertencer a um usuário.
   * Sempre "dá certo" do ponto de vista do front, para não revelar quais e-mails existem.
   */
  requestPasswordReset(input: PasswordResetRequestInput): void;
  /**
   * Login: confere e-mail e senha (com bloqueio escalonado por conta e limite por rede) e devolve o token para
   * `signInWithCustomToken` no Firebase Auth. Pública.
   */
  signInWithPassword(input: PasswordLoginInput): { customToken: string };
  /** Troca a senha usando o código recebido por e-mail. Serve também para o primeiro acesso. */
  resetPassword(input: PasswordResetInput): void;
  /** Sessão de quem está logado no Firebase Auth, ou null se não tem cadastro ativo em `usuarios`. */
  getSession(token: string): AuthSession | null;
  logout(token: string): void;
  /** Tela Usuários (OWNER/ADMIN global). */
  listUsers(token: string): ManagedUser[];
  /** Cria ou edita (pelo e-mail). Só OWNER mexe em OWNER; ninguém se desativa nem troca o próprio papel. */
  saveUser(token: string, input: UserInput): ManagedUser;
  /** Tira o bloqueio de login (mesmas regras de `saveUser`: OWNER/ADMIN global; só OWNER mexe em OWNER). */
  unlockUser(token: string, email: string): ManagedUser;

  /* Funções protegidas: recebem o token da sessão como 1º argumento. Sessão inválida → SESSION_EXPIRED_MESSAGE. */

  /** Organizações que o usuário enxerga: as dele, ou todas para OWNER/ADMIN global. */
  listOrganizations(token: string): Organization[];
  /** Só OWNER/ADMIN global. */
  createOrganization(token: string, input: EntityInput): Organization;
  /** Só OWNER/ADMIN global. */
  updateOrganization(token: string, organizationId: string, input: EntityInput): Organization;
  /** Exclui a org e tudo dela (quem gerencia a org; `confirmKey` = a chave digitada). Sem volta. */
  deleteOrganization(token: string, organizationId: string, confirmKey: string): void;

  /** Liga só os apps listados (os demais ficam desligados). Admin da org ou OWNER/ADMIN global. */
  setOrgApps(token: string, organizationId: string, apps: AppId[]): Organization;

  /** Membros da organização (quem pode gerenciá-la). */
  listOrgMembers(token: string, organizationId: string): OrgMember[];
  /** Adiciona ou muda o papel de um membro. Quem ainda não tem cadastro ganha um e recebe convite de primeiro acesso. */
  setOrgMember(token: string, organizationId: string, input: OrgMemberInput): OrgMember;
  removeOrgMember(token: string, organizationId: string, email: string): void;
  /** Reenvia o convite de primeiro acesso a quem ainda não definiu a senha. */
  reinviteOrgMember(token: string, organizationId: string, email: string): void;
  /* Perfis de acesso (cargos) da org: quem gerencia a org cria e edita; excluir tira o perfil de quem usava. */
  listAccessProfiles(token: string, organizationId: string): AccessProfile[];
  saveAccessProfile(token: string, organizationId: string, input: AccessProfileInput): AccessProfile;
  deleteAccessProfile(token: string, organizationId: string, profileId: string): void;

  /** Projetos da organização (membros ou OWNER/ADMIN global). */
  listProjects(token: string, organizationId: string): Project[];
  /** Admin da organização ou OWNER/ADMIN global. */
  createProject(token: string, organizationId: string, input: EntityInput): Project;
  /** Admin da organização do projeto ou OWNER/ADMIN global. */
  updateProject(token: string, projectId: string, input: EntityInput): Project;

  /* App Contatos: qualquer membro da organização lê, cria e edita; excluir é só para quem gerencia a org. */

  listContacts(token: string, organizationId: string): ContactSummary[];
  getContact(token: string, contactId: string): Contact;
  createContact(token: string, organizationId: string, input: ContactInput): Contact;
  updateContact(token: string, contactId: string, input: ContactInput): Contact;
  /** Pessoas ligadas a uma empresa excluída ficam sem empresa. */
  deleteContact(token: string, contactId: string): void;

  listContactTags(token: string, organizationId: string): ContactTag[];
  /** Renomear/trocar cor/excluir marcador: quem gerencia a org. */
  updateContactTag(token: string, tagId: string, input: { name: string; color: TagColor }): ContactTag;
  /** Tira o marcador de todos os contatos. */
  deleteContactTag(token: string, tagId: string): void;

  /* App CRM: qualquer membro da organização lê, cria, edita e move; excluir e configurar é de quem gerencia. */

  /** Etapas, oportunidades (resumo), marcadores e pessoas. Na primeira vez, cria o funil padrão. */
  getCrmBoard(token: string, organizationId: string): CrmBoard;
  getDeal(token: string, dealId: string): Deal;
  createDeal(token: string, organizationId: string, input: DealInput): Deal;
  updateDeal(token: string, dealId: string, input: DealInput): Deal;
  /** Tarefas da oportunidade (qualquer membro). Devolvem a oportunidade inteira, já com o histórico. */
  addDealTask(token: string, dealId: string, input: DealTaskInput): Deal;
  updateDealTask(token: string, taskId: string, input: DealTaskInput): Deal;
  setDealTaskDone(token: string, taskId: string, done: boolean): Deal;
  /** Quem criou a tarefa ou quem gerencia a org. */
  deleteDealTask(token: string, taskId: string): Deal;
  /** Tarefas em aberto de todas as oportunidades da org (tela "Tarefas"). */
  listCrmTasks(token: string, orgId: string): CrmTaskItem[];
  /*
   * App Formulários. Todo membro da org lista, cria e edita; excluir é de quem criou ou de quem gerencia.
   * Listar não exige o app instalado (o CRM usa a lista para os links individuais).
   */
  /** Na primeira vez, cria os formulários padrão (Demonstração, Contrato). */
  listFormTemplates(token: string, orgId: string): FormTemplate[];
  /** `templateId` null = novo. */
  saveFormTemplate(token: string, orgId: string, templateId: string | null, input: FormTemplateInput): FormTemplate;
  /** Apaga o formulário e as respostas do link aberto. Links individuais já enviados continuam na oportunidade. */
  deleteFormTemplate(token: string, templateId: string): void;
  /** Liga/desliga o link aberto. */
  setFormAccepting(token: string, templateId: string, accepting: boolean): FormTemplate;
  /** Respostas (link aberto e links do CRM), da mais nova para a mais antiga. */
  listFormResponses(token: string, templateId: string): FormResponse[];
  /** Quem gerencia a org. */
  deleteFormResponse(token: string, responseId: string): void;
  /** Gera o link público (qualquer membro). O link guarda uma cópia do modelo: editar o modelo não muda links já enviados. */
  createDealFormLink(token: string, dealId: string, templateId: string, days: number): Deal;
  cancelDealFormLink(token: string, linkId: string): Deal;
  /** Públicas (sem sessão): só funcionam com o token do link. */
  getPublicForm(formToken: string): PublicForm;
  uploadPublicFormFile(formToken: string, upload: PublicFormUpload): PublicFormFile;
  submitPublicForm(formToken: string, answers: PublicFormAnswers): void;
  /*
   * App Roleta. Todo membro da org lista, cria e edita; excluir é de quem criou ou de quem gerencia.
   */
  listWheels(token: string, orgId: string): WheelList;
  /** `wheelId` null = nova. */
  saveWheel(token: string, orgId: string, wheelId: string | null, input: WheelInput): Wheel;
  deleteWheel(token: string, wheelId: string): void;
  /*
   * App Documentos (Zuno Docs). Páginas da org: Editor cria, edita e move; excluir é de quem criou ou do Administrador
   * do app. Privadas: só quem criou vê. O conteúdo é Yjs (base64), enviado e recebido em atualizações numeradas.
   */
  listDocItems(token: string, orgId: string): DocItem[];
  createDocItem(token: string, orgId: string, input: DocItemInput): DocItem;
  updateDocItem(token: string, itemId: string, patch: DocItemPatch): DocItem;
  /** Põe a página sob `parentId` (null = raiz), antes de `beforeId` (null = no fim), na seção `private`. Devolve a árvore. */
  moveDocItem(token: string, itemId: string, parentId: string | null, beforeId: string | null, isPrivate: boolean): DocItem[];
  /** Apaga a página e as subpáginas; devolve os ids apagados. */
  deleteDocItem(token: string, itemId: string): string[];
  openDocPage(token: string, itemId: string): DocOpen;
  /** Envia uma atualização e devolve o que a tela ainda não tem depois de `since`. */
  pushDocUpdate(token: string, itemId: string, data: string, since: number): DocSync;
  pullDocUpdates(token: string, itemId: string, since: number): DocSync;
  /** Cursor da pessoa no canal ao vivo (null = saiu). */
  setDocCursor(token: string, itemId: string, cursor: string | null): void;
  /*
   * App Conversas. Qualquer membro do app conversa (o Leitor também); Editor cria canal; quem criou o canal ou o
   * Administrador do app o gerencia. Fora da conversa privada = "Conversa não encontrada.".
   */
  listChat(token: string, orgId: string): ChatInbox;
  createChatChannel(token: string, orgId: string, input: ChatChannelInput): ChatConversation;
  /** Acha ou cria a conversa direta com estas pessoas (além de quem chama). */
  openDirectChat(token: string, orgId: string, emails: string[]): ChatConversation;
  updateChatChannel(token: string, conversationId: string, patch: { name?: string; description?: string }): ChatConversation;
  joinChatChannel(token: string, conversationId: string): ChatConversation;
  leaveChatChannel(token: string, conversationId: string): void;
  addChatMembers(token: string, conversationId: string, emails: string[]): ChatConversation;
  removeChatMember(token: string, conversationId: string, email: string): ChatConversation;
  archiveChatChannel(token: string, conversationId: string, archived: boolean): ChatConversation;
  /** Exclui o canal de vez (quem criou ou o Administrador do app). */
  deleteChatChannel(token: string, conversationId: string): void;
  setChatNotify(token: string, conversationId: string, notify: ChatNotify): ChatConversation;
  /** Mensagens depois de `since` (−1 = as últimas páginas). */
  pullChat(token: string, conversationId: string, since: number): ChatSync;
  /** Páginas antes de `beforePage`. */
  loadChatHistory(token: string, conversationId: string, beforePage: number): ChatHistory;
  sendChatMessage(token: string, conversationId: string, input: ChatSendInput, since: number): ChatSync;
  editChatMessage(token: string, conversationId: string, seq: number, text: string, since: number): ChatSync;
  deleteChatMessage(token: string, conversationId: string, seq: number, since: number): ChatSync;
  /** Põe ou tira a minha reação. */
  reactChatMessage(token: string, conversationId: string, seq: number, emoji: string, since: number): ChatSync;
  pinChatMessage(token: string, conversationId: string, seq: number, pinned: boolean, since: number): ChatSync;
  markChatRead(token: string, conversationId: string, seq: number): void;
  startChatUpload(token: string, conversationId: string, request: ChatUploadRequest): ChatUploadTicket;
  /** Link de leitura (6 h) do anexo `index` da mensagem `seq`. */
  getChatMediaUrl(token: string, conversationId: string, seq: number, index: number): string;
  /**
   * Chamada da conversa (sala própria no LiveKit, sem registro nas Reuniões). Só com o app Reuniões instalado e o
   * LiveKit configurado; só quem está na conversa. Entrar com a sala vazia avisa a conversa ("iniciou uma chamada").
   */
  getChatCall(token: string, conversationId: string): ChatCallStatus;
  /*
   * App Kanban (id `projetos`). Leitor vê; Editor cria, edita, move e comenta (exclui o item que criou);
   * Administrador do app configura o quadro e exclui qualquer item. Mutações de item devolvem o item completo.
   */
  getKanbanBoard(token: string, projectId: string): KanbanBoard;
  /** Pela chave (`SHV-12`). */
  getKanbanItem(token: string, projectId: string, itemKey: string): KanbanItem;
  createKanbanItem(token: string, projectId: string, input: KanbanItemInput): KanbanItem;
  updateKanbanItem(token: string, itemId: string, patch: KanbanItemPatch): KanbanItem;
  moveKanbanItem(token: string, itemId: string, input: KanbanMoveInput): KanbanItemSummary;
  deleteKanbanItem(token: string, itemId: string): void;
  addKanbanComment(token: string, itemId: string, text: string, mentions: string[]): KanbanItem;
  updateKanbanComment(token: string, commentId: string, text: string): KanbanItem;
  deleteKanbanComment(token: string, commentId: string): KanbanItem;
  saveKanbanConfig(token: string, projectId: string, config: KanbanConfig): KanbanConfig;
  /*
   * App OKRs. Leitor vê; Editor cria objetivos e KRs e faz check-in; editar/excluir objetivo e KR: quem criou, o dono
   * do objetivo ou o Administrador do app; ciclos: Administrador.
   */
  getOkrs(token: string, orgId: string): OkrOverview;
  getOkrObjective(token: string, objectiveId: string): OkrObjectiveDetail;
  /** `cycle.id` vazio cria. */
  saveOkrCycle(token: string, orgId: string, cycle: OkrCycle): OkrCycle;
  deleteOkrCycle(token: string, cycleId: string): void;
  createOkrObjective(token: string, orgId: string, input: OkrObjectiveInput): OkrObjective;
  updateOkrObjective(token: string, objectiveId: string, input: OkrObjectiveInput): OkrObjective;
  deleteOkrObjective(token: string, objectiveId: string): void;
  /** `keyResultId` null cria. */
  saveOkrKeyResult(token: string, objectiveId: string, keyResultId: string | null, input: OkrKeyResultInput): OkrObjective;
  deleteOkrKeyResult(token: string, keyResultId: string): OkrObjective;
  checkInOkr(token: string, keyResultId: string, input: OkrCheckInInput): OkrObjectiveDetail;
  /*
   * Perfil público (vale em todas as orgs). Cada um edita o próprio; o nome é o do cadastro (aparece em todo lugar).
   * Ver o perfil de outro exige estar na mesma org (`orgId`).
   */
  /* Notificações: a central (todas as minhas orgs) e as preferências de push. */
  getNotifications(token: string, before: string | null): NotificationsPage;
  /** null = todas. */
  markNotificationsRead(token: string, ids: string[] | null): void;
  setNotificationPrefs(token: string, prefs: NotificationPrefs): NotificationPrefs;
  /** Manda um push de teste para os meus aparelhos (quantos receberam). */
  sendTestNotification(token: string): number;
  /*
   * App Agenda. `person` null = a minha; outro e-mail da org = a agenda dele (privado vira "Ocupado"). Meses AAAA-MM.
   */
  getAgenda(token: string, orgId: string, from: string, to: string, person: string | null): AgendaView;
  getAgendaEvent(token: string, eventId: string): AgendaEvent;
  /** Quem já tem compromisso no horário (aviso; dá para marcar mesmo assim). */
  checkAgendaConflicts(token: string, orgId: string, input: AgendaEventInput): AgendaConflict[];
  saveAgendaEvent(token: string, orgId: string, input: AgendaEventInput): AgendaEvent;
  cancelAgendaEvent(token: string, eventId: string): void;
  respondAgendaEvent(token: string, eventId: string, response: AgendaResponse, note: string): AgendaEvent;
  proposeAgendaTime(token: string, eventId: string, start: string, end: string, note: string): AgendaEvent;
  // App Flow
  getFlowHome(token: string, orgId: string): { flows: FlowSummary[]; channels: FlowChannel[]; canCreate: boolean; canManageChannels: boolean; people: { email: string; name: string }[] };
  getFlow(token: string, flowId: string): FlowDefinition;
  saveFlow(token: string, orgId: string, input: FlowInput): FlowDefinition;
  deleteFlow(token: string, flowId: string): void;
  setFlowStatus(token: string, flowId: string, status: 'RUNNING' | 'PAUSED'): FlowDefinition;
  sendFlowTest(token: string, flowId: string, to: string): void;
  listFlowLeads(token: string, flowId: string, state: FlowLeadState | null): FlowLead[];
  getFlowSources(token: string, orgId: string): FlowSources;
  addFlowLeads(token: string, flowId: string, audience: FlowAudience): FlowImportResult;
  removeFlowLead(token: string, leadId: string): void;
  saveFlowChannel(token: string, orgId: string, input: FlowChannelInput): FlowChannel;
  checkFlowChannel(token: string, channelId: string): FlowChannel;
  deleteFlowChannel(token: string, channelId: string): void;
  listFlowBlocks(token: string, orgId: string): FlowBlock[];
  removeFlowBlock(token: string, orgId: string, blockId: string): void;
  getFlowActivity(token: string, orgId: string, ref: { contactId?: string; dealId?: string }): FlowActivity[];
  getMyProfile(token: string): UserProfile;
  saveMyProfile(token: string, input: ProfileInput): UserProfile;
  /** Data URL de áudio (null apaga). */
  setMyPronunciation(token: string, audio: string | null): void;
  getUserProfile(token: string, orgId: string, email: string): UserProfile;
  getPronunciation(token: string, orgId: string, email: string): string | null;
  /** Fotos dos membros da org (e-mail → data URL); quem não tem foto fica de fora. */
  getOrgAvatars(token: string, orgId: string): Record<string, string>;
  /*
   * App RH. Todo membro vê o diretório, o organograma e as ausências aprovadas (motivo sensível oculto) e pede as
   * próprias ausências; o gestor (pela ficha) aprova as da equipe; o Administrador do app cadastra pessoas e aprova
   * qualquer ausência.
   */
  getHr(token: string, orgId: string, year: number): HrOverview;
  saveHrPerson(token: string, orgId: string, input: HrPersonInput): HrPerson;
  /** Ficha completa: dados pessoais só para a pessoa e o Administrador; arquivos também para o gestor. */
  getHrPerson(token: string, personId: string): HrPersonDetail;
  /** A própria pessoa (ou o Administrador): perfil profissional e dados pessoais. */
  saveHrSelf(token: string, personId: string, input: HrSelfInput): HrPersonDetail;
  /** Departamentos, filiais e skills (Administrador do app). Em uso não sai. */
  saveHrCatalogItem(token: string, orgId: string, input: HrCatalogInput): HrCatalogItem;
  deleteHrCatalogItem(token: string, itemId: string): void;
  deleteHrPerson(token: string, personId: string): void;
  requestHrAbsence(token: string, orgId: string, input: HrAbsenceInput): HrAbsence;
  decideHrAbsence(token: string, absenceId: string, approve: boolean, note: string): HrAbsence;
  cancelHrAbsence(token: string, absenceId: string): HrAbsence;
  /*
   * App Desempenho (pessoas do RH). Administrador do app: ciclos e status. A pessoa: metas e autoavaliação; o gestor
   * (pela ficha): avaliação da equipe. Feedback: qualquer membro dá e pede; Client input a partir de Editor.
   */
  getPerformance(token: string, orgId: string): PerfHome;
  savePerfCycle(token: string, orgId: string, input: PerfCycleInput): PerfCycle;
  /** Sair do rascunho cria a avaliação de cada pessoa ativa do RH (quem entrar depois ganha na próxima mudança). */
  setPerfCycleStatus(token: string, cycleId: string, status: PerfCycleStatus): PerfCycleDetail;
  deletePerfCycle(token: string, cycleId: string): void;
  getPerfCycle(token: string, cycleId: string): PerfCycleDetail;
  getPerfReview(token: string, reviewId: string): PerfReview;
  savePerfGoals(token: string, reviewId: string, goals: PerfGoal[]): PerfReview;
  /** `as`: SELF (a pessoa) ou MANAGER (o gestor). `submit` envia (não muda mais). */
  savePerfEvaluation(token: string, reviewId: string, as: 'SELF' | 'MANAGER', evaluation: PerfEvaluation, submit: boolean): PerfReview;
  getPerfPerson(token: string, personId: string): PerfPersonView;
  givePerfFeedback(token: string, orgId: string, input: PerfFeedbackInput): PerfFeedback;
  deletePerfFeedback(token: string, feedbackId: string): void;
  requestPerfFeedback(token: string, orgId: string, askedPersonIds: string[], question: string): PerfRequest;
  /** Quem foi convidado dispensa o pedido; quem pediu apaga. */
  dismissPerfRequest(token: string, requestId: string): void;
  /** Chamadas acontecendo nas minhas conversas (id da conversa → status); só as que têm alguém. */
  listChatCalls(token: string, orgId: string): Record<string, ChatCallStatus>;
  /** Em conversa direta com a sala vazia, faz tocar para os outros (`video`: chamada de vídeo). */
  joinChatCall(token: string, conversationId: string, video: boolean): MeetingJoin;
  /** Recusar (ou parar o toque de) uma chamada: some o toque e quem ligou fica sabendo. */
  declineChatCall(token: string, conversationId: string): void;
  /** Encerra a chamada da conversa para todos (direta: quem está nela; canal: quem gerencia). */
  endChatCall(token: string, conversationId: string): void;
  /*
   * Feed das Conversas (toda a org). Todo membro com o app publica, comenta e reage; quem escreveu edita e apaga; o
   * Administrador do app fixa e apaga de qualquer um. `before` null = do mês atual para trás.
   */
  getFeed(token: string, orgId: string, before: string | null): FeedPage;
  /** Link de envio de foto/vídeo para um post (como `startChatUpload`). */
  startFeedUpload(token: string, orgId: string, request: ChatUploadRequest): ChatUploadTicket;
  createFeedPost(token: string, orgId: string, input: FeedPostInput): FeedPost;
  updateFeedPost(token: string, postId: string, text: string, mentions: string[], mentionAll: boolean): FeedPost;
  deleteFeedPost(token: string, postId: string): void;
  reactFeedPost(token: string, postId: string, emoji: string): FeedPost;
  pinFeedPost(token: string, postId: string, pinned: boolean): FeedPost;
  getFeedComments(token: string, postId: string): FeedComment[];
  /** `parentId`: responder a um comentário (resposta de resposta vira resposta do de cima). */
  addFeedComment(token: string, postId: string, text: string, mentions: string[], parentId: string | null): FeedPost;
  /** Curtir/descurtir um comentário. */
  likeFeedComment(token: string, commentId: string): FeedPost;
  deleteFeedComment(token: string, commentId: string): FeedPost;
  /** Link de leitura (6 h) da mídia `index` do post. */
  getFeedMediaUrl(token: string, postId: string, index: number): string;
  setChatPresence(token: string, orgId: string, state: ChatPresenceState): void;
  setChatStatus(token: string, orgId: string, dnd: boolean, text: string): void;
  savePushSubscription(token: string, subscription: ChatPushSubscription): void;
  removePushSubscription(token: string, endpoint: string): void;
  /*
   * App Retrospectiva. Todo membro da org vê, escreve, vota e cria ações; quem conduz (quem criou ou quem gerencia)
   * muda etapa, cronômetro e opções. As mutações devolvem o quadro já atualizado.
   */
  listRetros(token: string, orgId: string): RetroSummary[];
  createRetro(token: string, orgId: string, input: RetroInput): RetroSummary;
  /** `version` null ou diferente da atual: devolve o quadro; igual: só a versão e quem está online. */
  pollRetro(token: string, retroId: string, version: string | null): RetroPoll;
  updateRetro(token: string, retroId: string, settings: RetroSettings): RetroBoard;
  setRetroPhase(token: string, retroId: string, phase: RetroPhase): RetroBoard;
  /** `minutes` null desliga. */
  setRetroTimer(token: string, retroId: string, minutes: number | null): RetroBoard;
  deleteRetro(token: string, retroId: string): void;
  addRetroCard(token: string, retroId: string, columnId: string, text: string): RetroBoard;
  /** Só quem escreveu, e antes de concluída. */
  updateRetroCard(token: string, cardId: string, text: string): RetroBoard;
  /** Quem escreveu ou quem conduz. */
  deleteRetroCard(token: string, cardId: string): RetroBoard;
  /** `delta` +1 ou -1; só na etapa "votar", até o limite por pessoa. */
  voteRetroCard(token: string, cardId: string, delta: number): RetroBoard;
  /** `actionId` null = nova. Na etapa "discutir" ou depois. */
  saveRetroAction(token: string, retroId: string, actionId: string | null, input: RetroActionInput): RetroBoard;
  deleteRetroAction(token: string, actionId: string): RetroBoard;
  /**
   * Agrupa o cartão com outro da mesma coluna (`targetId`; os que estavam no grupo dele vão junto). `targetId` null
   * tira o cartão do grupo (se ele encabeça um, desfaz o grupo). Fora da escrita escondida e antes de concluir.
   */
  groupRetroCard(token: string, cardId: string, targetId: string | null): RetroBoard;
  /** Todas as ações das retrospectivas da org (abertas e feitas). */
  listRetroActions(token: string, orgId: string): RetroActionItem[];
  /** Marca/desmarca como feita de qualquer lugar (tela de ações, revisão na retro seguinte). Qualquer membro. */
  setRetroActionDone(token: string, actionId: string, done: boolean): RetroActionItem;
  /*
   * App Planning Poker. Todo membro da org entra nas salas e vota; quem conduz (quem criou ou quem gerencia) mexe nas
   * histórias, escolhe a atual, revela, pede outra rodada e fecha a estimativa. As mutações devolvem a sala.
   */
  listPokerRooms(token: string, orgId: string): PokerRoomSummary[];
  /** `items`: títulos das histórias (pode ser vazio). */
  createPokerRoom(token: string, orgId: string, input: PokerRoomInput, items: string[]): PokerRoomSummary;
  /** `version` null ou diferente da atual: devolve a sala; igual: só a versão e quem está online. */
  pollPokerRoom(token: string, roomId: string, version: string | null): PokerPoll;
  updatePokerRoom(token: string, roomId: string, input: PokerRoomInput): PokerRoom;
  deletePokerRoom(token: string, roomId: string): void;
  /** Acrescenta no fim; se não havia história atual, a primeira nova vira a atual. */
  addPokerItems(token: string, roomId: string, titles: string[]): PokerRoom;
  updatePokerItem(token: string, itemId: string, title: string, detail: string): PokerRoom;
  deletePokerItem(token: string, itemId: string): PokerRoom;
  selectPokerItem(token: string, roomId: string, itemId: string): PokerRoom;
  /** Só na história atual e antes de revelar. `value` null tira o voto. */
  votePoker(token: string, itemId: string, value: string | null): PokerRoom;
  revealPoker(token: string, itemId: string): PokerRoom;
  /** Outra rodada: apaga os votos e esconde de novo. */
  resetPokerVotes(token: string, itemId: string): PokerRoom;
  /** `value` vazio tira a estimativa. `advance`: passa para a próxima história sem estimativa. */
  setPokerEstimate(token: string, itemId: string, value: string, advance: boolean): PokerRoom;
  /*
   * Convidados dos apps ao vivo (ver live.ts). `token` nas funções abaixo e nas do Quiz/Poker/Retro: a sessão (membro)
   * ou a credencial de convidado (`guest:...`).
   */
  /** O que o link mostra antes de entrar. Público. */
  getLiveInvite(invite: string): LiveInvite;
  /** PIN de 6 dígitos → convite. Público, com limite de tentativas. */
  resolveLivePin(pin: string): { invite: string };
  /** Entra como convidado com um apelido (`invite`: o token do link). */
  joinAsGuest(invite: string, nickname: string): GuestJoin;
  /** Liga/desliga o convite de fora (quem conduz). Desligar tira o acesso de todos os convidados. */
  setLiveShare(token: string, kind: LiveKind, id: string, enabled: boolean): LiveShare;
  getLiveShare(token: string, kind: LiveKind, id: string): LiveShare;
  /*
   * App Quiz. Todo membro da org cria quizzes e começa partidas; editar, ver as respostas e excluir um quiz é de quem
   * criou ou de quem gerencia. Quem começa a partida conduz (não joga); os outros (membros e convidados) entram e
   * respondem.
   */
  listQuizzes(token: string, orgId: string): QuizList;
  /** Com as respostas certas: só quem pode editar. */
  getQuiz(token: string, quizId: string): Quiz;
  /** `quizId` null = novo. */
  saveQuiz(token: string, orgId: string, quizId: string | null, input: QuizInput): Quiz;
  deleteQuiz(token: string, quizId: string): void;
  /** Começa uma partida (sala de espera) com uma cópia das perguntas. */
  startQuizGame(token: string, quizId: string): QuizGameSummary;
  /** Abre a partida: visão pública (depois chega pelo documento ao vivo), a sua e o relógio do servidor. */
  openQuizGame(token: string, gameId: string): QuizView;
  joinQuizGame(token: string, gameId: string): QuizView;
  /** Resposta da pergunta `index` (a aberta). Uma por pessoa, sem trocar. */
  answerQuiz(token: string, gameId: string, index: number, option: number): QuizView;
  /** Fecha a pergunta cujo tempo acabou (qualquer participante; o servidor confere o relógio). */
  closeQuizQuestion(token: string, gameId: string, step: string): QuizView;
  /**
   * Quem conduz avança: sala → 1ª pergunta; pergunta aberta → encerra o tempo; fechada → próxima (ou pódio).
   * `step` é a etapa que a tela mostrava; se já mudou, não faz nada (dois cliques não pulam duas).
   */
  advanceQuizGame(token: string, gameId: string, step: string): QuizView;
  deleteQuizGame(token: string, gameId: string): void;
  /** Estrelas direto no card (0 a 3), sem mexer no resto. */
  setDealPriority(token: string, dealId: string, priority: number): DealSummary;
  /** Troca de etapa (arrastar no quadro, ganhar, perder, reabrir). Registra no histórico. */
  moveDeal(token: string, dealId: string, input: DealMoveInput): DealSummary;
  deleteDeal(token: string, dealId: string): void;
  /** `mentions`: e-mails de pessoas da org citadas com @; cada uma recebe um e-mail com o link. */
  addDealNote(token: string, dealId: string, text: string, mentions?: string[]): DealHistoryEntry;
  /** Só o autor ou quem gerencia a org. */
  deleteDealNote(token: string, dealId: string, entryId: string): void;
  /** Substitui a configuração do funil (ordem = ordem do array). Etapa com oportunidades não pode sumir. */
  saveCrmStages(token: string, organizationId: string, stages: CrmStageInput[]): CrmStage[];
  updateCrmTag(token: string, tagId: string, input: { name: string; color: TagColor }): CrmTag;
  deleteCrmTag(token: string, tagId: string): void;

  /*
   * App Reuniões (ver meet.ts). Leitor entra; Editor cria salas; quem criou ou o Administrador do app gerencia a sala.
   */
  listMeetings(token: string, orgId: string): MeetingList;
  createMeeting(token: string, orgId: string, input: MeetingInput): Meeting;
  updateMeeting(token: string, meetingId: string, input: { name?: string; waitingRoom?: boolean }): Meeting;
  /** Liga (código e convite novos) ou desliga o link de convidados. Desligar tira todos os convidados. */
  setMeetingGuests(token: string, meetingId: string, enabled: boolean): Meeting;
  deleteMeeting(token: string, meetingId: string): void;
  /** Token para entrar (membro da org). */
  joinMeeting(token: string, meetingId: string): MeetingJoin;
  /** Aceita ou recusa quem está na sala de espera (`guestKey` = identidade `g…`). Qualquer membro. */
  admitMeetingGuest(token: string, meetingId: string, guestKey: string, accept: boolean): void;
  /** Tira alguém da chamada: convidado, qualquer membro; membro, só quem gerencia a sala. */
  removeMeetingParticipant(token: string, meetingId: string, identity: string): void;
  /** Encerra a reunião para todos (quem gerencia a sala). */
  endMeeting(token: string, meetingId: string): void;
  /** Quem tem conta abriu o link: a sala dentro da org (se for membro), senão erro (entra como convidado). */
  resolveMeetingCode(token: string, code: string): { orgKey: string; meetingId: string };
  /** O que o link mostra antes de entrar. Público. */
  getMeetingInvite(code: string): MeetingInvite;
  /** Pede para entrar com o nome. Público, com limites por link e por IP. */
  joinMeetingAsGuest(code: string, name: string): MeetingGuestEntry;
  /** Token do convidado (`token` = credencial `guest:…`), só depois de aceito. */
  getGuestMeetingToken(token: string): MeetingJoin;
  /** Convidado desistiu de esperar (sai da lista). */
  leaveMeetingQueue(token: string): void;

  /* Anexos (Cloud Storage). Quem enxerga o registro enxerga os anexos dele. */

  uploadAttachment(token: string, input: AttachmentUpload): AttachmentInfo;
  downloadAttachment(token: string, attachmentId: string): AttachmentDownload;
  /** Só quem enviou ou quem gerencia a org. O arquivo vai para a lixeira do Drive. */
  deleteAttachment(token: string, attachmentId: string): void;
}

export type ServerFunctionName = keyof ServerApi;

/** Como o servidor implementa o contrato: cada função devolve uma Promise (Firestore é assíncrono). */
export type ServerImpl = {
  [K in ServerFunctionName]: (...args: Parameters<ServerApi[K]>) => Promise<Awaited<ReturnType<ServerApi[K]>>>;
};
