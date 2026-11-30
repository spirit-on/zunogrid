/**
 * Todas as funções chamáveis pelo front, pelo nome. A Cloud Function `api` (functions.ts) recebe { name, args } e
 * chama a função daqui; os testes chamam direto (test/harness.mjs).
 *
 * ATENÇÃO: qualquer visitante pode chamar a Function com qualquer nome. Toda função passa por expose(), valida as
 * entradas e, quando for dado protegido, exige sessão (requireSession).
 */
import type { ServerImpl } from '@smarthub/shared';
import { attachmentsApi } from './api/attachments';
import { authApi } from './api/auth';
import { contactsApi } from './api/contacts';
import { crmApi } from './api/crm';
import { formsApi } from './api/forms';
import { liveApi } from './api/live';
import { orgsApi } from './api/orgs';
import { pokerApi } from './api/poker';
import { quizApi } from './api/quiz';
import { retroApi } from './api/retro';
import { wheelsApi } from './api/wheels';
import { docsApi } from './api/docs';
import { chatApi } from './api/chat';
import { meetApi } from './api/meet';
import { kanbanApi } from './api/kanban';
import { okrsApi } from './api/okrs';
import { hrApi } from './api/hr';
import { profileApi } from './api/profile';
import { performanceApi } from './api/performance';
import { notificationsApi } from './api/notifications';
import { agendaApi } from './api/agenda';
import { flowApi } from './api/flow';

// Garante em tempo de compilação que o server implementa o contrato do front.
export const handlers: ServerImpl = {
  ...authApi,
  ...orgsApi,
  ...contactsApi,
  ...crmApi,
  ...attachmentsApi,
  ...formsApi,
  ...wheelsApi,
  ...docsApi,
  ...chatApi,
  ...meetApi,
  ...kanbanApi,
  ...okrsApi,
  ...hrApi,
  ...profileApi,
  ...performanceApi,
  ...notificationsApi,
  ...agendaApi,
  ...flowApi,
  ...retroApi,
  ...pokerApi,
  ...quizApi,
  ...liveApi,
};

export { callStats, runCall, setPlatform } from './platform/context';
export { declaredTables } from './db';
export { PublicError } from './lib/errors';
export { runPurge } from './orgs/purge'; // functions.ts (limpeza agendada) e testes
export { runChatTasks } from './chat/notify'; // functions.ts (avisos e limpeza do Conversas) e testes
export { renderMeetLink } from './meet/link'; // functions.ts (prévia do link /r/<código>) e testes
export { handleFlowHook } from './flow/hook'; // functions.ts (webhook da uazapi e descadastro do e-mail) e testes
export { runFlowTick } from './flow/service'; // functions.ts (agendada a cada minuto) e testes
export { liveKitServer } from './platform/livekit'; // testes (assinatura do token)
export { composeQuizGame, cycleElapsed, krProgress, objectiveProgress } from '@smarthub/shared'; // testes
export { identityOf } from './auth/token'; // functions.ts e testes
