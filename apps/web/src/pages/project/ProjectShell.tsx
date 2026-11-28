import { AppShell, Burger, Text, Title } from '@mantine/core';
import { AppFooter } from '../../components/legal/AppFooter';
import { useDisclosure } from '@mantine/hooks';
import { useParams } from 'react-router';
import { AppHeader } from '../../components/AppHeader';
import { EntityAvatar } from '../../components/EntityAvatar';
import { HeaderTitle } from '../../components/HeaderTitle';
import { AppGate } from '../../apps/AppGate';
import { FullScreenLoader, NotFound, useOrg } from '../../orgs/OrgLayout';

/** Área de um projeto (#/o/:orgKey/projetos/:projectKey). Os módulos entram no navbar. */
export function ProjectShell() {
  return (
    <AppGate app="projetos">
      <ProjectArea />
    </AppGate>
  );
}

function ProjectArea() {
  const { projectKey = '' } = useParams();
  const [opened, { toggle }] = useDisclosure();
  const { org, projects } = useOrg();
  const { state } = projects;

  if (state.status === 'loading') return <FullScreenLoader />;

  const project = state.status === 'ready' ? state.data.find((p) => p.key === projectKey.toUpperCase()) : undefined;
  if (!project) {
    return (
      <NotFound
        title="Projeto não encontrado"
        message={state.status === 'error' ? state.message : `${org.name} não tem projeto com a chave ${projectKey.toUpperCase()}.`}
        to={`/o/${org.key}/projetos`}
        action="Ver projetos"
      />
    );
  }

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 240, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      padding={{ base: 'sm', sm: 'md' }}
    >
      <AppShell.Header>
        <AppHeader
          left={
            <>
              <Burger
                opened={opened}
                onClick={toggle}
                hiddenFrom="sm"
                size="sm"
                className="touch-target"
                aria-label={opened ? 'Fechar menu' : 'Abrir menu'}
              />
              <HeaderTitle
                back={{ to: `/o/${org.key}/projetos`, label: `Projetos de ${org.name}` }}
                icon={<EntityAvatar entity={project} size={28} />}
                title={project.name}
              />
            </>
          }
        />
      </AppShell.Header>

      <AppShell.Navbar p="md">
        <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb={4}>
          {org.name}
        </Text>
        <Text size="sm" c="dimmed">
          Nenhum módulo ainda.
        </Text>
      </AppShell.Navbar>

      <AppShell.Main>
        <Title order={2}>{project.name}</Title>
        <Text mt="xs" c="dimmed">
          {org.name} · chave {project.key}. Os módulos do projeto vão aparecer no menu.
        </Text>
        <AppFooter />
      </AppShell.Main>
    </AppShell>
  );
}
