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
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconCheck, IconCopy, IconDots, IconEye, IconPencil, IconPlayerPlay, IconRefresh, IconSettings, IconTrash, IconWifiOff } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { POKER_LIMITS, POKER_SPECIAL, pokerNumber, pokerStats, type PokerItem, type PokerPerson, type PokerRoom, type PokerRoomInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { PokerRoomFields, cardsError } from './PokerRoomFields';
import { usePokerRoom } from './usePokerRoom';
import classes from './poker.module.css';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** Texto com links clicáveis (o detalhe da história costuma ser o link do card no Jira/Trello). */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <Anchor key={i} href={part} target="_blank" rel="noopener noreferrer" inherit>
            {part}
          </Anchor>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Uma sala (#/o/:orgKey/poker/:roomId): a mesa ao vivo. */
export function PokerRoomPage() {
  const { roomId = '' } = useParams();
  const { org } = useOrg();
  const navigate = useNavigate();
  const listPath = `/o/${org.key}/poker`;
  const { room, online, loadError, offline, run, token, me } = usePokerRoom(roomId);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState<PokerItem | null>(null);

  const fail = (err: unknown) => setError(errorMessage(err));
  const attempt = (fn: () => Promise<PokerRoom>, preview?: (r: PokerRoom) => PokerRoom) => run(fn, preview).catch(fail);

  const header = <HeaderTitle back={{ to: listPath, label: 'Salas' }} icon={<AppIcon app="poker" size={28} />} title={room?.title ?? 'Planning Poker'} />;

  if (!room) {
    return (
      <GridPage left={header}>
        {loadError ? (
          <Alert color="red" variant="light">
            {loadError}{' '}
            <Anchor href={`#${listPath}`} inherit>
              Voltar para as salas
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

  const current = room.items.find((i) => i.id === room.currentItemId) ?? null;
  const round = room.round;

  const vote = (value: string | null) => {
    if (!round) return;
    void attempt(
      () => api.votePoker(token, round.itemId, value),
      (r) => {
        if (!r.round) return r;
        const others = r.round.votes.filter((v) => v.email !== me.email);
        const votes = value === null ? others : [...others, { email: me.email, name: me.name, value: null }];
        return {
          ...r,
          round: { ...r.round, myVote: value, votes },
          items: r.items.map((i) => (i.id === round.itemId ? { ...i, voteCount: votes.length } : i)),
        };
      },
    );
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.deletePokerRoom(token, roomId);
      navigate(listPath, { replace: true });
    } catch (err) {
      fail(err);
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <GridPage left={header}>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="sm">
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <Title order={2} size="h3" style={{ overflowWrap: 'anywhere' }}>
              {room.title}
            </Title>
            <Text size="sm" c="dimmed">
              Conduzida por {room.facilitatorName}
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
            <Tooltip label={`Na sala agora: ${online.map((p) => p.name).join(', ')}`} multiline maw={260}>
              <Avatar.Group spacing="sm" aria-label={`Na sala agora: ${online.map((p) => p.name).join(', ')}`}>
                {online.slice(0, 4).map((p) => (
                  <Avatar key={p.email} size={32} radius="xl" color="initials" name={p.name}>
                    {initials(p.name)}
                  </Avatar>
                ))}
                {online.length > 4 && (
                  <Avatar size={32} radius="xl">
                    +{online.length - 4}
                  </Avatar>
                )}
              </Avatar.Group>
            </Tooltip>
            {room.canFacilitate && (
              <Menu position="bottom-end">
                <Menu.Target>
                  <ActionIcon variant="default" size="lg" className="touch-target" aria-label="Opções da sala">
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconSettings size={16} />} onClick={() => setSettingsOpen(true)}>
                    Opções
                  </Menu.Item>
                  {room.canDelete && (
                    <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                      Excluir sala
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

        <div className={classes.layout}>
          <Stack gap="md">
            {current && round ? (
              <>
                <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                    <div style={{ minWidth: 0 }}>
                      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                        Em votação · {room.items.findIndex((i) => i.id === current.id) + 1} de {room.items.length}
                      </Text>
                      <Title order={3} size="h4" mt={4} style={{ overflowWrap: 'anywhere' }}>
                        {current.title}
                      </Title>
                      {current.detail && (
                        <Text size="sm" c="dimmed" mt={6} className={classes.detail}>
                          <Linked text={current.detail} />
                        </Text>
                      )}
                    </div>
                    {room.canFacilitate && (
                      <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Editar história" onClick={() => setEditing(current)}>
                        <IconPencil size={16} />
                      </ActionIcon>
                    )}
                  </Group>
                </Paper>

                <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
                  <Stack gap="md">
                    <TableView room={room} online={online} me={me} />
                    <RoundBar
                      room={room}
                      online={online}
                      onReveal={() => void attempt(() => api.revealPoker(token, round.itemId))}
                      onReset={() => void attempt(() => api.resetPokerVotes(token, round.itemId))}
                      onEstimate={(value, advance) => void attempt(() => api.setPokerEstimate(token, round.itemId, value, advance))}
                    />
                  </Stack>
                </Paper>

                <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
                  <Group justify="space-between" mb="sm" gap="xs">
                    <Text fw={600}>Sua carta</Text>
                    <Text size="xs" c="dimmed">
                      {round.revealed ? 'Votos revelados.' : round.myVote ? 'Toque de novo para tirar o voto.' : 'Ninguém vê sua carta antes de revelar.'}
                    </Text>
                  </Group>
                  <div className={classes.hand} role="group" aria-label="Cartas">
                    {room.cards.map((card) => (
                      <button
                        key={card}
                        type="button"
                        className={classes.handCard}
                        aria-pressed={round.myVote === card}
                        aria-label={`Carta ${card}`}
                        disabled={round.revealed}
                        onClick={() => vote(round.myVote === card ? null : card)}
                      >
                        {card}
                      </button>
                    ))}
                  </div>
                </Paper>
              </>
            ) : (
              <Paper withBorder radius="sm" p="xl">
                <Stack align="center" gap="xs">
                  <AppIcon app="poker" size={64} />
                  <Text fw={600}>{room.items.length ? 'Nenhuma história em votação' : 'Nenhuma história ainda'}</Text>
                  <Text size="sm" c="dimmed" ta="center" maw={360}>
                    {room.canFacilitate
                      ? room.items.length
                        ? 'Escolha uma história na lista para o time votar.'
                        : 'Acrescente as histórias na lista ou comece uma rodada rápida, sem história.'
                      : `Aguardando ${room.facilitatorName} escolher a história.`}
                  </Text>
                  {room.canFacilitate && (
                    <Button
                      mt="xs"
                      leftSection={<IconPlayerPlay size={16} />}
                      onClick={() => void attempt(() => api.addPokerItems(token, roomId, [`Rodada ${room.items.length + 1}`]))}
                    >
                      Rodada rápida
                    </Button>
                  )}
                </Stack>
              </Paper>
            )}
          </Stack>

          <StoriesPanel
            room={room}
            onSelect={(item) => void attempt(() => api.selectPokerItem(token, roomId, item.id), (r) => ({ ...r, currentItemId: item.id }))}
            onEdit={setEditing}
            onDelete={(item) => void attempt(() => api.deletePokerItem(token, item.id), (r) => ({ ...r, items: r.items.filter((i) => i.id !== item.id) }))}
            onAdd={(titles) => run(() => api.addPokerItems(token, roomId, titles))}
          />
        </div>
      </Stack>

      <EditItemModal
        item={editing}
        onClose={() => setEditing(null)}
        onSave={async (title, detail) => {
          await run(() => api.updatePokerItem(token, editing!.id, title, detail));
          setEditing(null);
        }}
      />

      <SettingsModal
        opened={settingsOpen}
        room={room}
        onClose={() => setSettingsOpen(false)}
        onSave={async (input) => {
          await run(() => api.updatePokerRoom(token, roomId, input));
          setSettingsOpen(false);
        }}
      />

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir sala?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">As histórias e estimativas de "{room.title}" são apagadas.</Text>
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

/* ----------------------------------------------------------- Mesa */

/** Quem está na sala ou já votou: carta virada (votou), vazia (pensando) ou a carta (revelado). */
function TableView({ room, online, me }: { room: PokerRoom; online: PokerPerson[]; me: PokerPerson }) {
  const round = room.round!;
  const people = new Map<string, string>();
  for (const p of online) people.set(p.email, p.name);
  for (const v of round.votes) people.set(v.email, v.name);
  const seats = [...people.entries()].sort(([a, an], [b, bn]) => Number(b === me.email) - Number(a === me.email) || an.localeCompare(bn, 'pt-BR'));
  const votes = new Map(round.votes.map((v) => [v.email, v] as const));

  return (
    <div className={classes.table} aria-label="Mesa">
      {seats.map(([email, name]) => {
        const v = votes.get(email);
        const value = email === me.email ? round.myVote : (v?.value ?? null);
        const label = !v ? 'ainda não votou' : round.revealed ? `votou ${value}` : 'já votou';
        return (
          <div key={email} className={classes.seat} aria-label={`${email === me.email ? 'Você' : name}: ${label}`}>
            <div className={classes.slot}>
              {v ? (
                <div className={`${classes.flip} ${round.revealed ? classes.flipped : ''}`}>
                  <div className={`${classes.face} ${classes.back}`} />
                  <div className={`${classes.face} ${classes.front}`}>{round.revealed ? value : ''}</div>
                </div>
              ) : (
                <div className={classes.empty} />
              )}
            </div>
            <Text size="xs" c={v ? undefined : 'dimmed'} fw={email === me.email ? 600 : undefined} className={classes.seatName}>
              {email === me.email ? 'Você' : name}
            </Text>
          </div>
        );
      })}
    </div>
  );
}

/** Situação da rodada e os comandos de quem conduz: revelar; depois resultado, outra rodada e estimativa. */
function RoundBar({
  room,
  online,
  onReveal,
  onReset,
  onEstimate,
}: {
  room: PokerRoom;
  online: PokerPerson[];
  onReveal(): void;
  onReset(): void;
  onEstimate(value: string, advance: boolean): void;
}) {
  const round = room.round!;
  const item = room.items.find((i) => i.id === round.itemId);
  const values = round.votes.map((v) => v.value).filter((v): v is string => v !== null);
  const stats = pokerStats(values, room.cards);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    setChosen(item?.estimate || stats.suggestion);
    // Só quando a rodada muda (outra história, revelou ou outra rodada).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round.itemId, round.revealed]);

  if (!round.revealed) {
    const voted = new Set(round.votes.map((v) => v.email));
    const everyone = online.length > 0 && online.every((p) => voted.has(p.email));
    return (
      <Group justify="space-between" gap="sm">
        <Text size="sm" aria-live="polite">
          {round.votes.length === 0 ? 'Ninguém votou ainda.' : `${round.votes.length} ${round.votes.length === 1 ? 'voto' : 'votos'}.`}
          {everyone && round.votes.length > 0 && (
            <Text span inherit fw={600} c="teal">
              {' '}
              Todos na sala votaram.
            </Text>
          )}
        </Text>
        {room.canFacilitate ? (
          <Button leftSection={<IconEye size={16} />} onClick={onReveal} disabled={round.votes.length === 0}>
            Revelar cartas
          </Button>
        ) : (
          <Text size="sm" c="dimmed">
            {room.facilitatorName} revela quando todos votarem.
          </Text>
        )}
      </Group>
    );
  }

  const max = Math.max(1, ...stats.counts.map(([, n]) => n));
  return (
    <Stack gap="md">
      <Group gap="lg" align="flex-start">
        <Stat label="Média">{stats.average === null ? '—' : number.format(stats.average)}</Stat>
        <Stat label="Votos">{values.length}</Stat>
        {stats.consensus && (
          <Badge color="teal" variant="light" size="lg" leftSection={<IconCheck size={14} />} mt={4}>
            Consenso
          </Badge>
        )}
      </Group>
      <Stack gap={6} aria-label="Distribuição dos votos">
        {stats.counts.map(([card, n]) => (
          <Group key={card} gap="sm" wrap="nowrap">
            <Text fw={700} w={36} ta="right">
              {card}
            </Text>
            <div style={{ flex: 1 }}>
              <div className={classes.bar} style={{ width: `${(n / max) * 100}%` }} />
            </div>
            <Text size="sm" c="dimmed" w={60}>
              {n} {n === 1 ? 'voto' : 'votos'}
            </Text>
          </Group>
        ))}
      </Stack>
      {room.canFacilitate ? (
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Estimativa
            {stats.suggestion && (
              <Text span size="xs" c="dimmed" fw={400}>
                {' '}
                · sugerida: {stats.suggestion} (a mais votada)
              </Text>
            )}
          </Text>
          <Group gap={6} role="radiogroup" aria-label="Estimativa">
            {room.cards
              .filter((c) => !POKER_SPECIAL.includes(c))
              .map((card) => (
                <Button key={card} role="radio" aria-checked={chosen === card} variant={chosen === card ? 'filled' : 'default'} miw={48} px="xs" onClick={() => setChosen(card)}>
                  {card}
                </Button>
              ))}
          </Group>
          <Group gap="sm" mt="xs">
            <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={onReset}>
              Votar de novo
            </Button>
            <Button variant="default" disabled={!chosen} onClick={() => chosen && onEstimate(chosen, false)}>
              Salvar
            </Button>
            <Button disabled={!chosen} onClick={() => chosen && onEstimate(chosen, true)}>
              Salvar e próxima
            </Button>
          </Group>
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          {item?.estimate ? `Estimativa combinada: ${item.estimate}.` : `${room.facilitatorName} fecha a estimativa.`}
        </Text>
      )}
    </Stack>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} fz={28} lh={1.1}>
        {children}
      </Text>
    </div>
  );
}

/* ------------------------------------------------------- Histórias */

function StoriesPanel({
  room,
  onSelect,
  onEdit,
  onDelete,
  onAdd,
}: {
  room: PokerRoom;
  onSelect(item: PokerItem): void;
  onEdit(item: PokerItem): void;
  onDelete(item: PokerItem): void;
  onAdd(titles: string[]): Promise<unknown>;
}) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const estimated = room.items.filter((i) => i.estimate).length;
  const total = room.items.reduce((sum, i) => sum + (pokerNumber(i.estimate) ?? 0), 0);
  const hasNumbers = room.items.some((i) => pokerNumber(i.estimate) !== null);

  const add = async () => {
    const titles = draft
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean);
    if (!titles.length) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(titles);
      setDraft('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    const text = room.items.map((i) => `${i.title}\t${i.estimate || '—'}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Não deu para copiar. Selecione a lista e copie à mão.');
    }
  };

  return (
    <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
      <Group justify="space-between" gap="xs" mb="xs">
        <div>
          <Title order={3} size="h4">
            Histórias
          </Title>
          <Text size="xs" c="dimmed">
            {estimated} de {room.items.length} estimadas{hasNumbers && ` · total ${number.format(total)}`}
          </Text>
        </div>
        {room.items.length > 0 && (
          <Tooltip label={copied ? 'Copiado' : 'Copiar a lista com as estimativas'}>
            <ActionIcon variant="default" size="lg" className="touch-target" aria-label="Copiar a lista com as estimativas" onClick={() => void copy()}>
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </ActionIcon>
          </Tooltip>
        )}
      </Group>

      <Stack gap={0}>
        {room.items.map((item, index) => {
          const isCurrent = item.id === room.currentItemId;
          const content = (
            <>
              <Text size="sm" c="dimmed" w={22} ta="right" style={{ flex: 'none' }}>
                {index + 1}.
              </Text>
              <Text size="sm" fw={isCurrent ? 600 : undefined} lineClamp={2} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {item.title}
              </Text>
              {isCurrent && !item.estimate && (
                <Badge size="sm" variant="light" style={{ flex: 'none' }}>
                  votando
                </Badge>
              )}
              {item.estimate && (
                <Badge size="lg" radius="xs" variant={isCurrent ? 'filled' : 'light'} style={{ flex: 'none' }}>
                  {item.estimate}
                </Badge>
              )}
            </>
          );
          return (
            <div key={item.id} className={classes.itemRow}>
              {room.canFacilitate ? (
                <UnstyledButton className={classes.itemButton} data-current={isCurrent || undefined} onClick={() => !isCurrent && onSelect(item)} aria-current={isCurrent || undefined} aria-label={`${isCurrent ? 'Em votação' : 'Votar'}: ${item.title}`}>
                  {content}
                </UnstyledButton>
              ) : (
                <div className={classes.itemButton} data-current={isCurrent || undefined}>
                  {content}
                </div>
              )}
              {room.canFacilitate && (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label={`Mais opções: ${item.title}`}>
                      <IconDots size={16} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => onEdit(item)}>
                      Editar
                    </Menu.Item>
                    <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => onDelete(item)}>
                      Excluir
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </div>
          );
        })}
      </Stack>

      {room.canFacilitate && room.items.length < POKER_LIMITS.items && (
        <Stack gap="xs" mt="md">
          <Textarea
            aria-label="Novas histórias"
            placeholder="Novas histórias, uma por linha"
            autosize
            minRows={2}
            maxRows={8}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
          />
          {draft.trim() && (
            <Button onClick={() => void add()} loading={busy} ml="auto">
              Adicionar
            </Button>
          )}
        </Stack>
      )}
      {error && (
        <Alert color="red" variant="light" mt="sm" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
    </Paper>
  );
}

/* --------------------------------------------------------- Modais */

function EditItemModal({ item, onClose, onSave }: { item: PokerItem | null; onClose(): void; onSave(title: string, detail: string): Promise<void> }) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setDetail(item.detail);
    setError(null);
  }, [item]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(title, detail);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={!!item} onClose={onClose} title="Editar história" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        <TextInput label="História" value={title} maxLength={POKER_LIMITS.itemTitle} onChange={(e) => setTitle(e.currentTarget.value)} data-autofocus />
        <Textarea
          label="Detalhes"
          description="Descrição, critérios ou o link do card."
          autosize
          minRows={3}
          maxRows={10}
          maxLength={POKER_LIMITS.itemDetail}
          value={detail}
          onChange={(e) => setDetail(e.currentTarget.value)}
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
          <Button onClick={() => void save()} loading={busy} disabled={!title.trim()}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function SettingsModal({ opened, room, onClose, onSave }: { opened: boolean; room: PokerRoom; onClose(): void; onSave(input: PokerRoomInput): Promise<void> }) {
  const initial = (): PokerRoomInput => ({ title: room.title, deck: room.deck, cards: room.cards });
  const [input, setInput] = useState<PokerRoomInput>(initial);
  const [cardsText, setCardsText] = useState(room.cards.join(' '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!opened) return;
    setInput(initial());
    setCardsText(room.cards.join(' '));
    setError(null);
    // Só ao abrir: enquanto edita, as consultas não sobrescrevem o que a pessoa digitou.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(input);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Opções da sala" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <PokerRoomFields
        value={input}
        cardsText={cardsText}
        onChange={(v, text) => {
          setInput(v);
          setCardsText(text);
        }}
      />
      {error && (
        <Alert color="red" variant="light" mt="md">
          {error}
        </Alert>
      )}
      <Group justify="flex-end" gap="sm" mt="lg">
        <Button variant="default" onClick={onClose}>
          Cancelar
        </Button>
        <Button onClick={() => void save()} loading={busy} disabled={!input.title.trim() || !!cardsError(input)}>
          Salvar
        </Button>
      </Group>
    </Modal>
  );
}
