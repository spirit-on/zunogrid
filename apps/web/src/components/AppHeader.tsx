import { Group } from '@mantine/core';
import type { ReactNode } from 'react';
import { ColorSchemeToggle } from './ColorSchemeToggle';
import { HeaderShortcuts } from './HeaderShortcuts';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';

/** Conteúdo do AppShell.Header: identidade à esquerda, ações + tema + usuário à direita. */
export function AppHeader({ left, actions }: { left: ReactNode; actions?: ReactNode }) {
  return (
    <Group h="100%" px={{ base: 'xs', sm: 'md' }} justify="space-between" wrap="nowrap" gap="xs">
      <Group gap="xs" wrap="nowrap" miw={0} style={{ flex: 1 }}>
        {left}
      </Group>
      <Group gap="xs" wrap="nowrap">
        {actions}
        <HeaderShortcuts />
        <NotificationBell />
        <ColorSchemeToggle />
        <UserMenu />
      </Group>
    </Group>
  );
}
