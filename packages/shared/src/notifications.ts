/**
 * Notificações do Zunogrid: a central (sino no topo de toda tela, com o que aconteceu nos apps de todas as minhas
 * organizações) e o push do navegador/celular (Web Push, um aparelho inscrito vale para tudo). Cada pessoa escolhe,
 * por tipo, se quer o push; a central sempre registra. As mensagens do Conversas não entram na central (o próprio
 * chat mostra as não lidas), mas seguem a preferência de push.
 */

export type NotifyKind = 'conversas' | 'feed' | 'projetos' | 'crm' | 'rh' | 'desempenho' | 'okrs' | 'formularios' | 'agenda' | 'flow';

export const NOTIFY_KINDS: { value: NotifyKind; label: string; description: string }[] = [
  { value: 'conversas', label: 'Conversas', description: 'Mensagens diretas, menções e canais em "todas".' },
  { value: 'feed', label: 'Feed', description: 'Menções, @todos, comentários e respostas.' },
  { value: 'projetos', label: 'Kanban', description: 'Item atribuído a você, comentários e menções.' },
  { value: 'crm', label: 'CRM', description: 'Oportunidades e tarefas atribuídas, menções em notas.' },
  { value: 'rh', label: 'RH', description: 'Ausências para aprovar e respostas aos seus pedidos.' },
  { value: 'desempenho', label: 'Desempenho', description: 'Etapas do ciclo, feedbacks e pedidos de feedback.' },
  { value: 'okrs', label: 'OKRs', description: 'Check-ins nos seus objetivos e resultados-chave.' },
  { value: 'formularios', label: 'Formulários', description: 'Respostas nos formulários que você criou.' },
  { value: 'flow', label: 'Flow', description: 'Respostas nos fluxos de prospecção e fluxo parado (canal desconectado).' },
  { value: 'agenda', label: 'Agenda', description: 'Convites, respostas, mudanças e o lembrete antes do evento.' },
];

export const NOTIFY_LIMITS = { page: 30, months: 3, keepMonths: 3 } as const;

export interface AppNotification {
  id: string;
  kind: NotifyKind;
  orgId: string;
  orgName: string;
  title: string;
  body: string;
  /** Caminho do app (`/o/ACME/...`), sem o `#`. */
  path: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationPrefs {
  /** Push por tipo (ausente = ligado). */
  push: Partial<Record<NotifyKind, boolean>>;
  /** Convites da Agenda também por e-mail, com o .ics (ausente = ligado). */
  agendaEmail?: boolean;
}

export interface NotificationsPage {
  items: AppNotification[];
  unread: number;
  /** Mês para buscar as mais antigas (`AAAA-MM`), ou null. */
  before: string | null;
  /** `live/<liveKey>`: muda a cada notificação nova ou lida. */
  liveKey: string;
  /** Chave pública VAPID (para inscrever o aparelho). */
  pushKey: string;
  prefs: NotificationPrefs;
}
