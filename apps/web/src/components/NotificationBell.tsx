import { ActionIcon, Anchor, Badge, Button, Group, Indicator, Popover, ScrollArea, Stack, Text, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconBell, IconSettings } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { NOTIFY_KINDS, type AppNotification } from '@smarthub/shared';
import { useNotifications } from '../lib/notifications';
import classes from './NotificationBell.module.css';

const time = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function whenLabel(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `há ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `há ${Math.floor(diff / 3_600_000)} h`;
  return time.format(new Date(iso));
}

/** Uma notificação (sino e tela de notificações): tocar marca como lida e abre o lugar. */
export function NotificationItem({ n, onOpen }: { n: AppNotification; onOpen(n: AppNotification): void }) {
  return (
    <UnstyledButton className={classes.item} data-unread={!n.read || undefined} onClick={() => onOpen(n)}>
      <Group gap={6} wrap="nowrap" justify="space-between">
        <Badge size="xs" variant="light">
          {NOTIFY_KINDS.find((k) => k.value === n.kind)?.label ?? n.kind}
        </Badge>
        <Text size="xs" c="dimmed">
          {n.orgName ? `${n.orgName} · ` : ''}
          {whenLabel(n.createdAt)}
        </Text>
      </Group>
      <Text size="sm" fw={n.read ? 500 : 700} mt={4} lineClamp={2}>
        {n.title}
      </Text>
      {n.body && (
        <Text size="xs" c="dimmed" lineClamp={2}>
          {n.body}
        </Text>
      )}
    </UnstyledButton>
  );
}

/** Sino do topo (em toda tela logada): não lidas ao vivo, as últimas e o atalho para as preferências. */
export function NotificationBell() {
  const ctx = useNotifications();
  const navigate = useNavigate();
  const [opened, setOpened] = useState(false);
  const mobile = useMediaQuery('(max-width: 36em)');
  if (!ctx) return null;
  const unread = ctx.page?.unread ?? 0;
  const items = ctx.page?.items.slice(0, 20) ?? [];
  const open = (n: AppNotification) => {
    setOpened(false);
    if (!n.read) void ctx.markRead([n.id]);
    navigate(n.path);
  };
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" width={mobile ? 'calc(100vw - 16px)' : 380} shadow="md" radius="sm" withinPortal>
      <Popover.Target>
        <Indicator label={unread > 99 ? '99+' : unread} size={16} disabled={!unread} color="red" offset={6}>
          <ActionIcon variant="default" size={34} onClick={() => setOpened((o) => !o)} aria-label={unread ? `Notificações: ${unread} não lidas` : 'Notificações'} className="touch-target">
            <IconBell size={18} />
          </ActionIcon>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Group justify="space-between" px="sm" py={8} className={classes.head}>
          <Text fw={700}>Notificações</Text>
          <Group gap={4}>
            {unread > 0 && (
              <Button size="compact-sm" variant="subtle" onClick={() => void ctx.markRead(null)}>
                Marcar todas como lidas
              </Button>
            )}
            <ActionIcon variant="subtle" component={Link} to="/notificacoes" onClick={() => setOpened(false)} aria-label="Preferências de notificação" className="touch-target">
              <IconSettings size={18} />
            </ActionIcon>
          </Group>
        </Group>
        <ScrollArea.Autosize mah={mobile ? '70dvh' : 460} type="auto">
          {items.length === 0 ? (
            <Text size="sm" c="dimmed" p="md" ta="center">
              Nada por aqui ainda.
            </Text>
          ) : (
            <Stack gap={0}>
              {items.map((n) => (
                <NotificationItem key={n.id} n={n} onOpen={open} />
              ))}
            </Stack>
          )}
        </ScrollArea.Autosize>
        <Text ta="center" py={8} className={classes.foot}>
          <Anchor component={Link} to="/notificacoes" size="sm" onClick={() => setOpened(false)}>
            Ver todas e configurar
          </Anchor>
        </Text>
      </Popover.Dropdown>
    </Popover>
  );
}
