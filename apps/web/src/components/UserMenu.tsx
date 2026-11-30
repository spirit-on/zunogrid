import { Avatar, Badge, Group, Menu, Text, UnstyledButton } from '@mantine/core';
import { IconBell, IconDownload, IconLogout, IconUserCircle, IconUsers } from '@tabler/icons-react';
import { Link } from 'react-router';
import { isGlobalManager } from '@smarthub/shared';
import { useAuth, useSession } from '../auth/useAuth';
import { useAvatar } from '../lib/avatars';

const ROLE_LABEL = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: null } as const;

export function initials(text: string) {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

/** Avatar do usuário logado com e-mail, papel e "Sair". */
export function UserMenu() {
  const { signOut } = useAuth();
  const { user } = useSession();
  const roleLabel = ROLE_LABEL[user.role];
  const photo = useAvatar(user.email);

  return (
    <Menu position="bottom-end" width={240}>
      <Menu.Target>
        <UnstyledButton aria-label="Menu do usuário" className="touch-target">
          <Group gap="xs" wrap="nowrap">
            <Avatar src={photo} size={30} radius="xl" color="brand">
              {initials(user.name || user.email)}
            </Avatar>
            <Text size="sm" fw={500} visibleFrom="sm" truncate maw={160}>
              {user.name}
            </Text>
          </Group>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <Group gap={6} wrap="nowrap" justify="space-between">
            <Text size="xs" c="dimmed" truncate>
              {user.email}
            </Text>
            {roleLabel && (
              <Badge size="xs" variant="light">
                {roleLabel}
              </Badge>
            )}
          </Group>
        </Menu.Label>
        <Menu.Item component={Link} to="/perfil" leftSection={<IconUserCircle size={16} />} py="sm">
          Meu perfil
        </Menu.Item>
        <Menu.Item component={Link} to="/notificacoes" leftSection={<IconBell size={16} />} py="sm">
          Notificações
        </Menu.Item>
        <Menu.Item component={Link} to="/app" leftSection={<IconDownload size={16} />} py="sm">
          Instalar o app
        </Menu.Item>
        {isGlobalManager(user.role) && (
          <Menu.Item component={Link} to="/usuarios" leftSection={<IconUsers size={16} />} py="sm">
            Usuários
          </Menu.Item>
        )}
        <Menu.Item color="red" leftSection={<IconLogout size={16} />} onClick={signOut} py="sm">
          Sair
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
