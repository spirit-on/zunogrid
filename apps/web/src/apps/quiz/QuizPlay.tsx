import { ActionIcon, Alert, Anchor, Avatar, Badge, Button, Center, Group, Loader, Menu, Modal, Paper, Stack, Text, Title } from '@mantine/core';
import {
  IconArrowRight,
  IconCheck,
  IconDots,
  IconPlayerPlay,
  IconPlayerStop,
  IconTrash,
  IconTrophy,
  IconUserPlus,
  IconWifiOff,
  IconX,
} from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { QuizGame, QuizLiveQuestion, QuizPlayer } from '@smarthub/shared';
import { api } from '../../api';
import { AppIcon } from '../AppIcon';
import { ShareModal } from '../live/ShareModal';
import { LETTERS, optionStyle } from './QuizEditorPage';
import { PHASE } from './QuizListPage';
import { useQuizGame, useTicker } from './useQuizGame';
import classes from './quiz.module.css';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
const points = new Intl.NumberFormat('pt-BR');

/** Tolerância do servidor para respostas no último instante (fechar antes disso não vale). */
const CLOSE_AFTER_MS = 1700;
/** Quem joga também pede o fechamento, se quem conduz sumir. */
const PLAYER_CLOSE_AFTER_MS = 4500;

export interface QuizPlayProps {
  /** Sessão (membro) ou credencial de convidado. */
  token: string;
  gameId: string;
  /** Moldura da tela (cabeçalho, rodapé), com o título quando já carregou. */
  shell(title: string | null, body: ReactNode): ReactNode;
  /** Para onde voltar (lista de quizzes). null: convidado, sem lista. */
  backPath: string | null;
  onDeleted?(): void;
  /** Texto do convite na sala (membros: "abra o app Quiz"; convidados não veem). */
  lobbyHint?: string;
}

/** Partida do Quiz (membros e convidados). */
export function QuizPlay({ token, gameId, shell, backPath, onDeleted }: QuizPlayProps) {
  const { game, loadError, offline, pending, run, serverNow } = useQuizGame(token, gameId);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sharing, setSharing] = useState(false);

  if (!game) {
    return shell(
      null,
      loadError ? (
        <Alert color="red" variant="light">
          {loadError}{' '}
          {backPath && (
            <Anchor href={`#${backPath}`} inherit>
              Voltar para os quizzes
            </Anchor>
          )}
        </Alert>
      ) : (
        <Center py="xl">
          <Stack align="center" gap="xs">
            <Loader />
            <Text size="sm" c="dimmed">
              Abrindo a partida…
            </Text>
          </Stack>
        </Center>
      ),
    );
  }

  const act = async (name: string, fn: () => ReturnType<typeof api.openQuizGame>, preview?: Parameters<typeof run>[2]) => {
    setError(null);
    const message = await run(name, fn, preview);
    if (message) setError(message);
  };
  const advance = () => void act('advance', () => api.advanceQuizGame(token, gameId, game.step));
  const join = () => void act('join', () => api.joinQuizGame(token, gameId));
  const close = (step: string) => run('close', () => api.closeQuizQuestion(token, gameId, step));
  const canJoin = !game.isHost && !game.joined && game.phase !== 'podium' && !!game.myKey;

  const body = (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" gap="sm">
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <Title order={2} size="h3" style={{ overflowWrap: 'anywhere' }}>
            {game.title}
          </Title>
          <Text size="sm" c="dimmed">
            Conduzida por {game.isHost ? 'você' : game.hostName} · {game.players.length} {game.players.length === 1 ? 'pessoa' : 'pessoas'}
          </Text>
        </div>
        <Group gap="xs" wrap="nowrap">
          {offline && (
            <Badge color="red" variant="light" leftSection={<IconWifiOff size={12} />}>
              Sem conexão
            </Badge>
          )}
          <Badge variant="light" color={PHASE[game.phase].color}>
            {game.phase === 'question' && game.question ? `Pergunta ${game.question.index + 1} de ${game.questionCount}` : PHASE[game.phase].label}
          </Badge>
          {game.canInvite && game.phase !== 'podium' && (
            <Button variant={game.guests ? 'light' : 'default'} leftSection={<IconUserPlus size={16} />} onClick={() => setSharing(true)} visibleFrom="xs">
              Convidar
            </Button>
          )}
          {(game.canDelete || game.canInvite) && (
            <Menu position="bottom-end">
              <Menu.Target>
                <ActionIcon variant="default" size="lg" className="touch-target" aria-label="Opções da partida">
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {game.canInvite && game.phase !== 'podium' && (
                  <Menu.Item leftSection={<IconUserPlus size={16} />} onClick={() => setSharing(true)}>
                    Convidar gente de fora
                  </Menu.Item>
                )}
                {game.canDelete && (
                  <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                    Excluir partida
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {canJoin && (
        <Paper withBorder radius="sm" p="md">
          <Group justify="space-between" gap="sm">
            <Text size="sm">{game.phase === 'lobby' ? 'Entre para jogar. A partida começa quando quem conduz quiser.' : 'A partida já começou, mas ainda dá para entrar.'}</Text>
            <Button leftSection={<IconPlayerPlay size={16} />} onClick={join} loading={pending === 'join'}>
              Entrar na partida
            </Button>
          </Group>
        </Paper>
      )}

      {game.phase === 'lobby' && <Lobby game={game} onStart={advance} starting={pending === 'advance'} onInvite={game.canInvite ? () => setSharing(true) : undefined} />}
      {game.phase === 'question' && game.question && (
        <QuestionView
          key={game.question.index}
          game={game}
          question={game.question}
          serverNow={serverNow}
          onClose={close}
          answering={pending === 'answer'}
          advancing={pending === 'advance'}
          onAnswer={(option) =>
            void act(
              'answer',
              () => api.answerQuiz(token, gameId, game.question!.index, option),
              (_pub, me) => ({ me: { ...me, myAnswers: { ...me.myAnswers, [String(game.question!.index)]: option } } }),
            )
          }
          onAdvance={advance}
        />
      )}
      {game.phase === 'podium' && <Podium game={game} backPath={backPath} />}

      {game.canInvite && <ShareModal opened={sharing} onClose={() => setSharing(false)} token={token} kind="quiz" id={gameId} />}

      <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title="Excluir partida?" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
        <Stack gap="md">
          <Text size="sm">As respostas e a pontuação desta partida são apagadas. O quiz continua salvo.</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </Button>
            <Button
              color="red"
              loading={deleting}
              onClick={() => {
                setDeleting(true);
                api.deleteQuizGame(token, gameId).then(
                  () => onDeleted?.(),
                  (err: unknown) => {
                    setDeleting(false);
                    setError(err instanceof Error ? err.message : 'Não deu para excluir.');
                    setConfirmDelete(false);
                  },
                );
              }}
            >
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
  return shell(game.title, body);
}

/* --------------------------------------------------------- Sala */

function Lobby({ game, onStart, starting, onInvite }: { game: QuizGame; onStart(): void; starting: boolean; onInvite?(): void }) {
  const me = game.myKey;
  return (
    <Paper withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
      <Stack align="center" gap="md">
        <AppIcon app="quiz" size={64} />
        <Title order={3} ta="center">
          Sala de espera
        </Title>
        <Text size="sm" c="dimmed" ta="center" maw={420}>
          {game.isHost
            ? game.guests
              ? 'Mostre o QR ou o PIN (em Convidar) e peça para o time abrir o app Quiz. Você conduz: mostra as perguntas e avança.'
              : 'Peça para o time abrir o app Quiz e entrar nesta partida, ou convide gente de fora. Você conduz: mostra as perguntas e avança.'
            : game.joined
              ? `Você está dentro. Aguarde ${game.hostName} começar.`
              : 'Entre na partida para jogar.'}
        </Text>
        <Group gap="xs" justify="center" aria-label="Quem entrou">
          {game.players.length === 0 ? (
            <Text size="sm" c="dimmed">
              Ninguém entrou ainda.
            </Text>
          ) : (
            game.players.map((p) => (
              <Badge key={p.key} size="lg" radius="xs" variant={p.key === me ? 'filled' : 'light'} leftSection={<Avatar size={18} radius="xl" color="initials" name={p.name}>{initials(p.name)}</Avatar>}>
                {p.key === me ? 'Você' : p.name}
              </Badge>
            ))
          )}
        </Group>
        {game.isHost && (
          <Group gap="sm" justify="center">
            {onInvite && (
              <Button size="lg" variant="default" leftSection={<IconUserPlus size={18} />} onClick={onInvite}>
                {game.guests ? 'QR e PIN' : 'Convidar'}
              </Button>
            )}
            <Button size="lg" leftSection={<IconPlayerPlay size={18} />} onClick={onStart} disabled={game.players.length === 0} loading={starting}>
              Começar ({game.questionCount} {game.questionCount === 1 ? 'pergunta' : 'perguntas'})
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}

/* ------------------------------------------------------ Pergunta */

function QuestionView({
  game,
  question: q,
  serverNow,
  onClose,
  answering,
  advancing,
  onAnswer,
  onAdvance,
}: {
  game: QuizGame;
  question: QuizLiveQuestion;
  serverNow(): number;
  onClose(step: string): Promise<unknown>;
  answering: boolean;
  advancing: boolean;
  onAnswer(option: number): void;
  onAdvance(): void;
}) {
  useTicker(!q.closed);
  const now = serverNow();
  const starts = Date.parse(q.startsAt);
  const ends = Date.parse(q.endsAt);
  const ready = now >= starts;
  const left = Math.max(0, ends - now);
  const timeUp = !q.closed && ready && left === 0;

  // No fim do tempo, pede ao servidor para fechar (ele confere o relógio). Quem conduz pede logo depois da tolerância;
  // quem joga, um pouco mais tarde (caso quem conduz tenha saído). Repete até fechar.
  const step = game.step;
  const host = game.isHost;
  useEffect(() => {
    if (q.closed) return;
    const first = ends + (host ? CLOSE_AFTER_MS : PLAYER_CLOSE_AFTER_MS) - serverNow();
    let timer = 0;
    let tries = 0;
    const ask = () => {
      void onClose(step);
      if (++tries < 6) timer = window.setTimeout(ask, 2500);
    };
    timer = window.setTimeout(ask, Math.max(0, first));
    return () => window.clearTimeout(timer);
  }, [q.closed, ends, host, step, onClose, serverNow]);

  const playing = game.joined && !game.isHost;
  const canAnswer = playing && ready && !q.closed && !timeUp && q.myAnswer === null;
  const total = q.counts ? Math.max(1, ...q.counts) : 1;

  return (
    <Stack gap="md">
      <Paper withBorder radius="sm" p={{ base: 'md', sm: 'lg' }}>
        <Stack gap="md">
          <Title order={3} size="h3" style={{ overflowWrap: 'anywhere' }}>
            {q.text}
          </Title>
          {!ready ? (
            <Stack align="center" gap={4} py="md" aria-live="polite">
              <Text c="dimmed">Prepare-se…</Text>
              <div className={classes.countdown}>{Math.ceil((starts - now) / 1000)}</div>
            </Stack>
          ) : (
            <>
              {!q.closed && (
                <Group gap="sm" wrap="nowrap">
                  <div className={classes.timeBar} style={{ flex: 1 }} role="progressbar" aria-valuemin={0} aria-valuemax={q.seconds} aria-valuenow={Math.ceil(left / 1000)} aria-label="Tempo">
                    <div style={{ width: `${(left / (q.seconds * 1000)) * 100}%` }} />
                  </div>
                  <Text fw={700} w={32} ta="right" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {Math.ceil(left / 1000)}
                  </Text>
                </Group>
              )}
              <div className={classes.options}>
                {q.options.map((option, i) => {
                  const chosen = q.myAnswer === i;
                  const correct = q.correct === i;
                  const dim = (q.closed && !correct) || (!q.closed && q.myAnswer !== null && !chosen);
                  const body = (
                    <>
                      <span className={classes.letter}>{LETTERS[i]}</span>
                      <Text fw={600} style={{ flex: 1, minWidth: 0 }}>
                        {option}
                      </Text>
                      {q.closed && correct && <IconCheck size={22} color={chosen ? 'currentColor' : 'var(--mantine-color-teal-6)'} style={{ flex: 'none' }} />}
                      {q.closed && chosen && !correct && <IconX size={22} style={{ flex: 'none' }} />}
                    </>
                  );
                  const attrs = { 'data-chosen': chosen || undefined, 'data-correct': (q.closed && correct) || undefined, 'data-dim': dim || undefined };
                  return canAnswer ? (
                    <button key={i} type="button" className={classes.option} style={optionStyle(i)} onClick={() => onAnswer(i)} disabled={answering} {...attrs}>
                      {body}
                    </button>
                  ) : (
                    <div key={i} className={classes.option} style={optionStyle(i)} {...attrs}>
                      {body}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <Status game={game} question={q} timeUp={timeUp} playing={playing} ready={ready} sending={answering} />
          {game.isHost && ready && (
            <Group justify="flex-end">
              {q.closed ? (
                <Button rightSection={game.questionCount === q.index + 1 ? <IconTrophy size={16} /> : <IconArrowRight size={16} />} onClick={onAdvance} loading={advancing}>
                  {game.questionCount === q.index + 1 ? 'Ver o pódio' : 'Próxima pergunta'}
                </Button>
              ) : (
                <Button variant="default" leftSection={<IconPlayerStop size={16} />} onClick={onAdvance} loading={advancing}>
                  Encerrar o tempo
                </Button>
              )}
            </Group>
          )}
        </Stack>
      </Paper>

      {q.closed && q.counts && (
        <Paper withBorder radius="sm" p={{ base: 'md', sm: 'lg' }}>
          <Stack gap={6} aria-label="Respostas por alternativa">
            {q.options.map((_, i) => (
              <Group key={i} gap="sm" wrap="nowrap" style={optionStyle(i)}>
                <Text fw={700} w={20}>
                  {LETTERS[i]}
                </Text>
                <div style={{ flex: 1 }}>
                  <div className={classes.bar} style={{ width: `${(q.counts![i]! / total) * 100}%` }} />
                </div>
                <Text size="sm" c="dimmed" w={80}>
                  {q.counts![i]} {q.counts![i] === 1 ? 'resposta' : 'respostas'}
                </Text>
              </Group>
            ))}
          </Stack>
        </Paper>
      )}

      {q.closed && <Ranking players={game.players} me={game.myKey} limit={5} />}
    </Stack>
  );
}

function Status({
  game,
  question: q,
  timeUp,
  playing,
  ready,
  sending,
}: {
  game: QuizGame;
  question: QuizLiveQuestion;
  timeUp: boolean;
  playing: boolean;
  ready: boolean;
  sending: boolean;
}) {
  if (!ready) return null;
  if (q.closed) {
    if (!playing) return <Text c="dimmed">{q.answeredCount} de {game.players.length} responderam.</Text>;
    if (q.myAnswer === null)
      return (
        <Alert color="gray" variant="light">
          Sem resposta nesta.
        </Alert>
      );
    return q.myPoints ? (
      <Alert color="teal" variant="filled" icon={<IconCheck size={20} />} title="Acertou!">
        +{points.format(q.myPoints)} pontos
      </Alert>
    ) : (
      <Alert color="red" variant="light" icon={<IconX size={20} />} title="Não foi dessa vez" />
    );
  }
  if (timeUp)
    return (
      <Group gap="xs">
        <Loader size="xs" />
        <Text c="dimmed">Tempo! Conferindo as respostas…</Text>
      </Group>
    );
  if (playing && q.myAnswer !== null)
    return sending ? (
      <Group gap="xs">
        <Loader size="xs" />
        <Text c="dimmed">Enviando a resposta…</Text>
      </Group>
    ) : (
      <Text c="dimmed">Resposta enviada. Aguarde o tempo acabar.</Text>
    );
  return (
    <Text c="dimmed" aria-live="polite">
      {q.answeredCount} de {game.players.length} responderam.
    </Text>
  );
}

/* --------------------------------------------------------- Ranking */

function Ranking({ players, me, limit }: { players: QuizPlayer[]; me: string | null; limit?: number }) {
  const top = limit ? players.slice(0, limit) : players;
  const mine = players.find((p) => p.key === me);
  const rows = mine && !top.includes(mine) ? [...top, mine] : top;
  if (!rows.length) return null;
  return (
    <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
      <Title order={3} size="h5" mb="xs">
        Ranking
      </Title>
      {rows.map((p) => (
        <div key={p.key} className={classes.rankRow} data-me={p.key === me || undefined}>
          <Text fw={700} w={32} ta="right">
            {p.rank}º
          </Text>
          <Text style={{ flex: 1, minWidth: 0 }} truncate fw={p.key === me ? 600 : undefined}>
            {p.key === me ? `${p.name} (você)` : p.name}
          </Text>
          <Text fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>
            {points.format(p.score)}
          </Text>
        </div>
      ))}
    </Paper>
  );
}

const PODIUM = [
  { place: 1, height: 120, color: 'var(--mantine-color-yellow-6)' },
  { place: 0, height: 160, color: 'var(--mantine-color-brand-6)' },
  { place: 2, height: 90, color: 'var(--mantine-color-teal-6)' },
];

function Podium({ game, backPath }: { game: QuizGame; backPath: string | null }) {
  const me = game.myKey;
  return (
    <Stack gap="md">
      <Paper withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
        <Stack gap="lg" align="center">
          <Title order={3}>Pódio</Title>
          {game.players.length === 0 ? (
            <Text c="dimmed">Ninguém jogou.</Text>
          ) : (
            <div className={classes.podium}>
              {PODIUM.map(({ place, height, color }) => {
                const p = game.players[place];
                return (
                  <div key={place} className={classes.step}>
                    {p && (
                      <>
                        <Avatar size={place === 0 ? 56 : 44} radius="xl" color="initials" name={p.name}>
                          {initials(p.name)}
                        </Avatar>
                        <Text fw={600} size="sm" ta="center" truncate maw="100%">
                          {p.key === me ? 'Você' : p.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {points.format(p.score)}
                        </Text>
                      </>
                    )}
                    <div className={classes.block} style={{ height, background: p ? color : 'var(--mantine-color-default-border)' }}>
                      {p ? `${p.rank}º` : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {backPath && (
            <Button component="a" href={`#${backPath}`} variant="default">
              Voltar aos quizzes
            </Button>
          )}
        </Stack>
      </Paper>
      <Ranking players={game.players} me={me} />
    </Stack>
  );
}
