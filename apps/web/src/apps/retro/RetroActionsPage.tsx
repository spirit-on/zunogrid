import { Alert, Anchor, Center, Group, Loader, Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { RetroActionItem } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { ActionItemRow } from './PreviousActions';

type Status = 'open' | 'done';
type Who = 'mine' | 'all';

/** Ações de todas as retrospectivas da org (#/o/:orgKey/retro/acoes), agrupadas pela retro de origem. */
export function RetroActionsPage() {
  const { token, user } = useSession();
  const { org } = useOrg();
  const [actions, setActions] = useState<RetroActionItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('open');
  const [who, setWho] = useState<Who>('all');
  // Marcadas agora continuam na lista até trocar o filtro (não somem debaixo do dedo).
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const me = user.email.toLowerCase();

  useEffect(() => {
    api.listRetroActions(token, org.id).then(setActions, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  const toggle = (action: RetroActionItem, done: boolean) => {
    const swap = (value: boolean) => setActions((list) => list?.map((a) => (a.id === action.id ? { ...a, done: value } : a)) ?? list);
    swap(done);
    setTouched((t) => new Set(t).add(action.id));
    api.setRetroActionDone(token, action.id, done).then(
      (saved) => setActions((list) => list?.map((a) => (a.id === saved.id ? saved : a)) ?? list),
      (err) => {
        swap(!done);
        setError(errorMessage(err));
      },
    );
  };

  // Por retro, da mais nova para a mais antiga; dentro, a ordem do servidor (prazo).
  const groups = useMemo(() => {
    const shown = (actions ?? []).filter((a) => (touched.has(a.id) || (status === 'open' ? !a.done : a.done)) && (who === 'all' || a.assignee === me));
    const byRetro = new Map<string, RetroActionItem[]>();
    for (const a of shown) byRetro.set(a.retroId, [...(byRetro.get(a.retroId) ?? []), a]);
    return [...byRetro.values()].sort((a, b) => b[0]!.retroCreatedAt.localeCompare(a[0]!.retroCreatedAt));
  }, [actions, status, who, me, touched]);

  const openCount = (actions ?? []).filter((a) => !a.done).length;
  const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}/retro`, label: 'Retrospectivas' }} icon={<AppIcon app="retro" size={28} />} title="Ações" />}>
      <Stack gap="lg">
        <div>
          <Title order={2} size="h3">
            Ações das retrospectivas
          </Title>
          <Text size="sm" c="dimmed">
            {actions ? `${openCount} em aberto em todas as retrospectivas.` : 'O que o time combinou, de todas as retrospectivas.'}
          </Text>
        </div>
        <Group gap="sm">
          <SegmentedControl
            value={status}
            onChange={(v) => {
              setStatus(v as Status);
              setTouched(new Set());
            }}
            data={[
              { value: 'open', label: 'Em aberto' },
              { value: 'done', label: 'Feitas' },
            ]}
            aria-label="Situação"
          />
          <SegmentedControl
            value={who}
            onChange={(v) => setWho(v as Who)}
            data={[
              { value: 'all', label: 'Todas' },
              { value: 'mine', label: 'Minhas' },
            ]}
            aria-label="Responsável"
          />
        </Group>
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {actions === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : groups.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            {status === 'open' ? (who === 'mine' ? 'Nenhuma ação em aberto com você.' : 'Nenhuma ação em aberto.') : 'Nenhuma ação feita ainda.'}
          </Text>
        ) : (
          groups.map((list) => (
            <Paper key={list[0]!.retroId} withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
              <Group justify="space-between" gap="xs" mb={4}>
                <Anchor component={Link} to={`/o/${org.key}/retro/${list[0]!.retroId}`} fw={600} style={{ overflowWrap: 'anywhere' }}>
                  {list[0]!.retroTitle}
                </Anchor>
                <Text size="xs" c="dimmed">
                  {day.format(new Date(list[0]!.retroCreatedAt))}
                </Text>
              </Group>
              <Stack gap={0}>
                {list.map((action) => (
                  <ActionItemRow key={action.id} action={action} showRetro={false} onToggle={(done) => toggle(action, done)} />
                ))}
              </Stack>
            </Paper>
          ))
        )}
      </Stack>
    </GridPage>
  );
}
