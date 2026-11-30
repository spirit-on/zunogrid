import { Button, Center, Loader, Stack, Text, Title } from '@mantine/core';
import { createContext, useContext, useEffect } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router';
import { useMediaQuery } from '@mantine/hooks';
import { isGlobalManager, type Organization, type Project } from '@smarthub/shared';
import { api } from '../api';
import { useSession } from '../auth/useAuth';
import { useList } from '../entities/useList';
import { loadOrgAvatars } from '../lib/avatars';
import { ActiveCallProvider, VoiceDock } from '../apps/chat/activeCall';
import { OrgChat } from '../apps/chat/OrgChat';
import { useOrganizations } from './OrganizationsProvider';

interface OrgValue {
  org: Organization;
  projects: ReturnType<typeof useList<Project>>;
  /** Se faz sentido mostrar o caminho de volta para a lista de organizações. */
  hasOrgSwitch: boolean;
}
const OrgContext = createContext<OrgValue | null>(null);

/** A org da rota, se houver (telas fora de uma org, como a lista de organizações, não têm). */
export const useOptionalOrg = () => useContext(OrgContext);

export function useOrg(): OrgValue {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg precisa estar dentro de <OrgLayout>.');
  return ctx;
}

/** Rotas #/o/:orgKey/*: acha a organização pela chave e carrega os projetos dela. */
export function OrgLayout() {
  const { orgKey = '' } = useParams();
  const { user } = useSession();
  const { state } = useOrganizations();

  if (state.status === 'loading') return <FullScreenLoader />;
  const org = state.status === 'ready' ? state.data.find((o) => o.key === orgKey.toUpperCase()) : undefined;
  if (!org) {
    return (
      <NotFound
        title="Organização não encontrada"
        message={state.status === 'error' ? state.message : 'Ela não existe ou você não faz parte dela.'}
        to="/organizacoes"
        action="Ver organizações"
      />
    );
  }
  const hasOrgSwitch = isGlobalManager(user.role) || (state.status === 'ready' && state.data.length > 1);
  return <OrgScope key={org.id} org={org} hasOrgSwitch={hasOrgSwitch} />;
}

function OrgScope({ org, hasOrgSwitch }: { org: Organization; hasOrgSwitch: boolean }) {
  const { token } = useSession();
  const projects = useList(() => api.listProjects(token, org.id), [token, org.id], `projects.${org.id}`);
  useEffect(() => loadOrgAvatars(token, org.id), [token, org.id]);
  return (
    <OrgContext.Provider value={{ org, projects, hasOrgSwitch }}>
      {/* Chamada das Conversas acima das telas: navegar não derruba a voz (como no Discord). */}
      <ActiveCallProvider>
        <OrgChat>
          <Outlet />
          <FloatingVoiceDock />
        </OrgChat>
      </ActiveCallProvider>
    </OrgContext.Provider>
  );
}

/**
 * Painel da voz fora da lista das Conversas: flutuando no canto (computador) ou embaixo (celular). Dentro das Conversas
 * no computador ele fica no pé da lista; no celular, dentro das Conversas, fica logo acima do campo de mensagem.
 */
function FloatingVoiceDock() {
  const location = useLocation();
  const desktop = useMediaQuery('(min-width: 36em)');
  const inChat = /\/conversas(\/|$)/.test(location.pathname);
  if (inChat && desktop) return null;
  return <VoiceDock floating top={inChat} />;
}

export function FullScreenLoader() {
  return (
    <Center h="100dvh">
      <Loader />
    </Center>
  );
}

export function NotFound({ title, message, to, action }: { title: string; message: string; to: string; action: string }) {
  return (
    <Center h="100dvh" p="md">
      <Stack align="center" ta="center" gap="sm" maw={340}>
        <Title order={3}>{title}</Title>
        <Text c="dimmed" size="sm">
          {message}
        </Text>
        <Button component={Link} to={to} mt="xs">
          {action}
        </Button>
      </Stack>
    </Center>
  );
}
