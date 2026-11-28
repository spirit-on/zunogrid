import { AppShell, Container } from '@mantine/core';
import type { ReactNode } from 'react';
import { AppHeader } from './AppHeader';
import { AppFooter } from './legal/AppFooter';
import classes from './GridPage.module.css';

/** Moldura das telas: cabeçalho + conteúdo ocupando a largura toda da tela. */
export function GridPage({ left, children }: { left: ReactNode; children: ReactNode }) {
  return (
    <AppShell header={{ height: 56 }} padding={0}>
      <AppShell.Header>
        <AppHeader left={left} />
      </AppShell.Header>
      <AppShell.Main className={classes.main}>
        <Container fluid w="100%" px={{ base: 'md', sm: 'xl' }} pt={{ base: 'lg', sm: 'xl' }} pb="md" className={classes.body}>
          {children}
        </Container>
        <AppFooter />
      </AppShell.Main>
    </AppShell>
  );
}
