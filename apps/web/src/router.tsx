import { createHashRouter, Navigate, Outlet, useParams } from 'react-router';
import { readPublicFormBoot } from './api';
import { AppStorePage } from './apps/AppStorePage';
import { ComingSoonPage } from './apps/ComingSoonPage';
import { ContactFormPage } from './apps/contacts/ContactFormPage';
import { CrmBoardPage } from './apps/crm/CrmBoardPage';
import { CrmLayout } from './apps/crm/CrmLayout';
import { CrmTasksPage } from './apps/crm/CrmTasksPage';
import { FormEditorPage } from './apps/forms/FormEditorPage';
import { FormsLayout } from './apps/forms/FormsLayout';
import { FormsListPage } from './apps/forms/FormsListPage';
import { DealPage } from './apps/crm/DealPage';
import { ContactsLayout } from './apps/contacts/ContactsLayout';
import { ContactsListPage } from './apps/contacts/ContactsListPage';
import { OrgHomePage } from './apps/OrgHomePage';
import { RetroBoardPage } from './apps/retro/RetroBoardPage';
import { RetroLayout } from './apps/retro/RetroLayout';
import { QuizEditorPage } from './apps/quiz/QuizEditorPage';
import { QuizGamePage } from './apps/quiz/QuizGamePage';
import { QuizLayout } from './apps/quiz/QuizLayout';
import { QuizListPage } from './apps/quiz/QuizListPage';
import { PokerLayout } from './apps/poker/PokerLayout';
import { PokerListPage } from './apps/poker/PokerListPage';
import { PokerRoomPage } from './apps/poker/PokerRoomPage';
import { RetroActionsPage } from './apps/retro/RetroActionsPage';
import { RetroListPage } from './apps/retro/RetroListPage';
import { WheelLayout } from './apps/wheel/WheelLayout';
import { WheelListPage } from './apps/wheel/WheelListPage';
import { WheelPage } from './apps/wheel/WheelPage';
import { GuestOnly, RequireAuth } from './auth/guards';
import { OrganizationsProvider } from './orgs/OrganizationsProvider';
import { OrgLayout } from './orgs/OrgLayout';
import { AuthLayout } from './pages/auth/AuthLayout';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { OrgMembersPage } from './pages/org/OrgMembersPage';
import { OrgProjectsPage } from './pages/org/OrgProjectsPage';
import { OrganizationsPage } from './pages/orgs/OrganizationsPage';
import { UsersPage } from './pages/users/UsersPage';
import { ProjectShell } from './pages/project/ProjectShell';
import { PublicFormPage } from './pages/public/PublicFormPage';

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

export const router = createHashRouter([
  { index: true, element: <Navigate to="/login" replace /> },
  // Fora dos guardas: o cliente não tem conta.
  { path: 'formulario/:token', element: <PublicFormPage /> },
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
          <OrganizationsProvider>
            <Outlet />
          </OrganizationsProvider>
        ),
        children: [
          { path: 'organizacoes', element: <OrganizationsPage /> },
          { path: 'usuarios', element: <UsersPage /> },
          {
            path: 'o/:orgKey',
            element: <OrgLayout />,
            children: [
              { index: true, element: <OrgHomePage /> },
              { path: 'membros', element: <OrgMembersPage /> },
              { path: 'aplicativos', element: <AppStorePage /> },
              { path: 'projetos', element: <OrgProjectsPage /> },
              { path: 'projetos/:projectKey', element: <ProjectShell /> },
              { path: 'p/:projectKey', element: <OldProjectRoute /> },
              {
                path: 'crm',
                element: <CrmLayout />,
                children: [
                  { index: true, element: <CrmBoardPage /> },
                  { path: 'tarefas', element: <CrmTasksPage /> },
                  { path: ':dealId', element: <DealPage /> },
                ],
              },
              {
                path: 'formularios',
                element: <FormsLayout />,
                children: [
                  { index: true, element: <FormsListPage /> },
                  { path: ':formId', element: <FormEditorPage /> },
                ],
              },
              {
                path: 'contatos',
                element: <ContactsLayout />,
                children: [
                  { index: true, element: <ContactsListPage /> },
                  { path: ':contactId', element: <ContactFormPage /> },
                ],
              },
              {
                path: 'roleta',
                element: <WheelLayout />,
                children: [
                  { index: true, element: <WheelListPage /> },
                  { path: ':wheelId', element: <WheelPage /> },
                ],
              },
              {
                path: 'retro',
                element: <RetroLayout />,
                children: [
                  { index: true, element: <RetroListPage /> },
                  { path: 'acoes', element: <RetroActionsPage /> },
                  { path: ':retroId', element: <RetroBoardPage /> },
                ],
              },
              {
                path: 'poker',
                element: <PokerLayout />,
                children: [
                  { index: true, element: <PokerListPage /> },
                  { path: ':roomId', element: <PokerRoomPage /> },
                ],
              },
              {
                path: 'quiz',
                element: <QuizLayout />,
                children: [
                  { index: true, element: <QuizListPage /> },
                  { path: 'novo', element: <QuizEditorPage /> },
                  { path: 'partida/:gameId', element: <QuizGamePage /> },
                  { path: ':quizId/editar', element: <QuizEditorPage /> },
                ],
              },
              // Apps ainda sem tela própria (o AppGate recusa ids fora do catálogo).
              { path: ':appId', element: <ComingSoonPage /> },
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
