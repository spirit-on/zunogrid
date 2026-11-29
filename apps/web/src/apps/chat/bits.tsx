import { Avatar, Tooltip } from '@mantine/core';
import { IconHash, IconLock, IconUsers } from '@tabler/icons-react';
import type { ChatConversation } from '@smarthub/shared';
import { useAvatar } from '../../lib/avatars';
import { colorOf, initials } from './format';
import type { PersonView } from './useChat';
import classes from './chat.module.css';

const STATE_LABEL = { online: 'Online', away: 'Ausente', offline: 'Offline' } as const;

export function presenceLabel(p: PersonView | undefined): string {
  if (!p) return 'Offline';
  if (p.dnd) return 'Não perturbe';
  return STATE_LABEL[p.state];
}

export function presenceClass(p: PersonView | undefined): string {
  if (!p || p.state === 'offline') return classes.offline!;
  if (p.dnd) return classes.dnd!;
  return p.state === 'online' ? classes.online! : classes.away!;
}

/** Avatar com iniciais e a bolinha de presença. */
export function PersonAvatar({ email, name, person, size = 36, dot = true }: { email: string; name: string; person?: PersonView; size?: number; dot?: boolean }) {
  const photo = useAvatar(email);
  return (
    <span className={classes.avatarWrap}>
      <Avatar src={photo} size={size} radius="xl" color={colorOf(email)} variant="filled" aria-hidden>
        {initials(name)}
      </Avatar>
      {dot && (
        <Tooltip label={presenceLabel(person)} withArrow>
          <span className={`${classes.dot} ${presenceClass(person)}`} aria-label={presenceLabel(person)} />
        </Tooltip>
      )}
    </span>
  );
}

/** Marca da conversa na lista: # do canal (cadeado se privado), avatar da pessoa ou ícone de grupo. */
export function ConversationMark({ c, me, people, title, size = 36 }: { c: ChatConversation; me: string; people: Map<string, PersonView>; title: string; size?: number }) {
  if (c.kind === 'CHANNEL') {
    return (
      <span className={classes.channelMark} style={{ width: size, height: size, background: `var(--mantine-color-${colorOf(c.id)}-6)` }} aria-hidden>
        {c.private ? <IconLock size={size * 0.5} /> : <IconHash size={size * 0.5} />}
      </span>
    );
  }
  const others = c.members.filter((e) => e !== me);
  if (others.length === 1) return <PersonAvatar email={others[0]!} name={title} person={people.get(others[0]!)} size={size} />;
  return (
    <span className={classes.channelMark} style={{ width: size, height: size, background: `var(--mantine-color-${colorOf(c.id)}-6)`, borderRadius: '50%' }} aria-hidden>
      <IconUsers size={size * 0.5} />
    </span>
  );
}

/** Emojis do seletor (campo de mensagem e reações). */
export const EMOJIS = [
  '👍', '❤️', '😂', '🎉', '🙏', '👏', '🔥', '✅',
  '😀', '😃', '😄', '😁', '😅', '🤣', '😊', '😉',
  '😍', '🥰', '😘', '😎', '🤩', '🥳', '🤔', '🤨',
  '😐', '🙄', '😬', '😮', '😢', '😭', '😡', '🤯',
  '👀', '💪', '🙌', '🤝', '👋', '✌️', '👌', '🤞',
  '💯', '⭐', '✨', '💡', '📌', '📎', '📅', '⏰',
  '☕', '🍕', '🎂', '🚀', '🏆', '🎯', '📈', '💰',
  '❓', '❗', '⚠️', '❌', '🆗', '🆕', '👉', '🫡',
];

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🙏', '👀'];
