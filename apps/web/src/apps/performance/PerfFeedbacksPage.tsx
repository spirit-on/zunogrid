import { Badge, Button, Card, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { FeedbackCard, GiveFeedbackModal, RequestFeedbackModal, usePerf, when } from './bits';

/** #/o/:org/desempenho/feedbacks: recebidos, dados e os meus pedidos. */
export function PerfFeedbacksPage() {
  const { home, reload } = usePerf();
  const { token } = useSession();
  const [view, setView] = useState('received');
  const [giving, setGiving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = (id: string) => void api.deletePerfFeedback(token, id).then(reload, (e) => setError(errorMessage(e)));
  return (
    <Stack gap="md">
      <Group justify="space-between" gap="sm">
        <SegmentedControl
          data={[
            { value: 'received', label: `Recebidos (${home.received.length})` },
            { value: 'given', label: `Dados (${home.given.length})` },
            { value: 'requests', label: `Meus pedidos (${home.myRequests.length})` },
          ]}
          value={view}
          onChange={setView}
        />
        <Group gap="xs">
          <Button onClick={() => setGiving(true)}>Dar feedback</Button>
          <Button variant="light" onClick={() => setAsking(true)} disabled={!home.meId}>
            Pedir feedback
          </Button>
        </Group>
      </Group>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {view === 'received' && (home.received.length ? home.received.map((f) => <FeedbackCard key={f.id} f={f} onDelete={() => remove(f.id)} />) : <Text c="dimmed" size="sm">Nenhum ainda.</Text>)}
      {view === 'given' && (home.given.length ? home.given.map((f) => <FeedbackCard key={f.id} f={f} showPerson onDelete={() => remove(f.id)} />) : <Text c="dimmed" size="sm">Você ainda não deu feedback.</Text>)}
      {view === 'requests' &&
        (home.myRequests.length ? (
          home.myRequests.map((r) => (
            <Card key={r.id} withBorder radius="sm" padding="sm">
              <Group justify="space-between" gap="xs">
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={600}>
                    {r.question || 'Feedback geral'}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {when(r.createdAt)}
                  </Text>
                  <Group gap={4} mt={6}>
                    {r.asked.map((a) => (
                      <Badge key={a.personId} variant={a.answered ? 'filled' : 'outline'} color={a.answered ? 'teal' : 'gray'}>
                        {a.name}
                        {a.answered ? ' ✓' : ''}
                      </Badge>
                    ))}
                  </Group>
                </div>
                <Button size="compact-sm" variant="subtle" color="red" onClick={() => void api.dismissPerfRequest(token, r.id).then(reload, (e) => setError(errorMessage(e)))}>
                  Apagar
                </Button>
              </Group>
            </Card>
          ))
        ) : (
          <Text c="dimmed" size="sm">
            Nenhum pedido.
          </Text>
        ))}
      {giving && <GiveFeedbackModal people={home.people} meId={home.meId} onClose={() => setGiving(false)} onDone={() => void reload()} />}
      {asking && <RequestFeedbackModal people={home.people} meId={home.meId} onClose={() => setAsking(false)} onDone={() => void reload()} />}
    </Stack>
  );
}
