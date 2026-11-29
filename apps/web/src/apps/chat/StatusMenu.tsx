import { Button, Group, Menu, Modal, Stack, Switch, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconCheck, IconCircleFilled, IconMessageCircle, IconTextRecognition } from '@tabler/icons-react';
import { useState } from 'react';
import { CHAT_LIMITS } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { PersonAvatar, presenceLabel } from './bits';
import { useChat } from './useChat';
import { canTranscribe, setTranscribeEnabled, transcribeEnabled } from './voice';

/** Meu avatar com a presença; abre o status: não perturbe e a frase. */
export function StatusMenu() {
  const chat = useChat();
  const inbox = chat.inbox!;
  const person = chat.people.get(inbox.me);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(inbox.statusText);
  const [dnd, setDnd] = useState(inbox.dnd);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcribe, setTranscribe] = useState(transcribeEnabled());

  const save = async (nextDnd: boolean, nextText: string) => {
    setSaving(true);
    setError(null);
    try {
      await chat.setStatus(nextDnd, nextText.trim());
      setEditing(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Menu position="bottom-start" shadow="md" width={240}>
        <Menu.Target>
          <UnstyledButton aria-label={`Seu status: ${presenceLabel(person)}`} className="touch-target">
            <PersonAvatar email={inbox.me} name={person?.name ?? inbox.me} person={person ?? undefined} size={38} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>
            {person?.name} · {presenceLabel(person)}
          </Menu.Label>
          {inbox.statusText && (
            <Text size="xs" c="dimmed" px="sm" pb={4}>
              “{inbox.statusText}”
            </Text>
          )}
          <Menu.Item leftSection={<IconCircleFilled size={12} color={inbox.dnd ? 'var(--mantine-color-green-6)' : 'var(--mantine-color-red-6)'} />} onClick={() => void save(!inbox.dnd, inbox.statusText)}>
            {inbox.dnd ? 'Voltar a receber avisos' : 'Não perturbe'}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconMessageCircle size={16} />}
            onClick={() => {
              setText(inbox.statusText);
              setDnd(inbox.dnd);
              setEditing(true);
            }}
          >
            Definir status…
          </Menu.Item>
          {canTranscribe() && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={transcribe ? <IconCheck size={16} /> : <IconTextRecognition size={16} />}
                onClick={() => {
                  setTranscribeEnabled(!transcribe);
                  setTranscribe(!transcribe);
                }}
              >
                Transcrever meus áudios
                <Text size="xs" c="dimmed">
                  O navegador transcreve enquanto você grava (no Chrome, pelo Google; no Safari, pela Apple).
                </Text>
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      <Modal opened={editing} onClose={() => setEditing(false)} title="Seu status" radius="sm">
        <Stack>
          <TextInput label="Frase" placeholder="ex.: Em reunião até 15h" value={text} onChange={(e) => setText(e.currentTarget.value)} maxLength={CHAT_LIMITS.statusText} data-autofocus />
          <Switch label="Não perturbe" description="Sem notificações nem e-mails de mensagens." checked={dnd} onChange={(e) => setDnd(e.currentTarget.checked)} />
          {error && (
            <Text c="red" size="sm">
              {error}
            </Text>
          )}
          <Group justify="space-between">
            <Button variant="subtle" color="gray" onClick={() => void save(false, '')} disabled={saving}>
              Limpar
            </Button>
            <Group gap="xs">
              <Button variant="default" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button onClick={() => void save(dnd, text)} loading={saving}>
                Salvar
              </Button>
            </Group>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
