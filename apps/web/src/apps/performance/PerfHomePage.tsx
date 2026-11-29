import { Button, Card, Group, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconMessagePlus, IconMessageQuestion } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PERF_STATUS, type PerfRequest, type PerfReviewSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { UserAvatar } from '../../components/UserAvatar';
import { FeedbackCard, GiveFeedbackModal, RatingBadge, RequestFeedbackModal, usePerf } from './bits';
import classes from './performance.module.css';

/** O que falta eu fazer numa avaliação (texto curto). */
/** Meu papel numa avaliação: a pessoa, quem avalia como gestor, ou só acompanha (acima ou Administrador). */
export type ReviewRole = 'self' | 'manager' | 'viewer';

export function todo(r: PerfReviewSummary, role: ReviewRole): string | null {
  if (r.cycleStatus === 'GOALS' && role === 'self' && r.goals === 0) return 'Defina as suas metas';
  if (r.cycleStatus === 'REVIEW' && role === 'self' && !r.selfSubmitted) return 'Faça a autoavaliação';
  if (r.cycleStatus === 'REVIEW' && role === 'manager' && !r.managerSubmitted) return r.selfSubmitted ? 'Avalie (autoavaliação já enviada)' : 'Avalie';
  return null;
}

export function ReviewRow({ r, role, showCycle }: { r: PerfReviewSummary; role: ReviewRole; showCycle?: boolean }) {
  const { base } = usePerf();
  const next = todo(r, role);
  const progress = r.cycleStatus === 'REVIEW' ? `auto ${r.selfSubmitted ? '✓' : '…'} · gestor ${r.managerSubmitted ? '✓' : '…'}` : `${r.goals} ${r.goals === 1 ? 'meta' : 'metas'}`;
  return (
    <Link to={`${base}/avaliacoes/${r.id}`} className={classes.reviewRow}>
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <UserAvatar email={r.personEmail} name={r.personName} size={36} />
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600} truncate>
            {role === 'self' && showCycle ? r.cycleName : r.personName}
          </Text>
          <Text size="xs" c={next ? 'orange' : 'dimmed'}>
            {next ?? `${PERF_STATUS.find((s) => s.value === r.cycleStatus)?.label} · ${progress}`}
            {showCycle && role !== 'self' ? ` · ${r.cycleName}` : ''}
          </Text>
        </div>
      </Group>
      {r.result && <RatingBadge value={r.result} size="sm" />}
    </Link>
  );
}

/** #/o/:org/desempenho: o que falta fazer, pedidos para mim e os últimos feedbacks. */
export function PerfHomePage() {
  const { home, reload } = usePerf();
  const { token } = useSession();
  const [giving, setGiving] = useState<PerfRequest | 'free' | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (r: PerfReviewSummary) => r.cycleStatus !== 'CLOSED';
  const mine = home.mine.filter(open);
  const team = home.team.filter(open);

  return (
    <Stack gap="lg">
      <Group gap="sm">
        <Button leftSection={<IconMessagePlus size={18} />} onClick={() => setGiving('free')}>
          Dar feedback
        </Button>
        <Button variant="light" leftSection={<IconMessageQuestion size={18} />} onClick={() => setAsking(true)} disabled={!home.meId}>
          Pedir feedback
        </Button>
      </Group>
      {!home.meId && (
        <Text size="sm" c="dimmed">
          Você ainda não tem ficha no RH: o Administrador do RH precisa cadastrar o seu e-mail para você ter avaliações e pedir feedback.
        </Text>
      )}
      {error && (
        <Text c="red" size="sm">
          {error}
        </Text>
      )}

      {home.requestsToMe.length > 0 && (
        <Stack gap="xs">
          <Title order={3} size="h5">
            Pediram o seu feedback
          </Title>
          {home.requestsToMe.map((r) => (
            <Card key={r.id} withBorder radius="sm" padding="sm">
              <Group justify="space-between" gap="xs">
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={600}>
                    {r.personName}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {r.question || 'Sem pergunta: diga o que achar importante.'}
                  </Text>
                </div>
                <Group gap="xs">
                  <Button size="sm" onClick={() => setGiving(r)}>
                    Responder
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    color="gray"
                    onClick={() =>
                      void api.dismissPerfRequest(token, r.id).then(reload, (e) => setError(errorMessage(e)))
                    }
                  >
                    Dispensar
                  </Button>
                </Group>
              </Group>
            </Card>
          ))}
        </Stack>
      )}

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Card withBorder radius="sm" padding="md">
          <Title order={3} size="h5" mb="sm">
            Minhas avaliações
          </Title>
          {mine.length === 0 ? (
            <Text size="sm" c="dimmed">
              Nenhum ciclo aberto.
            </Text>
          ) : (
            mine.map((r) => <ReviewRow key={r.id} r={r} role="self" showCycle />)
          )}
        </Card>
        <Card withBorder radius="sm" padding="md">
          <Title order={3} size="h5" mb="sm">
            Minha equipe
          </Title>
          {team.length === 0 ? (
            <Text size="sm" c="dimmed">
              Ninguém responde a você nos ciclos abertos.
            </Text>
          ) : (
            team.map((r) => <ReviewRow key={r.id} r={r} role="manager" showCycle />)
          )}
        </Card>
      </SimpleGrid>

      <Stack gap="xs">
        <Title order={3} size="h5">
          Feedbacks que recebi
        </Title>
        {home.received.length === 0 ? (
          <Text size="sm" c="dimmed">
            Nenhum ainda. Que tal pedir?
          </Text>
        ) : (
          home.received.slice(0, 5).map((f) => <FeedbackCard key={f.id} f={f} />)
        )}
      </Stack>

      {giving && (
        <GiveFeedbackModal
          people={home.people}
          meId={home.meId}
          personId={giving === 'free' ? undefined : giving.personId}
          requestId={giving === 'free' ? undefined : giving.id}
          question={giving === 'free' ? undefined : giving.question}
          onClose={() => setGiving(null)}
          onDone={() => void reload()}
        />
      )}
      {asking && <RequestFeedbackModal people={home.people} meId={home.meId} onClose={() => setAsking(false)} onDone={() => void reload()} />}
    </Stack>
  );
}
