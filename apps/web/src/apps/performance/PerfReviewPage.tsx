import { ActionIcon, Alert, Badge, Button, Card, Center, Group, Loader, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { PERF_LIMITS, PERF_STATUS, type PerfEvaluation, type PerfGoal, type PerfReview } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { UserAvatar } from '../../components/UserAvatar';
import { useOrg } from '../../orgs/OrgLayout';
import { RatingBadge, RatingPicker, usePerf } from './bits';
import classes from './performance.module.css';
import { canUseApp } from '../../orgs/useAppRole';

const empty = (): PerfEvaluation => ({ pillars: {}, goals: {}, strengths: '', improvements: '', overall: null, submitted: false, submittedAt: '' });

/** #/o/:org/desempenho/avaliacoes/:reviewId: metas, autoavaliação e avaliação do gestor (180°). */
export function PerfReviewPage() {
  const { reviewId = '' } = useParams();
  const { token } = useSession();
  const { org } = useOrg();
  const { reload } = usePerf();
  const [review, setReview] = useState<PerfReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getPerfReview(token, reviewId).then(setReview, (e) => setError(errorMessage(e)));
  }, [token, reviewId]);
  if (error && !review) return <Alert color="red">{error}</Alert>;
  if (!review)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  const update = (r: PerfReview) => {
    setReview(r);
    void reload();
  };
  const status = PERF_STATUS.find((s) => s.value === review.cycleStatus)!;
  const open = review.cycleStatus === 'REVIEW';

  return (
    <Stack gap="md">
      <Card withBorder radius="sm" padding="md">
        <Group justify="space-between" gap="sm">
          <Group gap="sm" wrap="nowrap">
            <UserAvatar email={review.personEmail} name={review.personName} size={56} />
            <div>
              <Title order={2} size="h3">
                {review.isSelf ? 'Minha avaliação' : review.personName}
              </Title>
              <Text size="sm" c="dimmed">
                {review.cycleName} · etapa: {status.label}
                {canUseApp(org, 'rh') && (
                  <>
                    {' · '}
                    <Link to={`/o/${org.key}/rh/pessoas/${review.personId}`}>ficha no RH</Link>
                  </>
                )}
              </Text>
            </div>
          </Group>
          {review.result && (
            <Stack gap={2} align="flex-end">
              <Text size="xs" c="dimmed">
                Conceito final
              </Text>
              <RatingBadge value={review.result} size="lg" />
            </Stack>
          )}
        </Group>
      </Card>

      <Goals review={review} onSaved={update} />

      <div className={classes.evalGrid}>
        <EvaluationCard
          title={review.isSelf ? 'Minha autoavaliação' : 'Autoavaliação'}
          review={review}
          as="SELF"
          value={review.self}
          editable={open && review.isSelf && !review.self?.submitted}
          hiddenText={review.isSelf ? (review.cycleStatus === 'GOALS' ? 'Abre na etapa de avaliação.' : 'Ainda não começou.') : 'Aparece aqui quando a pessoa enviar.'}
          onSaved={update}
        />
        <EvaluationCard
          title={review.isManager ? 'Minha avaliação como gestor' : 'Avaliação do gestor'}
          review={review}
          as="MANAGER"
          value={review.manager}
          editable={open && review.isManager && !review.manager?.submitted}
          hiddenText={review.isSelf ? 'Liberada quando o ciclo encerrar.' : 'Aparece aqui quando o gestor enviar.'}
          onSaved={update}
        />
      </div>
    </Stack>
  );
}

function Goals({ review, onSaved }: { review: PerfReview; onSaved(r: PerfReview): void }) {
  const { token } = useSession();
  const [goals, setGoals] = useState<PerfGoal[]>(review.goalList);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const edit = review.canEditGoals;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.savePerfGoals(token, review.id, goals);
      setGoals(r.goalList);
      onSaved(r);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card withBorder radius="sm" padding="md">
      <Title order={3} size="h5">
        Metas do período
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        {review.isSelf ? 'Defina o que você quer entregar neste período. Elas entram na avaliação como pilares.' : 'Definidas pela própria pessoa (o gestor pode ajustar na etapa de metas).'}
      </Text>
      {!edit ? (
        goals.length === 0 ? (
          <Text size="sm" c="dimmed">
            Nenhuma meta definida.
          </Text>
        ) : (
          <Stack gap="xs">
            {goals.map((g, i) => (
              <div key={g.id}>
                <Text size="sm" fw={600}>
                  {i + 1}. {g.title}
                </Text>
                {g.description && (
                  <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                    {g.description}
                  </Text>
                )}
              </div>
            ))}
          </Stack>
        )
      ) : (
        <Stack gap="sm">
          {goals.map((g, i) => (
            <Group key={g.id || i} gap="xs" align="flex-start" wrap="nowrap">
              <Stack gap={4} style={{ flex: 1 }}>
                <TextInput aria-label={`Meta ${i + 1}`} placeholder={`Meta ${i + 1}: o que será entregue`} value={g.title} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, title: e.currentTarget.value } : x)))} maxLength={PERF_LIMITS.goalTitle} />
                <Textarea aria-label="Como medir" placeholder="Como saber que deu certo (opcional)" autosize minRows={1} value={g.description} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, description: e.currentTarget.value } : x)))} maxLength={PERF_LIMITS.text} />
              </Stack>
              <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => setGoals(goals.filter((_, j) => j !== i))} aria-label="Tirar meta">
                <IconTrash size={18} />
              </ActionIcon>
            </Group>
          ))}
          <Group justify="space-between">
            <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setGoals([...goals, { id: '', title: '', description: '' }])} disabled={goals.length >= PERF_LIMITS.goals}>
              Adicionar meta
            </Button>
            <Group gap="xs">
              {saved && <Text size="sm" c="teal">Salvo</Text>}
              <Button onClick={() => void save()} loading={busy}>
                Salvar metas
              </Button>
            </Group>
          </Group>
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
        </Stack>
      )}
    </Card>
  );
}

function EvaluationCard({
  title,
  review,
  as,
  value,
  editable,
  hiddenText,
  onSaved,
}: {
  title: string;
  review: PerfReview;
  as: 'SELF' | 'MANAGER';
  value: PerfEvaluation | null;
  editable: boolean;
  hiddenText: string;
  onSaved(r: PerfReview): void;
}) {
  const { token } = useSession();
  const [draft, setDraft] = useState<PerfEvaluation>(value ?? empty());
  const [busy, setBusy] = useState<'save' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const show = editable ? draft : value;
  const save = async (submit: boolean) => {
    if (submit && !window.confirm('Enviar a avaliação? Depois de enviada, ela não muda mais.')) return;
    setBusy(submit ? 'send' : 'save');
    setError(null);
    try {
      const r = await api.savePerfEvaluation(token, review.id, as, draft, submit);
      onSaved(r);
      setSaved(!submit);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card withBorder radius="sm" padding="md">
      <Group justify="space-between" mb="sm">
        <Title order={3} size="h5">
          {title}
        </Title>
        {value?.submitted ? <Badge color="teal">Enviada</Badge> : editable && <Badge variant="outline">Rascunho</Badge>}
      </Group>
      {!show ? (
        <Text size="sm" c="dimmed">
          {hiddenText}
        </Text>
      ) : (
        <Stack gap="md">
          {review.pillars.map((p) => (
            <div key={p}>
              <Text size="sm" fw={600} mb={4}>
                {p}
              </Text>
              {editable ? <RatingPicker label={p} value={draft.pillars[p]} onChange={(v) => setDraft({ ...draft, pillars: { ...draft.pillars, [p]: v } })} /> : <RatingBadge value={show.pillars[p]} />}
            </div>
          ))}
          {review.goalList.length > 0 && (
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              Metas
            </Text>
          )}
          {review.goalList.map((g) => (
            <div key={g.id}>
              <Text size="sm" fw={600} mb={4}>
                {g.title}
              </Text>
              {editable ? <RatingPicker label={g.title} value={draft.goals[g.id]} onChange={(v) => setDraft({ ...draft, goals: { ...draft.goals, [g.id]: v } })} /> : <RatingBadge value={show.goals[g.id]} />}
            </div>
          ))}
          {editable ? (
            <>
              <Textarea label="Pontos fortes" autosize minRows={3} value={draft.strengths} onChange={(e) => setDraft({ ...draft, strengths: e.currentTarget.value })} maxLength={PERF_LIMITS.text} />
              <Textarea label="O que desenvolver" autosize minRows={3} value={draft.improvements} onChange={(e) => setDraft({ ...draft, improvements: e.currentTarget.value })} maxLength={PERF_LIMITS.text} />
            </>
          ) : (
            <>
              {show.strengths && (
                <div>
                  <Text size="sm" fw={600}>
                    Pontos fortes
                  </Text>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {show.strengths}
                  </Text>
                </div>
              )}
              {show.improvements && (
                <div>
                  <Text size="sm" fw={600}>
                    O que desenvolver
                  </Text>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {show.improvements}
                  </Text>
                </div>
              )}
            </>
          )}
          <div>
            <Text size="sm" fw={700} mb={4}>
              Conceito geral
            </Text>
            {editable ? <RatingPicker label="Conceito geral" value={draft.overall} onChange={(v) => setDraft({ ...draft, overall: v })} /> : <RatingBadge value={show.overall} size="lg" />}
          </div>
          {editable && (
            <Group justify="flex-end" gap="xs">
              {saved && <Text size="sm" c="teal">Rascunho salvo</Text>}
              <Button variant="default" loading={busy === 'save'} onClick={() => void save(false)}>
                Salvar rascunho
              </Button>
              <Button loading={busy === 'send'} onClick={() => void save(true)}>
                Enviar
              </Button>
            </Group>
          )}
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
        </Stack>
      )}
    </Card>
  );
}
