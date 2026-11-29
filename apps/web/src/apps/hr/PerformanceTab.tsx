import { Button, Card, Center, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PERF_FEEDBACK_KINDS, type HrPersonDetail, type PerfPerson, type PerfPersonView } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { FeedbackCard, GiveFeedbackModal, RatingBadge, RequestFeedbackModal } from '../performance/bits';
import { useHr } from './bits';

/** Aba Desempenho da ficha do RH (app Desempenho): feedbacks, Client input, avaliações e pedidos. */
export function PerformanceTab({ person, isMe }: { person: HrPersonDetail; isMe: boolean }) {
  const { token } = useSession();
  const { org } = useOrg();
  const { data } = useHr();
  const [view, setView] = useState<PerfPersonView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);
  const [asking, setAsking] = useState(false);
  const load = useCallback(() => api.getPerfPerson(token, person.id).then(setView, (e) => setError(errorMessage(e))), [token, person.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const people: PerfPerson[] = data.people.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, email: p.email, managerId: p.managerId, jobTitle: p.jobTitle }));
  if (error) return <Text c="red">{error}</Text>;
  if (!view)
    return (
      <Center py="lg">
        <Loader size="sm" />
      </Center>
    );
  const clients = view.feedbacks.filter((f) => f.kind === 'CLIENT');
  const others = view.feedbacks.filter((f) => f.kind !== 'CLIENT');
  const remove = (id: string) => void api.deletePerfFeedback(token, id).then(load, (e) => setError(errorMessage(e)));
  const base = `/o/${org.key}/desempenho`;
  return (
    <Stack gap="md">
      <Group gap="sm">
        {!isMe && <Button onClick={() => setGiving(true)}>Dar feedback</Button>}
        {isMe && (
          <Button variant="light" onClick={() => setAsking(true)}>
            Pedir feedback
          </Button>
        )}
        <Button variant="subtle" component={Link} to={base}>
          Abrir o Desempenho
        </Button>
      </Group>
      {view.reviews.length > 0 && (
        <Card withBorder radius="sm" padding="md">
          <Title order={3} size="h5" mb="sm">
            Avaliações
          </Title>
          <Stack gap={6}>
            {view.reviews.map((r) => (
              <Link key={r.id} to={`${base}/avaliacoes/${r.id}`} style={{ color: 'inherit', textDecoration: 'none', minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text size="sm">{r.cycleName}</Text>
                {r.result ? <RatingBadge value={r.result} size="sm" /> : <Text size="xs" c="dimmed">em andamento</Text>}
              </Link>
            ))}
          </Stack>
        </Card>
      )}
      <Stack gap="xs">
        <Title order={3} size="h5">
          {PERF_FEEDBACK_KINDS[2]!.emoji} Client input ({clients.length})
        </Title>
        {clients.length === 0 ? (
          <Text size="sm" c="dimmed">
            Nada de clientes ainda.
          </Text>
        ) : (
          clients.map((f) => <FeedbackCard key={f.id} f={f} onDelete={() => remove(f.id)} />)
        )}
      </Stack>
      <Stack gap="xs">
        <Title order={3} size="h5">
          Feedbacks ({others.length})
        </Title>
        {others.length === 0 ? (
          <Text size="sm" c="dimmed">
            Nenhum feedback que você possa ver.
          </Text>
        ) : (
          others.map((f) => <FeedbackCard key={f.id} f={f} onDelete={() => remove(f.id)} />)
        )}
      </Stack>
      {giving && <GiveFeedbackModal people={people} meId={data.meId} personId={person.id} onClose={() => setGiving(false)} onDone={() => void load()} />}
      {asking && <RequestFeedbackModal people={people} meId={data.meId} onClose={() => setAsking(false)} onDone={() => void load()} />}
    </Stack>
  );
}
