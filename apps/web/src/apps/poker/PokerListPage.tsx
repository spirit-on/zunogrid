import { Alert, Badge, Button, Card, Center, Group, Loader, Modal, SimpleGrid, Stack, Text, Textarea, Title } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { POKER_DECKS, POKER_LIMITS, type PokerRoomInput, type PokerRoomSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppIcon } from '../AppIcon';
import { PokerRoomFields, cardsError } from './PokerRoomFields';
import classes from './poker.module.css';

const longDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const deckName = (id: string) => POKER_DECKS.find((d) => d.id === id)?.name.replace(/ \(.*\)$/, '') ?? '';

/** App Planning Poker (#/o/:orgKey/poker): as salas da org, da mais nova para a mais antiga. */
export function PokerListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  /** Leitor participa, mas não cria. */
  const canCreate = useAppRole('poker').can('EDITOR');
  const [rooms, setRooms] = useState<PokerRoomSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.listPokerRooms(token, org.id).then(setRooms, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="poker" size={28} />} title="Planning Poker" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Salas
            </Title>
            <Text size="sm" c="dimmed">
              Cada um escolhe sua carta sem ver a dos outros; depois todos revelam juntos.
            </Text>
          </div>
          {canCreate && (
            <Button leftSection={<IconPlus size={18} />} onClick={() => setCreating(true)}>
              Nova sala
            </Button>
          )}
        </Group>
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {rooms === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : rooms.length === 0 ? (
          <Stack align="center" gap="xs" py="xl">
            <AppIcon app="poker" size={72} />
            <Text fw={600}>Nenhuma sala ainda</Text>
            <Text size="sm" c="dimmed" ta="center" maw={380}>
              Crie uma sala com as histórias da sprint e mande o link para o time estimar junto.
            </Text>
          </Stack>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
            {rooms.map((room) => (
              <Card key={room.id} withBorder radius="sm" component={Link} to={`/o/${org.key}/poker/${room.id}`} className={classes.summaryCard} aria-label={`Abrir ${room.title}`}>
                <Stack gap={6} h="100%">
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                    <Text fw={600} lineClamp={2}>
                      {room.title}
                    </Text>
                    {room.itemCount > 0 && (
                      <Badge variant="light" color={room.estimatedCount === room.itemCount ? 'teal' : 'brand'} style={{ flex: 'none' }}>
                        {room.estimatedCount}/{room.itemCount}
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" c="dimmed" style={{ flex: 1 }}>
                    {deckName(room.deck)} ·{' '}
                    {room.itemCount === 0 ? 'sem histórias' : `${room.estimatedCount} de ${room.itemCount} ${room.itemCount === 1 ? 'história estimada' : 'histórias estimadas'}`}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {longDay.format(new Date(room.createdAt))} · {room.facilitatorName}
                  </Text>
                </Stack>
              </Card>
            ))}
          </SimpleGrid>
        )}
      </Stack>
      <NewRoomModal opened={creating} onClose={() => setCreating(false)} />
    </GridPage>
  );
}

function NewRoomModal({ opened, onClose }: { opened: boolean; onClose(): void }) {
  const { token } = useSession();
  const { org } = useOrg();
  const navigate = useNavigate();
  const [input, setInput] = useState<PokerRoomInput>({ title: '', deck: 'fibonacci', cards: [] });
  const [cardsText, setCardsText] = useState('');
  const [stories, setStories] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setInput((i) => ({ ...i, title: `Estimativas ${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date())}` }));
    setError(null);
  }, [opened]);

  const titles = stories
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const storiesError = titles.length > POKER_LIMITS.items ? `No máximo ${POKER_LIMITS.items} histórias.` : titles.some((t) => t.length > POKER_LIMITS.itemTitle) ? `Cada história pode ter até ${POKER_LIMITS.itemTitle} caracteres.` : null;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const room = await api.createPokerRoom(token, org.id, input, titles);
      navigate(`/o/${org.key}/poker/${room.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Nova sala" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        <PokerRoomFields
          value={input}
          cardsText={cardsText}
          onChange={(v, text) => {
            setInput(v);
            setCardsText(text);
          }}
        />
        <Textarea
          label="Histórias"
          description="Uma por linha. Dá para acrescentar depois."
          autosize
          minRows={3}
          maxRows={10}
          value={stories}
          onChange={(e) => setStories(e.currentTarget.value)}
          error={storiesError}
        />
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void create()} loading={busy} disabled={!input.title.trim() || !!cardsError(input) || !!storiesError}>
            Criar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
