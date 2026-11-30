import { ActionIcon, Anchor, Badge, Indicator, Popover, ScrollArea, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMessageCircle, IconVideoPlus } from '@tabler/icons-react';
import { useContext, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ChatConversation } from '@smarthub/shared';
import { api, errorMessage } from '../api';
import { ConversationMark } from '../apps/chat/bits';
import { useMiniChat } from '../apps/chat/OrgChat';
import { ChatContext } from '../apps/chat/useChat';
import { useSession } from '../auth/useAuth';
import { useOptionalOrg } from '../orgs/OrgLayout';
import { canUseApp } from '../orgs/useAppRole';
import { AgendaShortcut } from '../apps/agenda/AgendaShortcut';
import classes from './HeaderShortcuts.module.css';

/**
 * Atalhos do topo dentro de uma org: as Conversas (não lidas, as recentes; no computador abre a janelinha de chat sem
 * sair do app), a Agenda (resumo de hoje e amanhã) e "Reunião agora". Fora de uma org, ou sem os apps, não aparecem.
 */
export function HeaderShortcuts() {
  const ctx = useOptionalOrg();
  const chat = useContext(ChatContext);
  const mini = useMiniChat();
  const { token } = useSession();
  const navigate = useNavigate();
  const desktop = useMediaQuery('(min-width: 48em)');
  const [opened, setOpened] = useState(false);
  const [starting, setStarting] = useState(false);
  if (!ctx) return null;
  const { org } = ctx;
  const canMeet = canUseApp(org, 'reunioes') && org.appRoles.reunioes !== 'VIEWER';

  const startMeeting = async () => {
    setStarting(true);
    try {
      const m = await api.createMeeting(token, org.id, { name: '', adhoc: true });
      navigate(`/o/${org.key}/reunioes/${m.id}`);
    } catch (err) {
      window.alert(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  const openConversation = (c: ChatConversation) => {
    setOpened(false);
    if (desktop && mini) mini.open(c.id);
    else navigate(`/o/${org.key}/conversas/${c.id}`);
  };

  const recent =
    chat?.status === 'ready'
      ? [...chat.conversations]
          .filter((c) => c.joined && !c.archived)
          .sort((a, b) => chat.unread(b) - chat.unread(a) || (b.lastAt || '').localeCompare(a.lastAt || ''))
          .slice(0, 12)
      : [];

  return (
    <>
      {canMeet && (
        <Tooltip label="Reunião agora">
          <ActionIcon variant="default" size={34} loading={starting} onClick={() => void startMeeting()} aria-label="Começar uma reunião agora" className="touch-target" visibleFrom="xs">
            <IconVideoPlus size={18} />
          </ActionIcon>
        </Tooltip>
      )}
      {canUseApp(org, 'agenda') && <AgendaShortcut org={org} />}
      {chat && (
        <Popover opened={opened} onChange={setOpened} position="bottom-end" width={340} shadow="md" radius="sm" withinPortal>
          <Popover.Target>
            <Indicator label={chat.totalUnread > 99 ? '99+' : chat.totalUnread} size={16} disabled={!chat.totalUnread} color="red" offset={6}>
              <ActionIcon variant="default" size={34} onClick={() => setOpened((o) => !o)} aria-label={chat.totalUnread ? `Conversas: ${chat.totalUnread} não lidas` : 'Conversas'} className="touch-target">
                <IconMessageCircle size={18} />
              </ActionIcon>
            </Indicator>
          </Popover.Target>
          <Popover.Dropdown p={0}>
            <Text fw={700} px="sm" py={8} className={classes.head}>
              Conversas
            </Text>
            <ScrollArea.Autosize mah={420} type="auto">
              {recent.length === 0 ? (
                <Text size="sm" c="dimmed" p="md">
                  Nenhuma conversa ainda.
                </Text>
              ) : (
                <Stack gap={0}>
                  {recent.map((c) => {
                    const unread = chat.unread(c);
                    return (
                      <UnstyledButton key={c.id} className={classes.row} onClick={() => openConversation(c)}>
                        <ConversationMark c={c} me={chat.inbox!.me} people={chat.people} title={chat.titleOf(c)} size={32} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Text size="sm" fw={unread ? 700 : 500} truncate>
                            {c.kind === 'CHANNEL' ? `#${chat.titleOf(c)}` : chat.titleOf(c)}
                          </Text>
                          <Text size="xs" c="dimmed" truncate>
                            {c.lastPreview || c.description || ' '}
                          </Text>
                        </div>
                        {unread > 0 && (
                          <Badge size="sm" circle={unread < 10} color="brand">
                            {unread > 99 ? '99+' : unread}
                          </Badge>
                        )}
                      </UnstyledButton>
                    );
                  })}
                </Stack>
              )}
            </ScrollArea.Autosize>
            <Text ta="center" py={8} className={classes.foot}>
              <Anchor component={Link} to={`/o/${org.key}/conversas`} size="sm" onClick={() => setOpened(false)}>
                Abrir as Conversas
              </Anchor>
            </Text>
          </Popover.Dropdown>
        </Popover>
      )}
    </>
  );
}
