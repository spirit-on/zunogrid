import type { FlowEmailLayout } from './flowEmail';
/**
 * App Flow: automações por canais. Hoje: **prospecção ativa** por WhatsApp (não oficial, pela uazapi; outros
 * provedores entram como outro `FlowChannelKind`) ou por e-mail. Um fluxo pega uma lista de pessoas (colada, dos
 * Contatos por marcador ou do CRM por etapa/marcador), manda a 1ª mensagem a N pessoas novas por dia, uma a cada X
 * minutos, dentro do horário, e segue a jornada de follow-ups até a pessoa responder (para na hora) ou a jornada
 * acabar. Quem pede para sair entra na lista "Não contatar" da org.
 */

export type FlowChannelKind = 'WHATSAPP_UAZAPI' | 'EMAIL';

export const FLOW_CHANNEL_KINDS: { value: FlowChannelKind; label: string; description: string }[] = [
  { value: 'WHATSAPP_UAZAPI', label: 'WhatsApp (uazapi)', description: 'Número de WhatsApp conectado numa instância da uazapi (API não oficial).' },
  { value: 'EMAIL', label: 'E-mail', description: 'E-mail simples, como escrito por uma pessoa, com o nome da sua marca como remetente, a sua assinatura e link para descadastrar.' },
];

export interface FlowChannel {
  id: string;
  kind: FlowChannelKind;
  name: string;
  /** WhatsApp: endereço do servidor da uazapi (`https://xxx.uazapi.com`). */
  serverUrl: string;
  /** Final do token (o token mesmo nunca sai do servidor). */
  tokenHint: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'UNKNOWN';
  /** Número conectado (WhatsApp). */
  phone: string;
  /** Nome do perfil (WhatsApp). */
  profileName: string;
  checkedAt: string | null;
  /** Webhook configurado (as respostas chegam e param o follow-up). */
  webhook: boolean;
  createdAt: string;
  /** E-mail: nome que aparece como remetente (vazio = o nome da organização). */
  senderName: string;
  /** E-mail: para onde vão as respostas (vazio = quem criou o fluxo). */
  replyTo: string;
  /** E-mail: assinatura no fim de cada mensagem (vazio = quem criou o fluxo e a organização). */
  signature: string;
  /** E-mail: visual (`flowEmail.ts`). */
  layout: FlowEmailLayout;
  color: string;
  /** Logo do e-mail (data URL PNG/JPEG) ou ''. */
  logo: string;
  footer: string;
  /** E-mail: imagem da assinatura (data URL PNG/JPEG) ou ''. */
  signatureImage: string;
  /** WhatsApp: no máximo tantas mensagens por dia no número, somando todos os fluxos (`FLOW_CHANNEL_DAILY`). */
  dailyLimit: number;
  /** WhatsApp: mensagens que o número já mandou hoje (Brasília). */
  sentToday: number;
}

/** Limite diário do número (WhatsApp): padrão e máximo. */
export const FLOW_CHANNEL_DAILY = { default: 25, max: 300 } as const;

export interface FlowChannelInput {
  id: string | null;
  kind: FlowChannelKind;
  name: string;
  serverUrl: string;
  /** Vazio ao editar = mantém o atual. */
  token: string;
  senderName?: string;
  replyTo?: string;
  signature?: string;
  layout?: FlowEmailLayout;
  color?: string;
  logo?: string;
  footer?: string;
  signatureImage?: string;
  dailyLimit?: number;
}

export const FLOW_EMAIL_LIMITS = { senderName: 60, signature: 500 } as const;

export type FlowStatus = 'DRAFT' | 'RUNNING' | 'PAUSED' | 'FINISHED';

export const FLOW_STATUS: Record<FlowStatus, { label: string; color: string }> = {
  DRAFT: { label: 'Rascunho', color: 'gray' },
  RUNNING: { label: 'Rodando', color: 'green' },
  PAUSED: { label: 'Pausado', color: 'yellow' },
  FINISHED: { label: 'Concluído', color: 'blue' },
};

/** Uma mensagem da jornada. A 1ª sai no dia em que a pessoa entra; as outras, `waitDays` depois da anterior sem resposta. */
export interface FlowStep {
  id: string;
  waitDays: number;
  /** Variações do texto (sorteada uma por envio: ajuda a não parecer robô). */
  variants: string[];
  /** Só e-mail. */
  subject: string;
}

export interface FlowSchedule {
  /** Pessoas novas por dia (1ª mensagem). Follow-ups não contam. */
  newPerDay: number;
  /** Intervalo entre envios (minutos; varia ±20% sozinho). */
  intervalMinutes: number;
  /** Dias da semana que envia (0 = domingo). */
  days: number[];
  /** Horário de Brasília, [início, fim). */
  startHour: number;
  endHour: number;
  /** Depois da última mensagem, espera tantos dias por resposta antes de encerrar. */
  finishAfterDays: number;
  /** Só WhatsApp: antes da 1ª mensagem, salva a pessoa na agenda do número (nome · empresa). */
  saveToPhone: boolean;
  /** Só WhatsApp Business: etiqueta "Prospecção" ao enviar e "Respondeu" quando a pessoa responde (`FLOW_WA_LABELS`). */
  waLabels: boolean;
  /**
   * Só WhatsApp: rotina de gente (`flowHumanDay`): cada dia começa um pouco depois e para um pouco antes do horário,
   * pausa para o almoço e, de vez em quando, o intervalo entre envios é bem maior.
   */
  humanRoutine: boolean;
}

/** Etiquetas do WhatsApp Business postas pelo Flow (criadas no número se não existirem). */
export const FLOW_WA_LABELS = { sent: 'Prospecção', replied: 'Respondeu' } as const;

/**
 * Ligação com Contatos e CRM: as pessoas viram contatos (com o marcador `Flow: <nome do fluxo>`), quem responde ganha
 * oportunidade na etapa escolhida (ou a dela anda para lá) e, no fim sem resposta, a oportunidade pode virar perdida.
 * Os contatos também ganham os marcadores do resultado (`FLOW_RESULT_TAGS`).
 */
export interface FlowCrmSettings {
  /** Salvar/achar cada pessoa nos Contatos (precisa do app Contatos). */
  saveContacts: boolean;
  /** Ao responder: etapa do CRM onde a oportunidade é criada (ou para onde a dela vai). null = não mexe no CRM. */
  replyStageId: string | null;
  /**
   * Sem resposta no fim, a oportunidade (se houver): NONE = fica onde está; SLEEPING = vai para os Adormecidos (ninguém
   * disse não; tentar de novo mais tarde, fora do total do funil); LOST = vira perdida ("Sem resposta").
   */
  finishAction: FlowFinishAction;
}

export type FlowFinishAction = 'NONE' | 'SLEEPING' | 'LOST';
export const FLOW_FINISH_ACTIONS: readonly FlowFinishAction[] = ['NONE', 'SLEEPING', 'LOST'];

export const FLOW_DEFAULT_CRM: FlowCrmSettings = { saveContacts: true, replyStageId: null, finishAction: 'SLEEPING' };

export const FLOW_RESULT_TAGS = { replied: 'Flow: respondeu', noReply: 'Flow: sem resposta', optOut: 'Flow: não contatar' } as const;
export const flowContactTag = (flowName: string) => `Flow: ${flowName}`.slice(0, 40);

/** Onde a pessoa está nos fluxos (bloco "Flow" na ficha do contato e da oportunidade). */
export interface FlowActivity {
  flowId: string;
  flowName: string;
  leadId: string;
  state: FlowLeadState;
  sent: number;
  lastSentAt: string | null;
  reply: string;
  repliedAt: string | null;
}

export const FLOW_DEFAULT_SCHEDULE: FlowSchedule = { newPerDay: 10, intervalMinutes: 2, days: [1, 2, 3, 4, 5], startHour: 9, endHour: 18, finishAfterDays: 3, saveToPhone: true, waLabels: true, humanRoutine: true };

export type FlowLeadState = 'QUEUED' | 'ACTIVE' | 'REPLIED' | 'FINISHED' | 'FAILED' | 'OPTED_OUT' | 'REMOVED';

export const FLOW_LEAD_STATES: Record<FlowLeadState, { label: string; color: string }> = {
  QUEUED: { label: 'Na fila', color: 'gray' },
  ACTIVE: { label: 'Em andamento', color: 'blue' },
  REPLIED: { label: 'Respondeu', color: 'green' },
  FINISHED: { label: 'Sem resposta', color: 'orange' },
  FAILED: { label: 'Falhou', color: 'red' },
  OPTED_OUT: { label: 'Pediu para sair', color: 'dark' },
  REMOVED: { label: 'Removido', color: 'gray' },
};

export type FlowStats = Record<FlowLeadState, number> & { sentToday: number };

export interface FlowSummary {
  id: string;
  name: string;
  channelId: string;
  channelKind: FlowChannelKind | null;
  channelName: string;
  status: FlowStatus;
  /** Por que parou sozinho (canal desconectado etc.). */
  notice: string;
  owner: string;
  ownerName: string;
  stats: FlowStats;
  steps: number;
  canEdit: boolean;
  createdAt: string;
}

export interface FlowDefinition extends FlowSummary {
  stepsList: FlowStep[];
  schedule: FlowSchedule;
  /** Além de quem criou, quem recebe o aviso quando alguém responde. */
  notify: string[];
  crm: FlowCrmSettings;
}

export interface FlowInput {
  id: string | null;
  name: string;
  channelId: string;
  steps: FlowStep[];
  schedule: FlowSchedule;
  notify: string[];
  crm: FlowCrmSettings;
}

export interface FlowLeadHistory {
  at: string;
  kind: 'SENT' | 'REPLY' | 'ERROR' | 'INFO';
  text: string;
}

export interface FlowLead {
  id: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  state: FlowLeadState;
  /** Mensagens já enviadas. */
  sent: number;
  nextAt: string | null;
  lastSentAt: string | null;
  repliedAt: string | null;
  reply: string;
  error: string;
  source: 'LIST' | 'CONTACT' | 'CRM';
  /** Contato ou oportunidade de origem. */
  sourceId: string;
  /** Contato ligado (app Contatos) e oportunidade (CRM), se houver. */
  contactId: string;
  dealId: string;
  history: FlowLeadHistory[];
}

export type FlowAudience =
  | { kind: 'LIST'; text: string }
  | { kind: 'CONTACT'; tagIds: string[] }
  | { kind: 'CRM'; stageIds: string[]; tagIds: string[] };

export interface FlowImportResult {
  added: number;
  /** Já estavam no fluxo. */
  duplicated: number;
  /** Sem telefone/e-mail válido para o canal. */
  invalid: number;
  /** Na lista "Não contatar". */
  blocked: number;
}

/** O que a tela de público precisa para escolher a origem. */
export interface FlowSources {
  contactTags: { id: string; name: string }[] | null;
  crmStages: { id: string; name: string; kind: string }[] | null;
  crmTags: { id: string; name: string }[] | null;
}

export interface FlowBlock {
  id: string;
  /** Telefone (só dígitos) ou e-mail. */
  contact: string;
  reason: string;
  createdAt: string;
}

export const FLOW_LIMITS = {
  steps: 8,
  variants: 5,
  text: 2000,
  subject: 150,
  maxWaitDays: 60,
  leadsPerFlow: 5000,
  importAtOnce: 2000,
  maxNewPerDay: 500,
  notify: 10,
  history: 30,
  reply: 1000,
  /** Envios seguidos que falham (sem contar "sem WhatsApp") até o fluxo pausar sozinho: sinal de conta restrita. */
  failPause: 3,
} as const;

/** Palavras que, sozinhas (ou no começo), pedem para não receber mais. */
export const FLOW_OPT_OUT = /^\s*(sair|parar|pare|para|stop|cancelar|descadastrar|remover|me tira|não quero|nao quero)\b/i;

export const FLOW_PLACEHOLDERS = [
  { key: '{{nome}}', label: 'Nome completo' },
  { key: '{{primeiro_nome}}', label: 'Primeiro nome' },
  { key: '{{empresa}}', label: 'Empresa' },
] as const;

/**
 * Monta o texto: troca `{{nome}}`, `{{primeiro_nome}}` e `{{empresa}}` e sorteia as opções `{a|b|c}` (spintax). Sem
 * nome de pessoa, `{{primeiro_nome}}` some (e o espaço/vírgula antes dele; no começo da frase, a vírgula depois, e a
 * frase começa com maiúscula). Nome igual ao da empresa (o contato é a própria empresa) não é nome de pessoa: sem isso
 * sairia "Oi, Clínica, tudo bem?". `{{nome}}` continua sendo o nome todo (ex.: "equipe da {{nome}}").
 */
export function renderFlowText(template: string, lead: { name: string; company: string }, random: () => number = Math.random): string {
  const name = lead.name.trim();
  const isCompany = !!name && name.toLowerCase() === lead.company.trim().toLowerCase();
  const first = isCompany ? '' : (name.split(/\s+/)[0] ?? '');
  // Os campos viram marcas sem chaves antes do sorteio: assim `{Oi|Falo com a {{empresa}}?}` também sorteia.
  const mark = (key: string) => `\u0000${key}\u0000`;
  let text = template.replace(/\{\{\s*(primeiro_nome|nome|empresa)\s*\}\}/gi, (_, key: string) => mark(key.toLowerCase()));
  text = text.replace(/\{([^{}|]*(?:\|[^{}|]*)+)\}/g, (_, options: string) => {
    const list = options.split('|');
    return list[Math.floor(random() * list.length)] ?? '';
  });
  if (!first) {
    // No começo da linha: "{{primeiro_nome}}, tudo bem?" → "Tudo bem?".
    text = text.replace(/(^|\n)[ \t]*\u0000primeiro_nome\u0000[ \t]*[,!]?[ \t]*(\S?)/g, (_, start: string, next: string) => start + next.toUpperCase());
  }
  text = text
    .replace(/[ ,]*\u0000primeiro_nome\u0000/g, (m) => (first ? m.replace(mark('primeiro_nome'), first) : ''))
    .replace(/[ ,]*\u0000nome\u0000/g, (m) => (name ? m.replace(mark('nome'), name) : ''))
    .replace(/\u0000empresa\u0000/g, lead.company.trim());
  return text.replace(/[ \t]+\n/g, '\n').trim();
}

/**
 * Telefone para o WhatsApp: só dígitos, com DDI. Sem DDI (10–11 dígitos), assume Brasil (55). Devolve null se não
 * parece telefone.
 */
export function normalizePhone(raw: string): string | null {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

/** +55 11 99999-1111 (Brasil); outros países: + e os dígitos. */
export function formatPhone(digits: string): string {
  const d = String(digits ?? '').replace(/\D/g, '');
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : d ? `+${d}` : '';
}

export const isFlowEmail = (value: string) => /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(value.trim());

/**
 * Lê a lista colada: uma pessoa por linha, campos separados por `;`, tab ou `,` (nome, telefone, e-mail, empresa, em
 * qualquer ordem: telefone e e-mail se reconhecem; o 1º texto é o nome e o 2º a empresa). Linha de cabeçalho é
 * ignorada; linha com números mas sem telefone/e-mail válido volta sem os dois (conta como inválida).
 */
export function parseFlowList(text: string): { name: string; phone: string; email: string; company: string }[] {
  const out: { name: string; phone: string; email: string; company: string }[] = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',').map((p) => p.trim().replace(/^"|"$/g, ''));
    let phone = '';
    let email = '';
    const texts: string[] = [];
    for (const p of parts) {
      if (!p) continue;
      if (!email && isFlowEmail(p)) email = p.toLowerCase();
      else if (!phone && /^[+\d\s().-]{8,}$/.test(p) && normalizePhone(p)) phone = normalizePhone(p)!;
      else texts.push(p);
    }
    // Sem telefone nem e-mail: cabeçalho (sem números) é ignorado; o resto conta como inválido.
    if (!phone && !email && !/[\d@]/.test(line)) continue;
    out.push({ name: texts[0] ?? '', phone, email, company: texts[1] ?? '' });
  }
  return out;
}

/** Dia da semana e hora em Brasília. */
export function brazilClock(now: Date = new Date()): { day: number; hour: number; minute: number; date: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, hour: Number(get('hour')) % 24, minute: Number(get('minute')) || 0, date: `${get('year')}-${get('month')}-${get('day')}` };
}

/** Sorteio repetível (mesma semente = mesma sequência): a rotina do dia não muda a cada rodada. */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rotina de um dia do número (em minutos desde 0h de Brasília), sorteada pela semente (o canal) e pela data: começa
 * até 45 min depois do início, para até 30 min antes do fim e, se o horário cobre o meio do dia, almoça (começa entre
 * 11h45 e 12h30, dura de 60 a 90 min).
 */
export function flowHumanDay(seed: string, date: string, schedule: Pick<FlowSchedule, 'startHour' | 'endHour'>): { start: number; end: number; lunch: [number, number] | null } {
  const r = seededRandom(`${seed}|${date}`);
  const start = schedule.startHour * 60 + Math.floor(r() * 45);
  const end = Math.max(start + 30, schedule.endHour * 60 - Math.floor(r() * 30));
  const lunchStart = 11 * 60 + 45 + Math.floor(r() * 45);
  const lunchEnd = lunchStart + 60 + Math.floor(r() * 30);
  const lunch: [number, number] | null = schedule.startHour * 60 < lunchStart && schedule.endHour * 60 > lunchEnd ? [lunchStart, lunchEnd] : null;
  return { start, end, lunch };
}

/** Dentro da rotina de gente do dia (além de `inFlowWindow`). */
export function inHumanRoutine(seed: string, schedule: Pick<FlowSchedule, 'startHour' | 'endHour'>, now: Date = new Date()): boolean {
  const { hour, minute, date } = brazilClock(now);
  const m = hour * 60 + minute;
  const day = flowHumanDay(seed, date, schedule);
  return m >= day.start && m < day.end && !(day.lunch && m >= day.lunch[0] && m < day.lunch[1]);
}

export function inFlowWindow(schedule: FlowSchedule, now: Date = new Date()): boolean {
  const { day, hour } = brazilClock(now);
  return schedule.days.includes(day) && hour >= schedule.startHour && hour < schedule.endHour;
}
