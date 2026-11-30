import { ActionIcon, Badge, Button, Group, Menu, SegmentedControl, Text, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { IconBell, IconHash, IconHeadphones, IconMessagePlus, IconNews, IconPhone, IconPlus, IconSearch, IconVolume } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ChatConversation } from '@smarthub/shared';
import { useSession } from '../../auth/useAuth';
import { AppFooter } from '../../components/legal/AppFooter';
import { useOrg } from '../../orgs/OrgLayout';
import { api, errorMessage } from '../../api';
import { useActiveCall } from './activeCall';
import { ConversationMark } from './bits';
import { listTime } from './format';
import { NewChannelModal, NewDirectModal } from './NewConversation';
import { PushBanner } from './PushBanner';
import { StatusMenu } from './StatusMenu';
import { useChat } from './useChat';
import classes from './chat.module.css';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function ChatList({ activeId }: { activeId: string | null }) {
  const chat = useChat();
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [creating, setCreating] = useState<'channel' | 'direct' | null>(null);
  const [joining, setJoining] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = chat.inbox!.me;

  const active = useActiveCall();
  const [voiceBusy, setVoiceBusy] = useState<string | null>(null);
  const { channels, voices, directs, others } = useMemo(() => {
    const q = normalize(query.trim());
    const match = (c: ChatConversation) => (!q || normalize(chat.titleOf(c)).includes(q)) && (filter === 'all' || chat.unread(c) > 0);
    const visible = chat.conversations.filter(match);
    return {
      channels: visible.filter((c) => c.kind === 'CHANNEL' && c.joined && !c.archived && !c.voice),
      voices: visible.filter((c) => c.kind === 'CHANNEL' && c.joined && !c.archived && c.voice),
      directs: visible.filter((c) => c.kind === 'DIRECT'),
      others: filter === 'all' ? visible.filter((c) => c.kind === 'CHANNEL' && (!c.joined || c.archived)) : [],
    };
  }, [chat, query, filter]);

  const open = (c: ChatConversation) => navigate(`/o/${org.key}/conversas/${c.id}`);

  const join = async (c: ChatConversation) => {
    setJoining(c.id);
    setError(null);
    try {
      chat.upsert(await api.joinChatChannel(token, c.id));
      open(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setJoining(null);
    }
  };

  /** Entrar na voz direto pela lista (como no Discord): só microfone, sem prévia. */
  const joinVoice = async (c: ChatConversation) => {
    if (!active) return;
    setVoiceBusy(c.id);
    setError(null);
    try {
      await active.quickJoin(c.id, `#${chat.titleOf(c)}`, `/o/${org.key}/conversas/${c.id}`);
      chat.refreshCalls();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setVoiceBusy(null);
    }
  };

  /** Canal de voz: nome e, embaixo, quem está na sala agora (eu incluso, se estou conectado). */
  const voiceRow = (c: ChatConversation) => {
    const here = active?.current?.conversationId === c.id;
    const names = [...(chat.calls[c.id]?.names ?? [])];
    const myName = chat.nameOf(me);
    if (here && !names.includes(myName)) names.unshift(myName);
    const unread = chat.unread(c);
    return (
      <div key={c.id}>
        <div className={`${classes.voiceRow} ${c.id === activeId ? classes.itemActive : ''}`}>
          <Link to={`/o/${org.key}/conversas/${c.id}`} className={classes.voiceRowLink}>
            <IconVolume size={18} color={here ? 'var(--mantine-color-green-6)' : undefined} aria-hidden />
            <Text size="sm" fw={unread ? 700 : 500} className={classes.ellipsis} c={here ? 'green' : undefined}>
              {chat.titleOf(c)}
            </Text>
            {unread > 0 && (
              <Badge size="xs" circle={unread < 10} color="brand">
                {unread > 99 ? '99+' : unread}
              </Badge>
            )}
          </Link>
          {!here && (
            <Tooltip label="Entrar na voz">
              <ActionIcon variant="subtle" color="green" size={36} loading={voiceBusy === c.id} onClick={() => void joinVoice(c)} aria-label={`Entrar na voz de ${chat.titleOf(c)}`}>
                <IconHeadphones size={18} />
              </ActionIcon>
            </Tooltip>
          )}
        </div>
        {names.length > 0 && (
          <div className={classes.voicePeople}>
            {names.map((n) => (
              <Text key={n} size="xs" c="dimmed" className={classes.ellipsis}>
                <span className={classes.voicePersonDot} aria-hidden /> {n}
              </Text>
            ))}
          </div>
        )}
      </div>
    );
  };

  const row = (c: ChatConversation) => {
    const title = chat.titleOf(c);
    const unread = chat.unread(c);
    const call = chat.calls[c.id];
    const last = c.lastPreview ? `${c.lastAuthor === me ? 'Você' : chat.nameOf(c.lastAuthor).split(' ')[0]}: ${c.lastPreview}` : c.description || (c.kind === 'CHANNEL' ? 'Canal sem mensagens' : 'Diga olá 👋');
    return (
      <Link key={c.id} to={`/o/${org.key}/conversas/${c.id}`} className={`${classes.item} ${c.id === activeId ? classes.itemActive : ''}`}>
        <ConversationMark c={c} me={me} people={chat.people} title={title} />
        <div className={classes.itemBody}>
          <Group gap={6} wrap="nowrap" justify="space-between">
            <Group gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
              {c.voice && <IconVolume size={14} aria-label="Canal de voz" style={{ flex: 'none' }} />}
              <Text size="sm" fw={unread ? 700 : 500} className={classes.ellipsis}>
                {title}
              </Text>
            </Group>
            <Text size="xs" c="dimmed" style={{ flex: 'none' }}>
              {listTime(c.lastAt)}
            </Text>
          </Group>
          <Group gap={6} wrap="nowrap" justify="space-between">
            {call ? (
              <Text size="xs" c="green" fw={600} className={classes.ellipsis}>
                <IconPhone size={12} style={{ verticalAlign: -1 }} /> {call.names.join(', ') || `${call.people} na chamada`}
              </Text>
            ) : (
              <Text size="xs" c={unread ? undefined : 'dimmed'} fw={unread ? 600 : 400} className={classes.ellipsis}>
                {last}
              </Text>
            )}
            {unread > 0 && (
              <Badge size="sm" circle={unread < 10} color="brand" style={{ flex: 'none' }}>
                {unread > 99 ? '99+' : unread}
              </Badge>
            )}
          </Group>
        </div>
      </Link>
    );
  };

  return (
    <>
      <div style={{ padding: '10px 12px 6px' }}>
        <Group gap="xs" wrap="nowrap" mb="xs">
          <StatusMenu />
          <TextInput
            placeholder="Buscar"
            leftSection={<IconSearch size={16} />}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            style={{ flex: 1 }}
            aria-label="Buscar conversas"
          />
          <Menu position="bottom-end" shadow="md">
            <Menu.Target>
              <Tooltip label="Nova conversa">
                <ActionIcon variant="filled" size={42} aria-label="Nova conversa">
                  <IconPlus size={20} />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconMessagePlus size={16} />} onClick={() => setCreating('direct')}>
                Conversa direta
              </Menu.Item>
              {chat.inbox!.canCreateChannel && (
                <Menu.Item leftSection={<IconHash size={16} />} onClick={() => setCreating('channel')}>
                  Novo canal
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </Group>
        <SegmentedControl
          fullWidth
          size="xs"
          value={filter}
          onChange={(v) => setFilter(v as 'all' | 'unread')}
          data={[
            { value: 'all', label: 'Todas' },
            { value: 'unread', label: chat.totalUnread ? `Não lidas (${chat.totalUnread})` : 'Não lidas' },
          ]}
        />
      </div>
      <PushBanner />
      {error && (
        <Text c="red" size="sm" px="md" pb="xs">
          {error}
        </Text>
      )}
      <div className={`${classes.scroll} soft-scroll`} style={{ padding: '0 6px' }}>
        <Link to={`/o/${org.key}/conversas/feed`} className={`${classes.item} ${activeId === 'feed' ? classes.itemActive : ''}`}>
          <span className={classes.feedIcon} aria-hidden>
            <IconNews size={20} />
          </span>
          <div className={classes.itemBody}>
            <Text size="sm" fw={500}>
              Feed
            </Text>
            <Text size="xs" c="dimmed" className={classes.ellipsis}>
              Novidades de toda a organização
            </Text>
          </div>
        </Link>
        <div className={classes.sectionLabel}>Canais de texto</div>
        {channels.map(row)}
        {!channels.length && (
          <Text size="xs" c="dimmed" px="sm" py={4}>
            {query || filter === 'unread' ? 'Nenhum canal.' : 'Você ainda não está em nenhum canal.'}
          </Text>
        )}
        {voices.length > 0 && (
          <>
            <div className={classes.sectionLabel}>Canais de voz</div>
            {voices.map(voiceRow)}
          </>
        )}
        <div className={classes.sectionLabel}>Mensagens diretas</div>
        {directs.map(row)}
        {!directs.length && (
          <Group px="sm" py={4} gap="xs">
            <Text size="xs" c="dimmed">
              {query || filter === 'unread' ? 'Nenhuma conversa.' : 'Nenhuma conversa direta ainda.'}
            </Text>
            {!query && filter === 'all' && (
              <Button variant="subtle" size="compact-xs" leftSection={<IconMessagePlus size={14} />} onClick={() => setCreating('direct')}>
                Começar
              </Button>
            )}
          </Group>
        )}
        {others.length > 0 && (
          <>
            <div className={classes.sectionLabel}>Outros canais</div>
            {others.map((c) =>
              c.joined ? (
                row(c)
              ) : (
                <UnstyledButton key={c.id} className={classes.item} onClick={() => void join(c)} disabled={joining === c.id}>
                  <ConversationMark c={c} me={me} people={chat.people} title={c.name} />
                  <div className={classes.itemBody}>
                    <Text size="sm" fw={500} className={classes.ellipsis}>
                      {c.name}
                    </Text>
                    <Text size="xs" c="dimmed" className={classes.ellipsis}>
                      {c.description || `${c.members.length} ${c.members.length === 1 ? 'pessoa' : 'pessoas'}`}
                    </Text>
                  </div>
                  <Badge variant="light" leftSection={<IconBell size={12} />}>
                    {joining === c.id ? 'Entrando…' : 'Entrar'}
                  </Badge>
                </UnstyledButton>
              ),
            )}
          </>
        )}
        <AppFooter />
      </div>
      <NewChannelModal opened={creating === 'channel'} onClose={() => setCreating(null)} onCreated={(c) => (chat.upsert(c), open(c))} />
      <NewDirectModal opened={creating === 'direct'} onClose={() => setCreating(null)} onCreated={(c) => (chat.upsert(c), open(c))} />
    </>
  );
}
