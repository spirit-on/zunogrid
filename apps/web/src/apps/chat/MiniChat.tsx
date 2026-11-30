import { ActionIcon, Button, CloseButton, Group, Loader, Text, Textarea, Tooltip } from '@mantine/core';
import { IconExternalLink, IconSend } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CHAT_LIMITS } from '@smarthub/shared';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { ConversationMark } from './bits';
import { formatMessage, timeOf } from './format';
import { useChat } from './useChat';
import { useRoom } from './useRoom';
import classes from './minichat.module.css';

/**
 * Janelinha de chat no canto (computador), aberta pelo atalho das Conversas no topo: lê e responde sem sair do app em
 * que está. Mensagens de texto; mídia e o resto, "Abrir nas Conversas".
 */
export function MiniChat({ conversationId, onClose }: { conversationId: string; onClose(): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const chat = useChat();
  const navigate = useNavigate();
  const location = useLocation();
  const me = chat.inbox?.me ?? '';
  const room = useRoom(token, conversationId, chat.upsert, me);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const c = chat.conversations.find((x) => x.id === conversationId) ?? room.conversation;
  const people = [...chat.people.values()].map((p) => ({ email: p.email, name: p.name }));
  const shown = room.messages.filter((m) => !m.deleted).slice(-40);
  const last = shown[shown.length - 1];

  // Sempre no fim (a janelinha é para a conversa de agora).
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [shown.length, room.outbox.length]);

  // Aberta e com a aba visível: lida.
  useEffect(() => {
    if (!c || !c.joined || !last || document.visibilityState !== 'visible') return;
    if (last.seq > c.readSeq || c.total > c.readTotal) chat.markRead(c, Math.max(c.seq, last.seq), c.total);
  }, [c, last, chat]);

  // Na própria conversa (tela das Conversas), a janelinha sobra.
  if (location.pathname.includes(`/conversas/${conversationId}`)) return null;

  const send = () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    void room.send({ text: value, replyTo: null, mentions: [], attachments: [] });
  };

  return (
    <div className={classes.box} role="dialog" aria-label={c ? `Conversa: ${chat.titleOf(c)}` : 'Conversa'}>
      <div className={classes.head}>
        {c && <ConversationMark c={c} me={me} people={chat.people} title={chat.titleOf(c)} size={28} />}
        <Text fw={700} size="sm" truncate style={{ flex: 1 }}>
          {c ? (c.kind === 'CHANNEL' ? `#${chat.titleOf(c)}` : chat.titleOf(c)) : 'Conversa'}
        </Text>
        <Tooltip label="Abrir nas Conversas">
          <ActionIcon variant="subtle" color="gray" onClick={() => navigate(`/o/${org.key}/conversas/${conversationId}`)} aria-label="Abrir nas Conversas">
            <IconExternalLink size={16} />
          </ActionIcon>
        </Tooltip>
        <CloseButton onClick={onClose} aria-label="Fechar a conversa" />
      </div>
      <div ref={list} className={`${classes.body} soft-scroll`}>
        {room.status === 'loading' ? (
          <Loader size="sm" m="md" />
        ) : (
          <>
            {shown.map((m, i) => {
              const sameAuthor = i > 0 && shown[i - 1]!.author === m.author;
              const mine = m.author === me;
              return (
                <div key={m.seq} className={classes.msg} data-mine={mine || undefined}>
                  {!sameAuthor && (
                    <Text size="xs" c="dimmed" fw={600}>
                      {mine ? 'Você' : m.authorName} · {timeOf(m.createdAt)}
                    </Text>
                  )}
                  <div className={classes.bubble}>
                    {m.call ? '📞 Chamada' : m.text ? formatMessage(m.text, people, m.mentions, me) : `📎 ${m.attachments.length} anexo(s)`}
                  </div>
                </div>
              );
            })}
            {room.outbox.map((o) => (
              <div key={o.key} className={classes.msg} data-mine>
                <div className={classes.bubble} data-pending>
                  {o.input.text}
                </div>
                {o.status === 'failed' && (
                  <Button size="compact-xs" variant="subtle" color="red" onClick={() => room.retry(o.key)}>
                    Não foi. Tentar de novo
                  </Button>
                )}
              </div>
            ))}
            {!shown.length && !room.outbox.length && (
              <Text size="sm" c="dimmed" p="md">
                Nada por aqui ainda. Diga olá 👋
              </Text>
            )}
          </>
        )}
      </div>
      <Group gap={6} wrap="nowrap" align="flex-end" className={classes.foot}>
        <Textarea
          style={{ flex: 1 }}
          aria-label="Mensagem"
          placeholder={c?.archived ? 'Canal arquivado' : 'Mensagem (Enter envia)'}
          disabled={!c?.joined || c.archived}
          autosize
          minRows={1}
          maxRows={5}
          maxLength={CHAT_LIMITS.text}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <ActionIcon size={42} onClick={send} disabled={!text.trim()} aria-label="Enviar">
          <IconSend size={18} />
        </ActionIcon>
      </Group>
    </div>
  );
}
