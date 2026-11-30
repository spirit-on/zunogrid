import { ActionIcon, Alert, Button, Center, Drawer, Group, Loader, Menu, Modal, Popover, Stack, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconArchive,
  IconArrowDown,
  IconArrowLeft,
  IconBell,
  IconBellOff,
  IconCheck,
  IconDoorExit,
  IconPencil,
  IconPhone,
  IconVideo,
  IconVolume,
  IconPin,
  IconSettings,
  IconUsers,
  IconTrash,
} from '@tabler/icons-react';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CHAT_LIMITS, type ChatCallStatus, type ChatConversation, type ChatMessage, type ChatNotify } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { ConversationMark, presenceLabel } from './bits';
import { Composer } from './Composer';
import { dayLabel, sameDay } from './format';
import { MembersPanel } from './MembersPanel';
import { MessageItem, type MessageActions } from './MessageItem';
import { useActiveCall } from './activeCall';
import { useChat, type PersonView } from './useChat';
import { useRoom } from './useRoom';
import classes from './chat.module.css';
import { canUseApp } from '../../orgs/useAppRole';

/** #/o/:orgKey/conversas/:conversationId */
export function ChatRoomPage() {
  const { conversationId = '' } = useParams();
  return <ChatRoom key={conversationId} conversationId={conversationId} />;
}

const NEAR_BOTTOM = 120;
const GROUP_MS = 5 * 60_000;

function ChatRoom({ conversationId }: { conversationId: string }) {
  const chat = useChat();
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const { can } = useAppRole('conversas');
  const room = useRoom(token, conversationId, chat.upsert, chat.inbox?.me ?? '');
  const wide = useMediaQuery('(min-width: 75em)');
  const [membersOpen, setMembersOpen] = useState<boolean | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [editingInfo, setEditingInfo] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  const firstScroll = useRef(true);
  const prevHeight = useRef(0);
  const me = chat.inbox!.me;
  // A lista tem a versão mais nova (contadores ao vivo e a leitura marcada aqui); a sala só vale antes de a lista ter.
  const c: ChatConversation | null = chat.conversations.find((x) => x.id === conversationId) ?? room.conversation;
  const marked = useRef({ seq: 0, total: 0 });
  const showMembers = membersOpen ?? !!wide;
  const messages = room.messages;
  const lastSeq = messages.length ? messages[messages.length - 1]!.seq : 0;
  const bySeq = useMemo(() => new Map(messages.map((m) => [m.seq, m])), [messages]);

  // Rolagem: abre no fim (ou na primeira não lida); segue o fim quando chega mensagem e a pessoa está lá.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || room.status !== 'ready') return;
    if (firstScroll.current) {
      firstScroll.current = false;
      const firstNew = messages.find((m) => m.seq > room.readAtOpen && m.author !== me);
      const target = firstNew && document.getElementById(`msg-${firstNew.seq}`);
      if (target && el.scrollHeight - target.offsetTop > el.clientHeight) target.scrollIntoView({ block: 'center' });
      else el.scrollTop = el.scrollHeight;
    } else if (prevHeight.current && el.scrollTop < 40 && el.scrollHeight > prevHeight.current && room.loadingOlder === false) {
      // Histórico entrou em cima: mantém o que a pessoa via.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (atBottom) {
      el.scrollTop = el.scrollHeight;
    }
    prevHeight.current = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, lastSeq, room.status]);

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM);
    if (el.scrollTop < 80 && room.oldestPage > 0 && !room.loadingOlder) {
      prevHeight.current = el.scrollHeight;
      void room.loadOlder();
    }
  };

  // Lida: com a aba visível e o fim da conversa à vista.
  const markRead = useCallback(() => {
    if (!c || !c.joined || document.visibilityState !== 'visible' || !atBottom) return;
    const seq = Math.max(c.seq, lastSeq);
    if (seq <= marked.current.seq && c.total <= marked.current.total) return;
    if (seq > c.readSeq || c.total > c.readTotal) {
      marked.current = { seq, total: c.total };
      chat.markRead(c, seq, c.total);
    }
  }, [c, lastSeq, atBottom, chat]);

  useEffect(() => {
    markRead();
    document.addEventListener('visibilitychange', markRead);
    window.addEventListener('focus', markRead);
    return () => {
      document.removeEventListener('visibilitychange', markRead);
      window.removeEventListener('focus', markRead);
    };
  }, [markRead]);

  // Chamada: só com o app Reuniões instalado (o servidor ainda confere o LiveKit e quem está na conversa).
  const [callState, setCall] = useState<ChatCallStatus>({ available: false, people: 0, names: [] });
  // O que a lista de chamadas (a cada 20 s) sabe vale também aqui.
  const listed = chat.calls[conversationId];
  const call: ChatCallStatus = listed ? { ...callState, people: listed.people, names: listed.names } : callState;
  const meetInstalled = canUseApp(org, 'reunioes');
  const canCall = meetInstalled && !!c?.joined && !c.archived;
  const callOn = canCall && call.available;
  const lastCallSeq = useMemo(() => [...messages].reverse().find((m) => m.call)?.seq ?? 0, [messages]);
  useEffect(() => {
    if (!canCall) return;
    let alive = true;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      api.getChatCall(token, conversationId).then(
        (status) => alive && setCall(status),
        () => undefined,
      );
    };
    check();
    // Quem está na chamada muda sem passar pela conversa: confere de tempos em tempos com a conversa aberta.
    const timer = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [canCall, token, conversationId, lastCallSeq]);
  const openCall = useCallback((video = false) => navigate(`/o/${org.key}/conversas/${conversationId}/chamada${video ? '?video=1' : ''}`), [navigate, org.key, conversationId]);
  // Chamada ativa (acima das telas): já estou nesta? Canal de voz entra direto, sem prévia (como no Discord).
  const active = useActiveCall();
  const inThisCall = active?.current?.conversationId === conversationId;
  const [joiningVoice, setJoiningVoice] = useState(false);
  const joinVoice = async () => {
    if (!active || !c) return;
    setJoiningVoice(true);
    setActionError(null);
    try {
      await active.quickJoin(conversationId, `#${chat.titleOf(c)}`, `/o/${org.key}/conversas/${conversationId}`);
      chat.refreshCalls();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setJoiningVoice(false);
    }
  };

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }, []);

  const actions: MessageActions = useMemo(
    () => ({
      reply: (m) => setReplyTo(m),
      react: (seq, emoji) => void run(() => room.react(seq, emoji)),
      edit: (seq, text) => room.edit(seq, text),
      remove: (seq) => setConfirmDelete(seq),
      pin: (seq, pinned) => void run(() => room.pin(seq, pinned)),
      jumpTo: (seq) => document.getElementById(`msg-${seq}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      joinCall: callOn ? () => openCall() : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, room.react, room.edit, room.pin, callOn],
  );

  if (room.status === 'error') {
    return (
      <div className={classes.room}>
        <Alert color="red" variant="light" m="md" title="Não deu para abrir a conversa">
          {room.error}
          <Button component={Link} to={`/o/${org.key}/conversas`} variant="light" color="red" size="xs" mt="sm" display="block" w="fit-content">
            Voltar
          </Button>
        </Alert>
      </div>
    );
  }
  if (!c || room.status === 'loading') {
    return (
      <div className={classes.room}>
        <Center style={{ flex: 1 }}>
          <Loader size="sm" />
        </Center>
      </div>
    );
  }

  const title = chat.titleOf(c);
  const others = c.members.filter((e) => e !== me);
  const subtitle =
    c.kind === 'CHANNEL'
      ? c.description || `${c.members.length} ${c.members.length === 1 ? 'pessoa' : 'pessoas'}`
      : others.length === 1
        ? (chat.people.get(others[0]!)?.text || presenceLabel(chat.people.get(others[0]!)))
        : `${c.members.length} pessoas`;
  const people: PersonView[] = c.members.map((e) => chat.people.get(e) ?? { email: e, name: chat.nameOf(e), state: 'offline', dnd: false, text: '' });
  const canDeleteAny = c.kind === 'CHANNEL' && can('ADMIN');
  const pinned = c.pinned.map((seq) => bySeq.get(seq)).filter((m): m is ChatMessage => !!m);
  const firstNew = messages.find((m) => m.seq > room.readAtOpen && m.author !== me);
  const unseen = atBottom ? 0 : messages.filter((m) => m.seq > c.readSeq && m.author !== me).length;

  const setNotify = (notify: ChatNotify) => void run(async () => room.setConversation(await api.setChatNotify(token, c.id, notify)));

  const members = <MembersPanel c={c} onChange={room.setConversation} />;

  return (
    <>
      <div className={classes.room}>
        <header className={classes.roomHeader}>
          <ActionIcon component={Link} to={`/o/${org.key}/conversas`} variant="subtle" color="gray" hiddenFrom="md" className="touch-target" aria-label="Voltar às conversas">
            <IconArrowLeft size={20} />
          </ActionIcon>
          <ConversationMark c={c} me={me} people={chat.people} title={title} size={34} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text fw={700} className={classes.ellipsis}>
              {c.kind === 'CHANNEL' ? `# ${title}` : title}
            </Text>
            <Text size="xs" c="dimmed" className={classes.ellipsis}>
              {subtitle}
            </Text>
          </div>
          {pinned.length > 0 && (
            <Popover position="bottom-end" width={320} shadow="md">
              <Popover.Target>
                <Tooltip label="Fixadas">
                  <ActionIcon variant="subtle" color="gray" size={40} aria-label={`${pinned.length} mensagens fixadas`}>
                    <IconPin size={20} />
                  </ActionIcon>
                </Tooltip>
              </Popover.Target>
              <Popover.Dropdown p="xs">
                <Stack gap={4}>
                  {pinned.map((m) => (
                    <button key={m.seq} type="button" className={classes.quote} onClick={() => actions.jumpTo(m.seq)}>
                      <Text size="xs" fw={600}>
                        {m.authorName}
                      </Text>
                      <Text size="xs" lineClamp={2}>
                        {m.text || '📎 Anexo'}
                      </Text>
                    </button>
                  ))}
                </Stack>
              </Popover.Dropdown>
            </Popover>
          )}
          {callOn &&
            (inThisCall ? (
              <Button size="sm" color="green" variant="light" leftSection={<IconPhone size={16} />} onClick={() => openCall()}>
                Na chamada
              </Button>
            ) : call.people > 0 ? (
              <Button size="sm" color="green" leftSection={<IconPhone size={16} />} onClick={() => openCall()} aria-label={`Entrar na chamada (${call.people} ${call.people === 1 ? 'pessoa' : 'pessoas'})`}>
                {call.people}
              </Button>
            ) : (
              <>
                <Tooltip label={c.kind === 'DIRECT' ? 'Ligar (voz)' : 'Chamada de voz'}>
                  <ActionIcon variant="subtle" color="gray" size={40} onClick={() => openCall(false)} aria-label="Iniciar chamada de voz">
                    <IconPhone size={20} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Chamada de vídeo">
                  <ActionIcon variant="subtle" color="gray" size={40} onClick={() => openCall(true)} aria-label="Iniciar chamada de vídeo">
                    <IconVideo size={20} />
                  </ActionIcon>
                </Tooltip>
              </>
            ))}
          <Tooltip label="Membros">
            <ActionIcon variant={showMembers ? 'light' : 'subtle'} color="gray" size={40} onClick={() => setMembersOpen(!showMembers)} aria-label="Membros">
              <IconUsers size={20} />
            </ActionIcon>
          </Tooltip>
          {c.joined && (
            <Menu position="bottom-end" shadow="md" width={240}>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size={40} aria-label="Opções da conversa">
                  {c.notify === 'NONE' ? <IconBellOff size={20} /> : <IconSettings size={20} />}
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Avisar-me de</Menu.Label>
                {(
                  [
                    ['ALL', 'Todas as mensagens'],
                    ['MENTIONS', 'Só quando me citarem'],
                    ['NONE', 'Nada (silenciar)'],
                  ] as const
                ).map(([value, label]) => (
                  <Menu.Item key={value} leftSection={c.notify === value ? <IconCheck size={16} /> : <IconBell size={16} style={{ opacity: 0 }} />} onClick={() => setNotify(value)}>
                    {label}
                  </Menu.Item>
                ))}
                {c.kind === 'CHANNEL' && (
                  <>
                    <Menu.Divider />
                    {c.canManage && (
                      <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => setEditingInfo(true)}>
                        Nome e descrição
                      </Menu.Item>
                    )}
                    {c.canManage && (
                      <Menu.Item leftSection={<IconArchive size={16} />} onClick={() => void run(async () => room.setConversation(await api.archiveChatChannel(token, c.id, !c.archived)))}>
                        {c.archived ? 'Desarquivar canal' : 'Arquivar canal'}
                      </Menu.Item>
                    )}
                    {c.canManage && (
                      <Menu.Item
                        color="red"
                        leftSection={<IconTrash size={16} />}
                        onClick={() => {
                          if (!window.confirm(`Excluir o canal #${c.name} de vez? Todas as mensagens e arquivos dele somem para todo mundo. Não dá para desfazer.`)) return;
                          void run(async () => {
                            await api.deleteChatChannel(token, c.id);
                            chat.remove(c.id);
                            navigate(`/o/${org.key}/conversas`);
                          });
                        }}
                      >
                        Excluir canal
                      </Menu.Item>
                    )}
                    <Menu.Item
                      color="red"
                      leftSection={<IconDoorExit size={16} />}
                      onClick={() =>
                        void run(async () => {
                          await api.leaveChatChannel(token, c.id);
                          if (c.private) chat.remove(c.id);
                          else chat.upsert({ ...c, joined: false, members: c.members.filter((e) => e !== me) });
                          navigate(`/o/${org.key}/conversas`);
                        })
                      }
                    >
                      Sair do canal
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </header>
        {c.voice && callOn && (
          <div className={classes.voiceBar}>
            <IconVolume size={20} aria-hidden />
            <Text size="sm" fw={600} style={{ flex: '1 1 200px' }}>
              {inThisCall ? 'Você está nesta sala de voz.' : call.people === 0 ? 'Sala de voz vazia' : `Na sala de voz: ${call.names.join(', ')}`}
            </Text>
            {inThisCall ? (
              <Button size="sm" variant="light" color="green" onClick={() => openCall(false)}>
                Ver a chamada
              </Button>
            ) : (
              <Button size="sm" color="green" loading={joiningVoice} onClick={() => void joinVoice()}>
                {call.people === 0 ? 'Entrar na voz' : 'Juntar-se'}
              </Button>
            )}
          </div>
        )}
        {actionError && (
          <Alert color="red" variant="light" mx="sm" mt="xs" withCloseButton onClose={() => setActionError(null)} radius="sm">
            {actionError}
          </Alert>
        )}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
          <div ref={list} className={`${classes.messages} soft-scroll`} data-dock={active?.current ? true : undefined} onScroll={onScroll} role="log" aria-live="polite">
            {room.oldestPage > 0 ? (
              <Center py="xs">
                <Button variant="subtle" size="compact-sm" loading={room.loadingOlder} onClick={() => void room.loadOlder()}>
                  Mensagens anteriores
                </Button>
              </Center>
            ) : (
              <Stack gap={4} px="md" py="lg">
                <ConversationMark c={c} me={me} people={chat.people} title={title} size={48} />
                <Text fw={700} size="lg">
                  {c.kind === 'CHANNEL' ? `Boas-vindas ao #${title}!` : title}
                </Text>
                <Text size="sm" c="dimmed">
                  {c.kind === 'CHANNEL' ? 'Este é o começo do canal.' : 'Este é o começo da conversa de vocês.'}
                </Text>
              </Stack>
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
              const head = newDay || !prev || prev.author !== m.author || prev.deleted !== m.deleted || Date.parse(m.createdAt) - Date.parse(prev.createdAt) > GROUP_MS || !!m.replyTo || m === firstNew;
              return (
                <Fragment key={m.seq}>
                  {newDay && <div className={classes.dayDivider}>{dayLabel(m.createdAt)}</div>}
                  {m === firstNew && <div className={classes.newDivider}>Novas</div>}
                  <MessageItem
                    m={m}
                    conversationId={c.id}
                    head={head}
                    me={me}
                    canDeleteAny={canDeleteAny}
                    pinned={c.pinned.includes(m.seq)}
                    people={chat.people}
                    replied={m.replyTo ? (bySeq.get(m.replyTo) ?? null) : null}
                    actions={actions}
                    nameOf={chat.nameOf}
                  />
                </Fragment>
              );
            })}
            {room.outbox.map((o, i) => {
              const prev = i === 0 ? messages[messages.length - 1] : null;
              const m: ChatMessage = {
                seq: -(i + 1),
                author: me,
                authorName: chat.nameOf(me),
                text: o.input.text.trim(),
                replyTo: o.input.replyTo,
                attachments: [],
                reactions: {},
                mentions: o.input.mentions,
                editedAt: '',
                deleted: false,
                createdAt: o.at,
                call: false,
              };
              const head = i === 0 && (!prev || prev.author !== me || prev.deleted || Date.parse(o.at) - Date.parse(prev.createdAt) > GROUP_MS || !!o.input.replyTo);
              return (
                <MessageItem
                  key={o.key}
                  m={m}
                  conversationId={c.id}
                  head={head}
                  me={me}
                  canDeleteAny={false}
                  pinned={false}
                  people={chat.people}
                  replied={o.input.replyTo ? (bySeq.get(o.input.replyTo) ?? null) : null}
                  actions={actions}
                  nameOf={chat.nameOf}
                  outgoing={{ status: o.status, error: o.error, files: o.input.attachments.length, retry: () => room.retry(o.key), discard: () => room.discard(o.key) }}
                />
              );
            })}
          </div>
          {!atBottom && (
            <Button
              size="compact-sm"
              radius="xl"
              leftSection={<IconArrowDown size={14} />}
              style={{ position: 'absolute', right: 16, bottom: 12, boxShadow: 'var(--mantine-shadow-md)' }}
              onClick={() => list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })}
            >
              {unseen ? `${unseen} ${unseen === 1 ? 'nova' : 'novas'}` : 'Ir para o fim'}
            </Button>
          )}
        </div>
        {c.archived ? (
          <Text size="sm" c="dimmed" ta="center" p="md">
            Canal arquivado: dá para ler, mas não recebe mensagens.
          </Text>
        ) : c.joined ? (
          <Composer
            key={c.id}
            conversationId={c.id}
            placeholder={c.kind === 'CHANNEL' ? `Mensagem em #${title}` : `Mensagem para ${title}`}
            people={people}
            me={me}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSend={async (input) => {
              await room.send(input);
              setAtBottom(true);
              requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
            }}
          />
        ) : (
          <Group justify="center" p="md">
            <Button onClick={() => void run(async () => room.setConversation(await api.joinChatChannel(token, c.id)))}>Entrar no canal</Button>
          </Group>
        )}
      </div>
      {wide && showMembers && <aside className={classes.members}>{members}</aside>}
      {!wide && (
        <Drawer opened={showMembers} onClose={() => setMembersOpen(false)} position="right" size="sm" title={title} radius={0}>
          {members}
        </Drawer>
      )}
      <Modal opened={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Apagar mensagem?" radius="sm" size="sm">
        <Text size="sm" mb="md">
          A mensagem e os arquivos dela somem para todos. Não dá para desfazer.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirmDelete(null)}>
            Cancelar
          </Button>
          <Button
            color="red"
            onClick={() => {
              const seq = confirmDelete!;
              setConfirmDelete(null);
              void run(() => room.remove(seq));
            }}
          >
            Apagar
          </Button>
        </Group>
      </Modal>
      {c.kind === 'CHANNEL' && <ChannelInfoModal opened={editingInfo} onClose={() => setEditingInfo(false)} c={c} onSaved={room.setConversation} />}
    </>
  );
}

function ChannelInfoModal({ opened, onClose, c, onSaved }: { opened: boolean; onClose(): void; c: ChatConversation; onSaved(c: ChatConversation): void }) {
  const { token } = useSession();
  const [name, setName] = useState(c.name);
  const [description, setDescription] = useState(c.description);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (opened) {
      setName(c.name);
      setDescription(c.description);
      setError(null);
    }
  }, [opened, c.name, c.description]);
  return (
    <Modal opened={opened} onClose={onClose} title="Canal" radius="sm">
      <Stack>
        <TextInput label="Nome" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={CHAT_LIMITS.name} data-autofocus />
        <Textarea label="Descrição" value={description} onChange={(e) => setDescription(e.currentTarget.value)} maxLength={CHAT_LIMITS.description} autosize minRows={2} />
        {error && (
          <Text c="red" size="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                onSaved(await api.updateChatChannel(token, c.id, { name, description }));
                onClose();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setSaving(false);
              }
            }}
          >
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
