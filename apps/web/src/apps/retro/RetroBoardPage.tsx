import {
  ActionIcon,
  Alert,
  Anchor,
  Avatar,
  Badge,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconAlarm, IconArrowRight, IconDots, IconPlayerStop, IconSettings, IconTrash, IconWifiOff } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router';
import { RETRO_LIMITS, RETRO_PHASES, type RetroBoard, type RetroCard, type RetroColumn, type RetroPhase, type RetroSettings } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { ActionsPanel } from './ActionsPanel';
import { PreviousActions } from './PreviousActions';
import { RetroCardView } from './RetroCardView';
import { useRetroBoard } from './useRetroBoard';
import classes from './retro.module.css';

const COLUMN_COLORS = ['teal', 'orange', 'indigo', 'pink', 'cyan', 'grape'];
const columnStyle = (index: number) =>
  ({
    '--col': `var(--mantine-color-${COLUMN_COLORS[index % COLUMN_COLORS.length]}-6)`,
    '--col-light': `var(--mantine-color-${COLUMN_COLORS[index % COLUMN_COLORS.length]}-light)`,
  }) as CSSProperties;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

function hintFor(board: RetroBoard): string {
  switch (board.phase) {
    case 'write':
      return board.hidden ? 'Escreva seus cartões. Os dos outros ficam escondidos até a votação.' : 'Escreva seus cartões.';
    case 'vote':
      return board.myVotesLeft
        ? `Você tem ${board.myVotesLeft} ${board.myVotesLeft === 1 ? 'voto' : 'votos'}. Use + nos cartões que mais importam.`
        : 'Você já usou todos os seus votos. Dá para tirar com −.';
    case 'discuss':
      return 'Os mais votados primeiro. Converse e combine as ações.';
    case 'done':
      return 'Retrospectiva concluída.';
  }
}

type Pending = { key: string; columnId: string; text: string };

/** Uma retrospectiva (#/o/:orgKey/retro/:retroId): o quadro ao vivo. */
export function RetroBoardPage() {
  const { retroId = '' } = useParams();
  const { org } = useOrg();
  const navigate = useNavigate();
  const listPath = `/o/${org.key}/retro`;
  const { board, online, loadError, offline, run, act, token } = useRetroBoard(retroId);
  const wide = useMediaQuery('(min-width: 48em)');
  const [mobileColumn, setMobileColumn] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [actionCard, setActionCard] = useState<string | null>(null);
  const [grouping, setGrouping] = useState<RetroCard | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const actionInput = useRef<HTMLInputElement>(null);

  const fail = (err: unknown) => setError(errorMessage(err));
  const attempt = (fn: () => Promise<RetroBoard>, preview?: (b: RetroBoard) => RetroBoard) => run(fn, preview).catch(fail);

  const header = <HeaderTitle back={{ to: listPath, label: 'Retrospectivas' }} icon={<AppIcon app="retro" size={28} />} title={board?.title ?? 'Retrospectiva'} />;

  if (!board) {
    return (
      <GridPage left={header}>
        {loadError ? (
          <Alert color="red" variant="light">
            {loadError}{' '}
            <Anchor href={`#${listPath}`} inherit>
              Voltar para as retrospectivas
            </Anchor>
          </Alert>
        ) : (
          <Center py="xl">
            <Loader />
          </Center>
        )}
      </GridPage>
    );
  }

  const addCard = async (columnId: string, text: string) => {
    const key = crypto.randomUUID();
    setPending((p) => [...p, { key, columnId, text }]);
    try {
      await run(() => api.addRetroCard(token, retroId, columnId, text));
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setPending((p) => p.filter((x) => x.key !== key));
    }
  };

  /** Voto no cartão ou no grupo (que ele encabeça): +1 vai para ele; −1 sai dele ou, se não houver, de um do grupo. */
  const vote = (card: RetroCard, delta: 1 | -1) =>
    void attempt(
      () => api.voteRetroCard(token, card.id, delta),
      (b) => {
        const group = [card, ...b.cards.filter((c) => c.groupId === card.id)];
        const target = delta > 0 ? card : group.find((c) => c.id === card.id && c.myVotes > 0) ?? group.find((c) => c.myVotes > 0);
        if (!target) return b;
        return { ...b, myVotesLeft: b.myVotesLeft - delta, cards: b.cards.map((c) => (c.id === target.id ? { ...c, myVotes: c.myVotes + delta } : c)) };
      },
    );

  const group = (card: RetroCard, target: RetroCard) => {
    setGrouping(null);
    const head = target.groupId ?? target.id;
    void attempt(
      () => api.groupRetroCard(token, card.id, target.id),
      (b) => ({ ...b, cards: b.cards.map((c) => (c.id === card.id || c.groupId === card.id ? { ...c, groupId: head } : c)) }),
    );
  };
  const ungroup = (card: RetroCard) =>
    void attempt(
      () => api.groupRetroCard(token, card.id, null),
      (b) => ({ ...b, cards: b.cards.map((c) => (c.id === card.id || c.groupId === card.id ? { ...c, groupId: null } : c)) }),
    );

  const startAction = (card: RetroCard) => {
    setActionCard(card.id);
    window.setTimeout(() => {
      actionInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      actionInput.current?.focus({ preventScroll: true });
    }, 50);
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.deleteRetro(token, retroId);
      navigate(listPath, { replace: true });
    } catch (err) {
      fail(err);
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const shownColumns = wide ? board.columns : board.columns.filter((c) => c.id === (mobileColumn ?? board.columns[0]?.id));
  const actionsByCard = new Map<string, number>();
  for (const a of board.actions) if (a.cardId) actionsByCard.set(a.cardId, (actionsByCard.get(a.cardId) ?? 0) + 1);

  return (
    <GridPage left={header}>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="sm">
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <Title order={2} size="h3" style={{ overflowWrap: 'anywhere' }}>
              {board.title}
            </Title>
            <Text size="sm" c="dimmed">
              Conduzida por {board.facilitatorName}
              {board.anonymous && ' · anônima'}
            </Text>
          </div>
          <Group gap="xs" wrap="nowrap">
            {offline && (
              <Tooltip label="Sem conexão com o servidor. Tentando de novo…">
                <Badge color="red" variant="light" leftSection={<IconWifiOff size={12} />}>
                  Sem conexão
                </Badge>
              </Tooltip>
            )}
            <Tooltip label={online.length ? `No quadro agora: ${online.join(', ')}` : 'No quadro agora'} multiline maw={260}>
              <Avatar.Group spacing="sm" aria-label={`No quadro agora: ${online.join(', ')}`}>
                {online.slice(0, 4).map((name) => (
                  <Avatar key={name} size={32} radius="xl" color="initials" name={name}>
                    {initials(name)}
                  </Avatar>
                ))}
                {online.length > 4 && (
                  <Avatar size={32} radius="xl">
                    +{online.length - 4}
                  </Avatar>
                )}
              </Avatar.Group>
            </Tooltip>
            {board.canFacilitate && (
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon variant="default" size="lg" className="touch-target" aria-label="Opções da retrospectiva">
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconSettings size={16} />} onClick={() => setSettingsOpen(true)}>
                    Opções
                  </Menu.Item>
                  {board.canDelete && (
                    <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                      Excluir retrospectiva
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Group>

        <PhaseBar board={board} onPhase={(phase) => void attempt(() => api.setRetroPhase(token, retroId, phase))} onTimer={(m) => void attempt(() => api.setRetroTimer(token, retroId, m))} />

        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <PreviousActions
          actions={board.previousActions}
          defaultOpen={board.phase === 'write'}
          onToggle={(action, done) =>
            void act(
              () => api.setRetroActionDone(token, action.id, done),
              (b) => ({ ...b, previousActions: b.previousActions.map((a) => (a.id === action.id ? { ...a, done } : a)) }),
            ).catch(fail)
          }
        />

        {!wide && board.columns.length > 1 && (
          <Group gap={6} role="tablist" aria-label="Colunas">
            {board.columns.map((column, i) => {
              const active = column.id === (mobileColumn ?? board.columns[0]?.id);
              const count = board.cards.filter((c) => c.columnId === column.id && !c.groupId).length;
              return (
                <Button
                  key={column.id}
                  role="tab"
                  aria-selected={active}
                  variant={active ? 'filled' : 'default'}
                  color={COLUMN_COLORS[i % COLUMN_COLORS.length]}
                  onClick={() => setMobileColumn(column.id)}
                >
                  {column.name} ({count})
                </Button>
              );
            })}
          </Group>
        )}

        <div className={wide ? classes.columns : undefined}>
          {shownColumns.map((column) => {
            const index = board.columns.findIndex((c) => c.id === column.id);
            return (
              <ColumnView
                key={column.id}
                column={column}
                style={columnStyle(index)}
                board={board}
                pending={pending.filter((p) => p.columnId === column.id)}
                actionsByCard={actionsByCard}
                onAdd={(text) => addCard(column.id, text)}
                onVote={vote}
                onEdit={(card, text) => run(() => api.updateRetroCard(token, card.id, text)).catch(fail)}
                onDelete={(card) => void attempt(() => api.deleteRetroCard(token, card.id), (b) => ({ ...b, cards: b.cards.filter((c) => c.id !== card.id) }))}
                onAction={startAction}
                onGroup={setGrouping}
                onUngroup={ungroup}
              />
            );
          })}
        </div>

        <ActionsPanel
          ref={actionInput}
          board={board}
          fromCard={actionCard}
          onClearCard={() => setActionCard(null)}
          save={(id, input) => run(() => api.saveRetroAction(token, retroId, id, input))}
          remove={(id) => run(() => api.deleteRetroAction(token, id), (b) => ({ ...b, actions: b.actions.filter((a) => a.id !== id) }))}
        />
      </Stack>

      <GroupModal card={grouping} board={board} onClose={() => setGrouping(null)} onPick={(target) => grouping && group(grouping, target)} />

      <SettingsModal
        opened={settingsOpen}
        board={board}
        onClose={() => setSettingsOpen(false)}
        onSave={async (settings) => {
          await run(() => api.updateRetro(token, retroId, settings));
          setSettingsOpen(false);
        }}
      />

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir retrospectiva?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">Os cartões, votos e ações de "{board.title}" são apagados.</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </Button>
            <Button color="red" onClick={() => void remove()} loading={deleting}>
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}

/* --------------------------------------------------------- Etapas */

function PhaseBar({ board, onPhase, onTimer }: { board: RetroBoard; onPhase(phase: RetroPhase): void; onTimer(minutes: number | null): void }) {
  const index = RETRO_PHASES.findIndex((p) => p.value === board.phase);
  const next = RETRO_PHASES[index + 1];
  // No celular os quatro nomes só cabem sem o número e com a fonte menor.
  const roomy = useMediaQuery('(min-width: 36em)');
  return (
    <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
      <Stack gap="sm">
        <SegmentedControl
          fullWidth
          value={board.phase}
          readOnly={!board.canFacilitate}
          onChange={(v) => onPhase(v as RetroPhase)}
          size={roomy ? 'sm' : 'xs'}
          data={RETRO_PHASES.map((p, i) => ({ value: p.value, label: roomy ? `${i + 1}. ${p.label}` : p.label }))}
          aria-label="Etapa da retrospectiva"
        />
        <Group justify="space-between" gap="sm" align="center">
          <Text size="sm" style={{ flex: '1 1 220px' }} aria-live="polite">
            {hintFor(board)}
          </Text>
          <Group gap="xs">
            <Timer endsAt={board.timerEndsAt} />
            {board.canFacilitate && board.phase !== 'done' && (
              <Menu position="bottom-end">
                <Menu.Target>
                  <Button variant="default" leftSection={<IconAlarm size={16} />}>
                    Cronômetro
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  {[3, 5, 10, 15].map((m) => (
                    <Menu.Item key={m} onClick={() => onTimer(m)}>
                      {m} minutos
                    </Menu.Item>
                  ))}
                  {board.timerEndsAt && (
                    <Menu.Item leftSection={<IconPlayerStop size={16} />} onClick={() => onTimer(null)}>
                      Parar
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            )}
            {board.canFacilitate && next && (
              <Button rightSection={<IconArrowRight size={16} />} onClick={() => onPhase(next.value)}>
                {next.label === 'Concluída' ? 'Concluir' : next.label}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Paper>
  );
}

/** Contagem regressiva do cronômetro (igual para todos: o fim vem do servidor). */
function Timer({ endsAt }: { endsAt: string | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [endsAt]);
  if (!endsAt) return null;
  const left = Math.max(0, Math.round((Date.parse(endsAt) - now) / 1000));
  const text = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Tempo!';
  return (
    <Badge size="xl" radius="xs" variant={left ? 'light' : 'filled'} color={left > 30 ? 'brand' : left ? 'orange' : 'red'} className={classes.timer} leftSection={<IconAlarm size={16} />} aria-label={left ? `Faltam ${text}` : 'Tempo esgotado'}>
      {text}
    </Badge>
  );
}

/* --------------------------------------------------------- Colunas */

interface ColumnProps {
  column: RetroColumn;
  style: CSSProperties;
  board: RetroBoard;
  pending: Pending[];
  actionsByCard: Map<string, number>;
  onAdd(text: string): Promise<boolean>;
  onVote(card: RetroCard, delta: 1 | -1): void;
  onEdit(card: RetroCard, text: string): Promise<unknown>;
  onDelete(card: RetroCard): void;
  onAction(card: RetroCard): void;
  onGroup(card: RetroCard): void;
  onUngroup(card: RetroCard): void;
}

/** Cartões de cima da coluna (soltos ou que encabeçam grupo), cada um com os do seu grupo. */
export function columnGroups(cards: RetroCard[], columnId: string) {
  const list = cards.filter((c) => c.columnId === columnId);
  const ids = new Set(list.map((c) => c.id));
  const heads = list.filter((c) => !c.groupId || !ids.has(c.groupId));
  return heads.map((head) => {
    const members = list.filter((c) => c.groupId === head.id);
    return { head, members, votes: [head, ...members].reduce((sum, c) => sum + (c.votes ?? 0), 0) };
  });
}

function ColumnView({ column, style, board, pending, actionsByCard, onAdd, onVote, onEdit, onDelete, onAction, onGroup, onUngroup }: ColumnProps) {
  const [draft, setDraft] = useState('');
  const groups = useMemo(() => {
    const list = columnGroups(board.cards, column.id);
    if (board.phase === 'discuss' || board.phase === 'done') return [...list].sort((a, b) => b.votes - a.votes || a.head.createdAt.localeCompare(b.head.createdAt));
    return list;
  }, [board.cards, board.phase, column.id]);
  const canGroup = board.phase !== 'done' && !(board.phase === 'write' && board.hidden);

  const submit = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    if (!(await onAdd(text))) setDraft((d) => d || text);
  };

  return (
    <section className={classes.column} style={style} aria-label={column.name}>
      <div className={classes.columnHead}>
        <span>{column.name}</span>
        <Text span size="sm" c="dimmed">
          {groups.length}
        </Text>
      </div>
      {board.phase !== 'done' && (
        <Stack gap={6}>
          <Textarea
            aria-label={`Novo cartão em ${column.name}`}
            placeholder="Escreva um cartão…"
            autosize
            minRows={2}
            maxRows={6}
            maxLength={RETRO_LIMITS.card}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          {draft.trim() && (
            <Group justify="space-between" gap="xs">
              <Text size="xs" c="dimmed" visibleFrom="sm">
                Enter adiciona · Shift+Enter quebra a linha
              </Text>
              <Button onClick={() => void submit()} ml="auto">
                Adicionar
              </Button>
            </Group>
          )}
        </Stack>
      )}
      {groups.map(({ head, members }) => (
        <RetroCardView
          key={head.id}
          card={head}
          members={members}
          phase={board.phase}
          canFacilitate={board.canFacilitate}
          canGroup={canGroup}
          hasGroupTargets={groups.length > 1}
          votesLeft={board.myVotesLeft}
          actionCount={actionsByCard.get(head.id) ?? 0}
          onVote={(d) => onVote(head, d)}
          onEdit={onEdit}
          onDelete={onDelete}
          onAction={() => onAction(head)}
          onGroup={() => onGroup(head)}
          onUngroup={onUngroup}
        />
      ))}
      {pending.map((p) => (
        <Paper key={p.key} withBorder radius="sm" p="sm" className={`${classes.card} ${classes.pending}`}>
          <Group justify="space-between" wrap="nowrap" gap="xs" align="flex-start">
            <Text size="sm" style={{ flex: 1, minWidth: 0 }}>
              {p.text}
            </Text>
            <Loader size={14} />
          </Group>
        </Paper>
      ))}
      {groups.length === 0 && pending.length === 0 && board.phase === 'done' && (
        <Text size="sm" c="dimmed" ta="center" py="sm">
          Nenhum cartão.
        </Text>
      )}
    </section>
  );
}

/* --------------------------------------------------------- Agrupar */

const snippet = (text: string) => (text.length > 140 ? `${text.slice(0, 140)}…` : text);

/** Escolha do cartão com quem agrupar (mesma coluna). Toque/teclado; não depende de arrastar. */
function GroupModal({ card, board, onClose, onPick }: { card: RetroCard | null; board: RetroBoard; onClose(): void; onPick(target: RetroCard): void }) {
  const index = card ? board.columns.findIndex((c) => c.id === card.columnId) : 0;
  const targets = card ? columnGroups(board.cards, card.columnId).filter((g) => g.head.id !== card.id) : [];
  return (
    <Modal opened={!!card} onClose={onClose} title="Agrupar com…" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      {card && (
        <Stack gap="sm" style={columnStyle(index)}>
          <Text size="sm" c="dimmed">
            "{snippet(card.text)}" entra no grupo do cartão escolhido. Os votos passam a contar juntos.
          </Text>
          {targets.map(({ head, members }) => (
            <Paper key={head.id} component="button" type="button" withBorder radius="sm" p="sm" className={classes.groupTarget} onClick={() => onPick(head)}>
              <Text size="sm">{snippet(head.text)}</Text>
              {members.length > 0 && (
                <Text size="xs" c="dimmed" mt={4}>
                  + {members.length} {members.length === 1 ? 'cartão' : 'cartões'} no grupo
                </Text>
              )}
            </Paper>
          ))}
        </Stack>
      )}
    </Modal>
  );
}

/* --------------------------------------------------------- Opções */

function SettingsModal({ opened, board, onClose, onSave }: { opened: boolean; board: RetroBoard; onClose(): void; onSave(s: RetroSettings): Promise<void> }) {
  const [form, setForm] = useState<RetroSettings>({ title: board.title, votesPerPerson: board.votesPerPerson, hidden: board.hidden, anonymous: board.anonymous });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (opened) setForm({ title: board.title, votesPerPerson: board.votesPerPerson, hidden: board.hidden, anonymous: board.anonymous });
    // Só ao abrir: enquanto edita, as consultas não sobrescrevem o que a pessoa digitou.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(form);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Opções da retrospectiva" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <RetroSettingsFields value={form} onChange={setForm} />
      {error && (
        <Alert color="red" variant="light" mt="md">
          {error}
        </Alert>
      )}
      <Group justify="flex-end" gap="sm" mt="lg">
        <Button variant="default" onClick={onClose}>
          Cancelar
        </Button>
        <Button onClick={() => void save()} loading={busy} disabled={!form.title.trim()}>
          Salvar
        </Button>
      </Group>
    </Modal>
  );
}

/** Campos comuns a "Nova retrospectiva" e "Opções". */
export function RetroSettingsFields({ value, onChange }: { value: RetroSettings; onChange(v: RetroSettings): void }) {
  return (
    <Stack gap="md">
      <TextInput label="Título" value={value.title} maxLength={RETRO_LIMITS.title} onChange={(e) => onChange({ ...value, title: e.currentTarget.value })} data-autofocus />
      <NumberInput
        label="Votos por pessoa"
        min={RETRO_LIMITS.votesMin}
        max={RETRO_LIMITS.votesMax}
        clampBehavior="strict"
        allowDecimal={false}
        value={value.votesPerPerson}
        onChange={(v) => onChange({ ...value, votesPerPerson: typeof v === 'number' ? v : RETRO_LIMITS.votesMin })}
      />
      <Switch
        label="Esconder os cartões até a votação"
        description="Cada um escreve sem ver o dos outros, para não influenciar."
        checked={value.hidden}
        onChange={(e) => onChange({ ...value, hidden: e.currentTarget.checked })}
      />
      <Switch
        label="Anônima"
        description="Ninguém vê quem escreveu cada cartão."
        checked={value.anonymous}
        onChange={(e) => onChange({ ...value, anonymous: e.currentTarget.checked })}
      />
    </Stack>
  );
}
