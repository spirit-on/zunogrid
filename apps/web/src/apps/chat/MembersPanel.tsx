import { ActionIcon, Button, Group, Menu, Modal, MultiSelect, Stack, Text, TextInput } from '@mantine/core';
import { IconDots, IconSearch, IconUserMinus, IconUserPlus } from '@tabler/icons-react';
import { useState } from 'react';
import type { ChatConversation } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { PersonAvatar, presenceLabel } from './bits';
import { useChat, type PersonView } from './useChat';
import classes from './chat.module.css';

const ORDER = { online: 0, away: 1, offline: 2 } as const;

/** Quem está na conversa, separado por online/ausente/offline; convidar e (quem gerencia) remover. */
export function MembersPanel({ c, onChange }: { c: ChatConversation; onChange(c: ChatConversation): void }) {
  const chat = useChat();
  const { token } = useSession();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const me = chat.inbox!.me;
  const members: PersonView[] = c.members
    .map((email) => chat.people.get(email) ?? { email, name: chat.nameOf(email), state: 'offline' as const, dnd: false, text: '' })
    .filter((p) => !query || p.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name, 'pt-BR'));
  const groups = (['online', 'away', 'offline'] as const).map((state) => ({ state, list: members.filter((p) => p.state === state) })).filter((g) => g.list.length);
  const label = { online: 'Online', away: 'Ausentes', offline: 'Offline' };
  const candidates = [...chat.people.values()].filter((p) => !c.members.includes(p.email)).map((p) => ({ value: p.email, label: p.name }));

  const run = async (fn: () => Promise<ChatConversation>) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="xs" p="sm" style={{ height: '100%', minHeight: 0 }}>
      <Group justify="space-between">
        <Text fw={600} size="sm">
          Membros · {c.members.length}
        </Text>
        {c.kind === 'CHANNEL' && c.joined && (
          <Button size="compact-sm" variant="light" leftSection={<IconUserPlus size={14} />} onClick={() => setAdding(true)}>
            Convidar
          </Button>
        )}
      </Group>
      <TextInput size="sm" placeholder="Buscar" leftSection={<IconSearch size={14} />} value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar membros" />
      {error && (
        <Text c="red" size="xs">
          {error}
        </Text>
      )}
      <div className={`${classes.scroll} soft-scroll`}>
        {groups.map((g) => (
          <div key={g.state}>
            <div className={classes.sectionLabel} style={{ paddingLeft: 4 }}>
              {label[g.state]} · {g.list.length}
            </div>
            {g.list.map((p) => (
              <Group key={p.email} gap="sm" wrap="nowrap" py={6} px={4} style={{ opacity: p.state === 'offline' ? 0.65 : 1 }}>
                <PersonAvatar email={p.email} name={p.name} person={p} size={32} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text size="sm" fw={500} className={classes.ellipsis}>
                    {p.name}
                    {p.email === me ? ' (você)' : ''}
                    {p.email === c.createdBy && c.kind === 'CHANNEL' && (
                      <Text span size="xs" c="dimmed">
                        {' '}
                        · criou
                      </Text>
                    )}
                    
                  </Text>
                  <Text size="xs" c="dimmed" className={classes.ellipsis}>
                    {p.text || presenceLabel(p)}
                  </Text>
                </div>
                {c.canManage && p.email !== me && (
                  <Menu position="bottom-end">
                    <Menu.Target>
                      <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label={`Ações de ${p.name}`}>
                        <IconDots size={16} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item color="red" leftSection={<IconUserMinus size={16} />} onClick={() => void run(() => api.removeChatMember(token, c.id, p.email))}>
                        Tirar do canal
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                )}
              </Group>
            ))}
          </div>
        ))}
      </div>
      <Modal opened={adding} onClose={() => setAdding(false)} title={`Convidar para #${c.name}`} radius="sm">
        <Stack>
          <MultiSelect data={candidates} value={picked} onChange={setPicked} searchable placeholder="Escolha pessoas" nothingFoundMessage="Todo mundo já está aqui" data-autofocus />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
            <Button
              loading={busy}
              disabled={!picked.length}
              onClick={async () => {
                if (await run(() => api.addChatMembers(token, c.id, picked))) {
                  setPicked([]);
                  setAdding(false);
                }
              }}
            >
              Convidar
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
