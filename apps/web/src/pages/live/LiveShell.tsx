import { Box, Container, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { ColorSchemeToggle } from '../../components/ColorSchemeToggle';
import { EntityAvatar } from '../../components/EntityAvatar';
import { Logo } from '../../components/Isotype';
import { AppFooter } from '../../components/legal/AppFooter';

/** Moldura das telas públicas dos apps ao vivo (convidados): marca, org (se já se sabe) e rodapé. */
export function LiveShell({ org, narrow, children }: { org?: { name: string; logo: string | null } | null; narrow?: boolean; children: ReactNode }) {
  return (
    <Box mih="100dvh" style={{ display: 'flex', flexDirection: 'column', background: 'var(--zg-page-bg)' }}>
      <Group justify="space-between" px={{ base: 'sm', sm: 'md' }} py="sm" gap="sm" wrap="nowrap">
        {org ? (
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <EntityAvatar entity={{ key: org.name, name: org.name, logo: org.logo }} size={32} />
            <Text fw={600} truncate>
              {org.name}
            </Text>
          </Group>
        ) : (
          <Logo height={24} />
        )}
        <ColorSchemeToggle />
      </Group>
      <Container fluid={!narrow} size={narrow ? 440 : undefined} w="100%" px={{ base: 'sm', sm: 'md' }} pb="md" style={{ flex: 1 }}>
        {children}
      </Container>
      <AppFooter />
    </Box>
  );
}
