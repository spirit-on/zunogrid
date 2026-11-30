import { NotificationsProvider } from './lib/notifications';
import type { ComponentType } from 'react';
import { createHashRouter, Navigate, Outlet, useParams } from 'react-router';
import { readPublicFormBoot } from './api';
import { OrgHomePage } from './apps/OrgHomePage';
import { GuestOnly, RequireAuth } from './auth/guards';
import { OrganizationsProvider } from './orgs/OrganizationsProvider';
import { OrgLayout } from './orgs/OrgLayout';
import { ActiveCallProvider } from './apps/chat/activeCall';
import { AuthLayout } from './pages/auth/AuthLayout';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { OrganizationsPage } from './pages/orgs/OrganizationsPage';

/*
 * Hash router: a navegação fica no fragmento (#/...). Vem da época do Apps Script (iframe de URL fixa) e continua
 * para os links já enviados (formulários, e-mails) seguirem valendo.
 *
 * Fluxo: #/login (padrão) → #/organizacoes → #/o/ACME (apps da org, estilo Odoo) → #/o/ACME/projetos
 *        → #/o/ACME/projetos/SHV (área do projeto). Cada app tem a sua rota: #/o/ACME/<app>.
 *        #/o/ACME/membros gerencia quem participa da organização.
 */
// Link de formulário público (?formulario=<token>): abre direto a tela do formulário, sem login.
const publicFormToken = readPublicFormBoot();
if (publicFormToken) window.location.hash = `#/formulario/${publicFormToken}`;

/**
 * Telas carregadas sob demanda: cada app vira um arquivo próprio, baixado só quando aberto (o login e a lista de
 * organizações não esperam o código do CRM, dos Formulários etc.). O Vite já pré-carrega os arquivos que um pedaço usa.
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return async () => ({ Component: (await load())[name] });
}

export const router = createHashRouter([
  { index: true, element: <Navigate to="/login" replace /> },
  // Fora dos guardas: o cliente não tem conta.
  { path: 'formulario/:token', lazy: page(() => import('./pages/public/PublicFormPage'), 'PublicFormPage') },
  // Convidados dos apps ao vivo (sem login): link do convite e entrada pelo PIN.
  { path: 'ao-vivo/:invite', lazy: page(() => import('./pages/live/LiveGuestPage'), 'LiveGuestPage') },
  { path: 'entrar', lazy: page(() => import('./pages/live/LivePinPage'), 'LivePinPage') },
  { path: 'r/:code', lazy: page(() => import('./pages/meet/MeetGuestPage'), 'MeetGuestPage') },
  {
    element: <GuestOnly />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'esqueci-senha', element: <ForgotPasswordPage /> },
          { path: 'redefinir-senha', element: <ResetPasswordPage /> },
        ],
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: (
          <NotificationsProvider>
            <OrganizationsProvider>
              {/* Chamada ativa acima de todas as telas logadas: ir ao perfil, às notificações ou a outra org não derruba. */}
              <ActiveCallProvider>
                <Outlet />
              </ActiveCallProvider>
            </OrganizationsProvider>
          </NotificationsProvider>
        ),
        children: [
          { path: 'organizacoes', element: <OrganizationsPage /> },
          { path: 'usuarios', lazy: page(() => import('./pages/users/UsersPage'), 'UsersPage') },
          { path: 'app', lazy: page(() => import('./pages/install/InstallPage'), 'InstallPage') },
          { path: 'notificacoes', lazy: page(() => import('./pages/notifications/NotificationsPage'), 'NotificationsPage') },
          { path: 'perfil', lazy: page(() => import('./pages/profile/ProfilePage'), 'ProfilePage') },
          {
            path: 'o/:orgKey',
            element: <OrgLayout />,
            children: [
              { index: true, element: <OrgHomePage /> },
              { path: 'membros', lazy: page(() => import('./pages/org/OrgMembersPage'), 'OrgMembersPage') },
              { path: 'configuracoes', lazy: page(() => import('./pages/org/OrgSettingsPage'), 'OrgSettingsPage') },
              { path: 'aplicativos', lazy: page(() => import('./apps/AppStorePage'), 'AppStorePage') },
              { path: 'projetos', lazy: page(() => import('./pages/org/OrgProjectsPage'), 'OrgProjectsPage') },
              {
                path: 'projetos/:projectKey',
                lazy: page(() => import('./apps/kanban/KanbanLayout'), 'KanbanLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/kanban/KanbanBoardPage'), 'KanbanBoardPage') },
                  { path: 'lista', lazy: page(() => import('./apps/kanban/KanbanListPage'), 'KanbanListPage') },
                  { path: 'epicos', lazy: page(() => import('./apps/kanban/KanbanListPage'), 'KanbanEpicsPage') },
                  { path: 'configuracoes', lazy: page(() => import('./apps/kanban/KanbanConfigPage'), 'KanbanConfigPage') },
                  { path: 'itens/:itemKey', lazy: page(() => import('./apps/kanban/KanbanItemPage'), 'KanbanItemPage') },
                ],
              },
              { path: 'p/:projectKey', element: <OldProjectRoute /> },
              {
                path: 'crm',
                lazy: page(() => import('./apps/crm/CrmLayout'), 'CrmLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/crm/CrmBoardPage'), 'CrmBoardPage') },
                  { path: 'tarefas', lazy: page(() => import('./apps/crm/CrmTasksPage'), 'CrmTasksPage') },
                  { path: ':dealId', lazy: page(() => import('./apps/crm/DealPage'), 'DealPage') },
                ],
              },
              {
                path: 'formularios',
                lazy: page(() => import('./apps/forms/FormsLayout'), 'FormsLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/forms/FormsListPage'), 'FormsListPage') },
                  { path: ':formId', lazy: page(() => import('./apps/forms/FormEditorPage'), 'FormEditorPage') },
                ],
              },
              {
                path: 'contatos',
                lazy: page(() => import('./apps/contacts/ContactsLayout'), 'ContactsLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/contacts/ContactsListPage'), 'ContactsListPage') },
                  { path: ':contactId', lazy: page(() => import('./apps/contacts/ContactFormPage'), 'ContactFormPage') },
                ],
              },
              {
                path: 'documentos',
                lazy: page(() => import('./apps/docs/DocsLayout'), 'DocsLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/docs/DocsHomePage'), 'DocsHomePage') },
                  { path: ':itemId', lazy: page(() => import('./apps/docs/DocPage'), 'DocPage') },
                ],
              },
              {
                path: 'conversas',
                lazy: page(() => import('./apps/chat/ChatLayout'), 'ChatLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/chat/ChatLayout'), 'ChatHomePage') },
                  { path: 'feed', lazy: page(() => import('./apps/chat/FeedPage'), 'FeedPage') },
                  { path: ':conversationId', lazy: page(() => import('./apps/chat/ChatRoom'), 'ChatRoomPage') },
                  { path: ':conversationId/chamada', lazy: page(() => import('./apps/chat/ChatCallPage'), 'ChatCallPage') },
                ],
              },
              { path: 'okrs', lazy: page(() => import('./apps/okrs/OkrsPage'), 'OkrsPage') },
              { path: 'agenda', lazy: page(() => import('./apps/agenda/AgendaPage'), 'AgendaPage') },
              { path: 'flow', lazy: page(() => import('./apps/flow/FlowHomePage'), 'FlowHomePage') },
              { path: 'flow/:flowId', lazy: page(() => import('./apps/flow/FlowPage'), 'FlowPage') },
              {
                path: 'desempenho',
                lazy: page(() => import('./apps/performance/PerfLayout'), 'PerfLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/performance/PerfHomePage'), 'PerfHomePage') },
                  { path: 'ciclos', lazy: page(() => import('./apps/performance/PerfCyclesPage'), 'PerfCyclesPage') },
                  { path: 'ciclos/:cycleId', lazy: page(() => import('./apps/performance/PerfCyclePage'), 'PerfCyclePage') },
                  { path: 'avaliacoes/:reviewId', lazy: page(() => import('./apps/performance/PerfReviewPage'), 'PerfReviewPage') },
                  { path: 'feedbacks', lazy: page(() => import('./apps/performance/PerfFeedbacksPage'), 'PerfFeedbacksPage') },
                ],
              },
              {
                path: 'rh',
                lazy: page(() => import('./apps/hr/HrLayout'), 'HrLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/hr/HrPeoplePage'), 'HrPeoplePage') },
                  { path: 'organograma', lazy: page(() => import('./apps/hr/HrOrgChartPage'), 'HrOrgChartPage') },
                  { path: 'projetos', lazy: page(() => import('./apps/hr/HrProjectsPage'), 'HrProjectsPage') },
                  { path: 'ausencias', lazy: page(() => import('./apps/hr/HrAbsencesPage'), 'HrAbsencesPage') },
                  { path: 'estrutura', lazy: page(() => import('./apps/hr/HrStructurePage'), 'HrStructurePage') },
                  { path: 'pessoas/novo', lazy: page(() => import('./apps/hr/HrPersonFormPage'), 'HrPersonFormPage') },
                  { path: 'pessoas/:personId', lazy: page(() => import('./apps/hr/HrPersonPage'), 'HrPersonPage') },
                  { path: 'pessoas/:personId/editar', lazy: page(() => import('./apps/hr/HrPersonFormPage'), 'HrPersonFormPage') },
                ],
              },
              { path: 'okrs/:objectiveId', lazy: page(() => import('./apps/okrs/OkrObjectivePage'), 'OkrObjectivePage') },
              {
                path: 'reunioes',
                lazy: page(() => import('./apps/meet/MeetLayout'), 'MeetLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/meet/MeetListPage'), 'MeetListPage') },
                  { path: ':meetingId', lazy: page(() => import('./apps/meet/MeetRoomPage'), 'MeetRoomPage') },
                ],
              },
              {
                path: 'roleta',
                lazy: page(() => import('./apps/wheel/WheelLayout'), 'WheelLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/wheel/WheelListPage'), 'WheelListPage') },
                  { path: ':wheelId', lazy: page(() => import('./apps/wheel/WheelPage'), 'WheelPage') },
                ],
              },
              {
                path: 'retro',
                lazy: page(() => import('./apps/retro/RetroLayout'), 'RetroLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/retro/RetroListPage'), 'RetroListPage') },
                  { path: 'acoes', lazy: page(() => import('./apps/retro/RetroActionsPage'), 'RetroActionsPage') },
                  { path: ':retroId', lazy: page(() => import('./apps/retro/RetroBoardPage'), 'RetroBoardPage') },
                ],
              },
              {
                path: 'poker',
                lazy: page(() => import('./apps/poker/PokerLayout'), 'PokerLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/poker/PokerListPage'), 'PokerListPage') },
                  { path: ':roomId', lazy: page(() => import('./apps/poker/PokerRoomPage'), 'PokerRoomPage') },
                ],
              },
              {
                path: 'quiz',
                lazy: page(() => import('./apps/quiz/QuizLayout'), 'QuizLayout'),
                children: [
                  { index: true, lazy: page(() => import('./apps/quiz/QuizListPage'), 'QuizListPage') },
                  { path: 'novo', lazy: page(() => import('./apps/quiz/QuizEditorPage'), 'QuizEditorPage') },
                  { path: 'partida/:gameId', lazy: page(() => import('./apps/quiz/QuizGamePage'), 'QuizGamePage') },
                  { path: ':quizId/editar', lazy: page(() => import('./apps/quiz/QuizEditorPage'), 'QuizEditorPage') },
                ],
              },
              // Apps ainda sem tela própria (o AppGate recusa ids fora do catálogo).
              { path: ':appId', lazy: page(() => import('./apps/ComingSoonPage'), 'ComingSoonPage') },
            ],
          },
        ],
      },
      // Rotas antigas.
      { path: 'inicio', element: <Navigate to="/organizacoes" replace /> },
      { path: 'projetos', element: <Navigate to="/organizacoes" replace /> },
      { path: 'p/:key', element: <Navigate to="/organizacoes" replace /> },
    ],
  },
  { path: '*', element: <Navigate to="/login" replace /> },
]);

/** Endereço antigo de projeto (#/o/ACME/p/SHV) → novo (#/o/ACME/projetos/SHV). */
function OldProjectRoute() {
  const { orgKey, projectKey } = useParams();
  return <Navigate to={`/o/${orgKey}/projetos/${projectKey}`} replace />;
}
