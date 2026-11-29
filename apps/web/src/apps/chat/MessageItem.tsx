import { ActionIcon, CopyButton, Group, Menu, Text, Textarea, Button, Tooltip } from '@mantine/core';
import { IconAlertCircle, IconArrowBackUp, IconClock, IconPhone, IconCopy, IconDots, IconPaperclip, IconPencil, IconPin, IconPinnedOff, IconTrash } from '@tabler/icons-react';
import { memo, useState } from 'react';
import type { ChatMessage } from '@smarthub/shared';
import { PersonAvatar, QUICK_REACTIONS } from './bits';
import { formatMessage, timeOf } from './format';
import { MediaView } from './MediaView';
import type { PersonView } from './useChat';
import classes from './chat.module.css';

export interface MessageActions {
  reply(m: ChatMessage): void;
  react(seq: number, emoji: string): void;
  edit(seq: number, text: string): Promise<void>;
  remove(seq: number): void;
  pin(seq: number, pinned: boolean): void;
  jumpTo(seq: number): void;
  /** Abre a chamada da conversa (null = Reuniões não instalado: o cartão só informa). */
  joinCall: (() => void) | null;
}

interface Props {
  m: ChatMessage;
  conversationId: string;
  /** Primeira do bloco do mesmo autor (mostra avatar e nome). */
  head: boolean;
  me: string;
  canDeleteAny: boolean;
  pinned: boolean;
  people: Map<string, PersonView>;
  replied: ChatMessage | null;
  actions: MessageActions;
  nameOf(email: string): string;
  /** Minha mensagem ainda a caminho do servidor (sem ações; arquivos só contados). */
  outgoing?: { status: 'sending' | 'failed'; error: string | null; files: number; retry(): void; discard(): void };
}

function MessageItemBase({ m, conversationId, head, me, canDeleteAny, pinned, people, replied, actions, nameOf, outgoing }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const mine = m.author === me;
  const peopleList = [...people.values()];

  const saveEdit = async () => {
    setSaving(true);
    try {
      await actions.edit(m.seq, draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`${classes.message} ${menu ? classes.messageActive : ''}`}
      id={outgoing ? undefined : `msg-${m.seq}`}
      style={{ paddingTop: head ? 8 : 2, opacity: outgoing?.status === 'sending' ? 0.65 : undefined }}
    >
      <div className={classes.messageGutter}>
        {head ? (
          <PersonAvatar email={m.author} name={m.authorName} person={people.get(m.author)} size={36} dot={false} />
        ) : (
          <Text size="10px" c="dimmed" ta="right" pt={4} style={{ visibility: menu ? 'visible' : undefined }} className={classes.messageActions}>
            {timeOf(m.createdAt)}
          </Text>
        )}
      </div>
      <div className={classes.messageBody}>
        {head && (
          <Group gap={8} wrap="nowrap">
            <Text size="sm" fw={700}>
              {m.authorName}
            </Text>
            <Text size="xs" c="dimmed">
              {timeOf(m.createdAt)}
            </Text>
            {pinned && <IconPin size={12} color="var(--mantine-color-brand-6)" aria-label="Fixada" />}
          </Group>
        )}
        {m.replyTo && (
          <button type="button" className={classes.quote} onClick={() => actions.jumpTo(m.replyTo!)}>
            <Text size="xs" fw={600} span>
              {replied ? replied.authorName : 'Mensagem'}
            </Text>
            <Text size="xs" c="dimmed" lineClamp={2}>
              {replied ? (replied.deleted ? 'Mensagem apagada' : replied.text || '📎 Anexo') : 'Mensagem anterior (role para cima para ver)'}
            </Text>
          </button>
        )}
        {m.deleted ? (
          <Text size="sm" c="dimmed" fs="italic">
            Mensagem apagada
          </Text>
        ) : m.call ? (
          <div className={classes.callCard}>
            <IconPhone size={18} aria-hidden />
            <Text size="sm" style={{ flex: 1 }}>
              {mine ? 'Você iniciou uma chamada' : `${m.authorName} iniciou uma chamada`}
            </Text>
            {actions.joinCall && (
              <Button size="compact-md" onClick={actions.joinCall}>
                Entrar
              </Button>
            )}
          </div>
        ) : editing ? (
          <div>
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              autosize
              minRows={1}
              maxRows={10}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditing(false);
                if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
                  e.preventDefault();
                  void saveEdit();
                }
              }}
            />
            <Group gap="xs" mt={6}>
              <Button size="compact-sm" onClick={() => void saveEdit()} loading={saving}>
                Salvar
              </Button>
              <Button size="compact-sm" variant="default" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            </Group>
          </div>
        ) : (
          m.text && (
            <div className={classes.messageText}>
              {formatMessage(m.text, peopleList, m.mentions, me)}
              {m.editedAt && (
                <Text span size="xs" c="dimmed">
                  {' '}
                  (editada)
                </Text>
              )}
            </div>
          )
        )}
        {outgoing && outgoing.files > 0 && (
          <Text size="sm" c="dimmed">
            <IconPaperclip size={14} style={{ verticalAlign: -2 }} /> {outgoing.files === 1 ? '1 arquivo' : `${outgoing.files} arquivos`}
          </Text>
        )}
        {outgoing?.status === 'sending' && (
          <Text size="xs" c="dimmed" mt={2}>
            <IconClock size={12} style={{ verticalAlign: -2 }} /> Enviando…
          </Text>
        )}
        {outgoing?.status === 'failed' && (
          <Group gap={6} mt={4} wrap="wrap">
            <Text size="xs" c="red">
              <IconAlertCircle size={12} style={{ verticalAlign: -2 }} /> Não enviada{outgoing.error ? `: ${outgoing.error}` : ''}
            </Text>
            <Button size="compact-sm" variant="light" onClick={outgoing.retry}>
              Tentar de novo
            </Button>
            <Button size="compact-sm" variant="subtle" color="gray" onClick={outgoing.discard}>
              Descartar
            </Button>
          </Group>
        )}
        {!m.deleted && m.attachments.length > 0 && (
          <div className={classes.mediaGrid}>
            {m.attachments.map((a, i) => (
              <MediaView key={i} conversationId={conversationId} seq={m.seq} index={i} attachment={a} />
            ))}
          </div>
        )}
        {Object.keys(m.reactions).length > 0 && (
          <div className={classes.reactions}>
            {Object.entries(m.reactions).map(([emoji, who]) => (
              <Tooltip key={emoji} label={who.map(nameOf).join(', ')} withArrow>
                <button type="button" className={`${classes.reaction} ${who.includes(me) ? classes.reactionMine : ''}`} onClick={() => actions.react(m.seq, emoji)}>
                  {emoji} <span style={{ fontSize: 12 }}>{who.length}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        )}
      </div>
      {!m.deleted && !editing && !outgoing && (
        <div className={classes.messageActions}>
          <Menu position="bottom-end" shadow="md" opened={menu} onChange={setMenu} withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Ações da mensagem">
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Group gap={2} px={4} py={2} wrap="nowrap">
                {QUICK_REACTIONS.map((emoji) => (
                  <ActionIcon key={emoji} variant="subtle" size="lg" onClick={() => (actions.react(m.seq, emoji), setMenu(false))} aria-label={`Reagir com ${emoji}`}>
                    <span style={{ fontSize: 20 }}>{emoji}</span>
                  </ActionIcon>
                ))}
              </Group>
              <Menu.Divider />
              <Menu.Item leftSection={<IconArrowBackUp size={16} />} onClick={() => actions.reply(m)}>
                Responder
              </Menu.Item>
              {m.text && (
                <CopyButton value={m.text}>
                  {({ copy }) => (
                    <Menu.Item leftSection={<IconCopy size={16} />} onClick={copy}>
                      Copiar texto
                    </Menu.Item>
                  )}
                </CopyButton>
              )}
              <Menu.Item leftSection={pinned ? <IconPinnedOff size={16} /> : <IconPin size={16} />} onClick={() => actions.pin(m.seq, !pinned)}>
                {pinned ? 'Desafixar' : 'Fixar'}
              </Menu.Item>
              {mine && !m.call && (
                <Menu.Item
                  leftSection={<IconPencil size={16} />}
                  onClick={() => {
                    setDraft(m.text);
                    setEditing(true);
                  }}
                >
                  Editar
                </Menu.Item>
              )}
              {(mine || canDeleteAny) && (
                <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => actions.remove(m.seq)}>
                  Apagar
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      )}
    </div>
  );
}

export const MessageItem = memo(MessageItemBase);
