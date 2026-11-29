import { AppShell, Burger } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Outlet } from 'react-router';
import { AppHeader } from '../../components/AppHeader';
import { HeaderTitle } from '../../components/HeaderTitle';
import { AppFooter } from '../../components/legal/AppFooter';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { DocsTree } from './DocsTree';
import { DocTreeContext, useDocTreeState } from './useDocTree';

/** Rotas #/o/:orgKey/documentos/*: árvore de páginas à esquerda (atrás do menu no celular) e a página à direita. */
export function DocsLayout() {
  return (
    <AppGate app="documentos">
      <DocsArea />
    </AppGate>
  );
}

function DocsArea() {
  const { org } = useOrg();
  const tree = useDocTreeState();
  const [opened, { toggle, close }] = useDisclosure();
  return (
    <DocTreeContext.Provider value={tree}>
      <AppShell header={{ height: 56 }} navbar={{ width: 300, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding={0}>
        <AppShell.Header>
          <AppHeader
            left={
              <>
                <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" className="touch-target" aria-label={opened ? 'Fechar páginas' : 'Abrir páginas'} />
                <HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="documentos" size={28} />} title="Documentos" />
              </>
            }
          />
        </AppShell.Header>
        <AppShell.Navbar p="sm">
          <DocsTree onNavigate={close} />
        </AppShell.Navbar>
        <AppShell.Main style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
          <div style={{ flex: 1, padding: 'var(--mantine-spacing-md) clamp(16px, 4vw, 48px) 0' }}>
            <Outlet />
          </div>
          <AppFooter />
        </AppShell.Main>
      </AppShell>
    </DocTreeContext.Provider>
  );
}
