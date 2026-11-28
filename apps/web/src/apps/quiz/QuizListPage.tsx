import { ActionIcon, Alert, Badge, Button, Card, Center, Group, Loader, Menu, Modal, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconDots, IconPencil, IconPlayerPlay, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { QuizList, QuizPhase, QuizSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppIcon } from '../AppIcon';
import classes from './quiz.module.css';

const longDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const PHASE: Record<QuizPhase, { label: string; color: string }> = {
  lobby: { label: 'Sala de espera', color: 'blue' },
  question: { label: 'Em jogo', color: 'orange' },
  podium: { label: 'Terminou', color: 'gray' },
};

/** App Quiz (#/o/:orgKey/quiz): partidas recentes e os quizzes da org. */
export function QuizListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  /** Leitor joga (entra nas partidas), mas não cria quiz nem começa partida. */
  const canCreate = useAppRole('quiz').can('EDITOR');
  const navigate = useNavigate();
  const [list, setList] = useState<QuizList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<QuizSummary | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.listQuizzes(token, org.id).then(setList, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  const start = async (quiz: QuizSummary) => {
    setStarting(quiz.id);
    setError(null);
    try {
      const game = await api.startQuizGame(token, quiz.id);
      navigate(`/o/${org.key}/quiz/partida/${game.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setStarting(null);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteQuiz(token, deleting.id);
      setList((l) => (l ? { ...l, quizzes: l.quizzes.filter((q) => q.id !== deleting.id) } : l));
      setDeleting(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="quiz" size={28} />} title="Quiz" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Quizzes
            </Title>
            <Text size="sm" c="dimmed">
              Monte as perguntas, comece uma partida e o time responde ao mesmo tempo pelo celular.
            </Text>
          </div>
          {canCreate && (
            <Button component={Link} to={`/o/${org.key}/quiz/novo`} leftSection={<IconPlus size={18} />}>
              Novo quiz
            </Button>
          )}
        </Group>
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {list === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : (
          <>
            {list.games.length > 0 && (
              <Stack gap="sm">
                <Title order={3} size="h5">
                  Partidas
                </Title>
                <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
                  {list.games.map((game) => (
                    <Card key={game.id} withBorder radius="sm" component={Link} to={`/o/${org.key}/quiz/partida/${game.id}`} className={classes.summaryCard} aria-label={`Abrir partida ${game.title}`}>
                      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                        <Text fw={600} lineClamp={2}>
                          {game.title}
                        </Text>
                        <Badge variant={game.phase === 'podium' ? 'light' : 'filled'} color={PHASE[game.phase].color} style={{ flex: 'none' }}>
                          {PHASE[game.phase].label}
                        </Badge>
                      </Group>
                      <Text size="xs" c="dimmed" mt={6}>
                        {game.playerCount} {game.playerCount === 1 ? 'pessoa' : 'pessoas'} · conduzida por {game.hostName} · {longDay.format(new Date(game.createdAt))}
                      </Text>
                    </Card>
                  ))}
                </SimpleGrid>
              </Stack>
            )}

            {list.quizzes.length === 0 ? (
              <Stack align="center" gap="xs" py="xl">
                <AppIcon app="quiz" size={72} />
                <Text fw={600}>Nenhum quiz ainda</Text>
                <Text size="sm" c="dimmed" ta="center" maw={380}>
                  Crie as perguntas uma vez e jogue quantas vezes quiser: integração de gente nova, encerramento de sprint, aniversário do time.
                </Text>
              </Stack>
            ) : (
              <Stack gap="sm">
                {list.games.length > 0 && (
                  <Title order={3} size="h5">
                    Quizzes salvos
                  </Title>
                )}
                <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
                  {list.quizzes.map((quiz) => (
                    <Card key={quiz.id} withBorder radius="sm">
                      <Stack gap={6} h="100%">
                        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                          <Text fw={600} lineClamp={2}>
                            {quiz.title}
                          </Text>
                          {quiz.canEdit && (
                            <Menu position="bottom-end">
                              <Menu.Target>
                                <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label={`Mais opções: ${quiz.title}`}>
                                  <IconDots size={16} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item leftSection={<IconPencil size={16} />} component={Link} to={`/o/${org.key}/quiz/${quiz.id}/editar`}>
                                  Editar
                                </Menu.Item>
                                <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setDeleting(quiz)}>
                                  Excluir
                                </Menu.Item>
                              </Menu.Dropdown>
                            </Menu>
                          )}
                        </Group>
                        <Text size="sm" c="dimmed" style={{ flex: 1 }}>
                          {quiz.questionCount} {quiz.questionCount === 1 ? 'pergunta' : 'perguntas'} · {quiz.createdByName}
                        </Text>
                        {canCreate && (
                          <Button variant="light" leftSection={<IconPlayerPlay size={16} />} loading={starting === quiz.id} onClick={() => void start(quiz)} mt="xs">
                            Começar partida
                          </Button>
                        )}
                      </Stack>
                    </Card>
                  ))}
                </SimpleGrid>
              </Stack>
            )}
          </>
        )}
      </Stack>

      <Modal opened={!!deleting} onClose={() => setDeleting(null)} title="Excluir quiz?" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
        <Stack gap="md">
          <Text size="sm">As perguntas de "{deleting?.title}" são apagadas. As partidas já jogadas continuam na lista.</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setDeleting(null)}>
              Cancelar
            </Button>
            <Button color="red" onClick={() => void remove()} loading={busy}>
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}
