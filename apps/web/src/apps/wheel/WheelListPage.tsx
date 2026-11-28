import { Alert, Button, Card, Center, Group, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DEFAULT_WHEEL_DURATION, type WheelList } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppIcon } from '../AppIcon';
import { newEntryId, wheelGradient } from './wheel';
import classes from './wheel.module.css';

const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

/** App Roleta (#/o/:orgKey/roleta): as roletas salvas da org. */
export function WheelListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  const canCreate = useAppRole('roleta').can('EDITOR');
  const navigate = useNavigate();
  const [data, setData] = useState<WheelList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.listWheels(token, org.id).then(setData, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  // Roleta nova já nasce salva, com os membros da org (dá para apagar e colar outros nomes).
  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const taken = new Set(data?.wheels.map((w) => w.name));
      let name = 'Nova roleta';
      for (let i = 2; taken.has(name); i++) name = `Nova roleta ${i}`;
      const wheel = await api.saveWheel(token, org.id, null, {
        name,
        entries: (data?.members ?? []).map((label) => ({ id: newEntryId(), label, out: false })),
        removeWinner: false,
        duration: DEFAULT_WHEEL_DURATION,
        history: [],
      });
      navigate(`/o/${org.key}/roleta/${wheel.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setCreating(false);
    }
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="roleta" size={28} />} title="Roleta" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Roleta
            </Title>
            <Text size="sm" c="dimmed">
              Monte uma lista de nomes, gire e veja quem saiu.
            </Text>
          </div>
          {canCreate && (
            <Button leftSection={<IconPlus size={18} />} onClick={() => void create()} loading={creating} disabled={!data}>
              Nova roleta
            </Button>
          )}
        </Group>
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {data === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : data.wheels.length === 0 ? (
          <Stack align="center" gap="xs" py="xl">
            <AppIcon app="roleta" size={72} />
            <Text fw={600}>Nenhuma roleta ainda</Text>
            <Text size="sm" c="dimmed" ta="center" maw={360}>
              Crie a primeira: ela já vem com os membros da organização.
            </Text>
          </Stack>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
            {data.wheels.map((wheel) => {
              const inWheel = wheel.entries.filter((e) => !e.out).length;
              const last = wheel.history[0];
              return (
                <Card
                  key={wheel.id}
                  withBorder
                  radius="sm"
                  component={Link}
                  to={`/o/${org.key}/roleta/${wheel.id}`}
                  className={classes.card}
                  aria-label={`Abrir ${wheel.name}`}
                >
                  <Group gap="md" wrap="nowrap" align="flex-start">
                    <div className={classes.thumb} style={{ background: wheelGradient(inWheel) }} />
                    <Stack gap={4} miw={0} style={{ flex: 1 }}>
                      <Text fw={600} lineClamp={2}>
                        {wheel.name}
                      </Text>
                      <Text size="sm" c="dimmed">
                        {inWheel} {inWheel === 1 ? 'nome' : 'nomes'}
                        {inWheel < wheel.entries.length && ` · ${wheel.entries.length - inWheel} fora`}
                      </Text>
                      <Text size="xs" c="dimmed" truncate>
                        {last ? `Último: ${last.label}` : `Atualizada em ${when.format(new Date(wheel.updatedAt))}`}
                      </Text>
                    </Stack>
                  </Group>
                </Card>
              );
            })}
          </SimpleGrid>
        )}
      </Stack>
    </GridPage>
  );
}
