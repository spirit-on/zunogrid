import { Button, Checkbox, Group, Modal, MultiSelect, Stack, Switch, Text, TextInput, Textarea } from '@mantine/core';
import { useState } from 'react';
import { CHAT_LIMITS, type ChatConversation } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { PersonAvatar, presenceLabel } from './bits';
import { useChat } from './useChat';
import { canUseApp } from '../../orgs/useAppRole';

interface Props {
  opened: boolean;
  onClose(): void;
  onCreated(c: ChatConversation): void;
}

function usePeopleOptions() {
  const chat = useChat();
  const me = chat.inbox!.me;
  return [...chat.people.values()].filter((p) => p.email !== me).map((p) => ({ value: p.email, label: p.name }));
}

export function NewChannelModal({ opened, onClose, onCreated }: Props) {
  const { org } = useOrg();
  const { token } = useSession();
  const options = usePeopleOptions();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [voice, setVoice] = useState(false);
  // Canal de voz só com o app Reuniões (é ele que dá as chamadas).
  const voiceAvailable = canUseApp(org, 'reunioes');
  const [members, setMembers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName('');
    setDescription('');
    setPrivate(false);
    setVoice(false);
    setMembers([]);
    setError(null);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const c = await api.createChatChannel(token, org.id, { name, description, private: isPrivate, members, voice });
      reset();
      onClose();
      onCreated(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Novo canal" radius="sm" fullScreen={false} size="md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Stack>
          <TextInput label="Nome" placeholder="ex.: geral, vendas, projeto-x" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={CHAT_LIMITS.name} required data-autofocus />
          <Textarea label="Descrição" placeholder="Para que serve o canal (opcional)" value={description} onChange={(e) => setDescription(e.currentTarget.value)} maxLength={CHAT_LIMITS.description} autosize minRows={2} />
          <Switch
            label="Canal privado"
            description={isPrivate ? 'Só quem for convidado vê e participa.' : 'Todo mundo da organização vê e pode entrar.'}
            checked={isPrivate}
            onChange={(e) => setPrivate(e.currentTarget.checked)}
          />
          {voiceAvailable && (
            <Switch
              label="Canal de voz"
              description="Tem uma sala de voz sempre aberta: quem quiser entra e sai (o chat de texto continua)."
              checked={voice}
              onChange={(e) => setVoice(e.currentTarget.checked)}
            />
          )}
          <MultiSelect label="Convidar" placeholder="Escolha pessoas" data={options} value={members} onChange={setMembers} searchable clearable />
          {error && (
            <Text c="red" size="sm">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              Criar canal
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function NewDirectModal({ opened, onClose, onCreated }: Props) {
  const { org } = useOrg();
  const { token } = useSession();
  const chat = useChat();
  const me = chat.inbox!.me;
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = [...chat.people.values()]
    .filter((p) => p.email !== me && (!query || p.name.toLowerCase().includes(query.toLowerCase())))
    .sort((a, b) => Number(b.state === 'online') - Number(a.state === 'online') || a.name.localeCompare(b.name, 'pt-BR'));

  const submit = async (emails: string[]) => {
    if (!emails.length) return;
    setSaving(true);
    setError(null);
    try {
      const c = await api.openDirectChat(token, org.id, emails);
      setSelected([]);
      setQuery('');
      onClose();
      onCreated(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (email: string) => setSelected((prev) => (prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]));

  return (
    <Modal opened={opened} onClose={onClose} title="Conversa direta" radius="sm" size="md">
      <Stack gap="sm">
        <TextInput placeholder="Buscar pessoa" value={query} onChange={(e) => setQuery(e.currentTarget.value)} data-autofocus />
        <Text size="xs" c="dimmed">
          Escolha uma pessoa, ou várias para um grupo (até {CHAT_LIMITS.directMax - 1}).
        </Text>
        <Stack gap={2} mah={360} style={{ overflowY: 'auto' }}>
          {people.map((p) => (
            <Checkbox.Card key={p.email} checked={selected.includes(p.email)} onClick={() => toggle(p.email)} radius="xs" p="xs" withBorder={false}>
              <Group wrap="nowrap" gap="sm">
                <Checkbox.Indicator />
                <PersonAvatar email={p.email} name={p.name} person={p} size={32} />
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500}>
                    {p.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {p.text || presenceLabel(p)}
                  </Text>
                </div>
              </Group>
            </Checkbox.Card>
          ))}
          {!people.length && (
            <Text size="sm" c="dimmed" ta="center" py="md">
              Ninguém encontrado.
            </Text>
          )}
        </Stack>
        {error && (
          <Text c="red" size="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void submit(selected)} loading={saving} disabled={!selected.length || selected.length > CHAT_LIMITS.directMax - 1}>
            {selected.length > 1 ? 'Abrir grupo' : 'Abrir conversa'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
