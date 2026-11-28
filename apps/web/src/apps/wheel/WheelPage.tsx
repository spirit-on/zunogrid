import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Center,
  Grid,
  Group,
  Loader,
  Modal,
  SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import {
  IconArrowBackUp,
  IconArrowsShuffle,
  IconMaximize,
  IconSortAscendingLetters,
  IconTrash,
  IconUsersPlus,
  IconVolume,
  IconVolumeOff,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { WHEEL_LIMITS, type Wheel, type WheelEntry, type WheelInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppIcon } from '../AppIcon';
import { confetti, playWin } from './effects';
import { SpinWheel, type SpinWheelHandle } from './SpinWheel';
import { applyText, entriesText, shuffled, sortedByName, withNames } from './wheel';
import classes from './wheel.module.css';

type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

const DURATIONS = [3, 5, 8, 12];
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayTime = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const whenText = (iso: string) => {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? time.format(date) : dayTime.format(date);
};
const inputOf = (w: Wheel): WheelInput => ({ name: w.name, entries: w.entries, removeWinner: w.removeWinner, duration: w.duration, history: w.history });

/** Uma roleta (#/o/:orgKey/roleta/:wheelId): girar, editar os nomes e ver os resultados. Salva sozinha. */
export function WheelPage() {
  const { wheelId = '' } = useParams();
  const { token } = useSession();
  const { org } = useOrg();
  /** Leitor: gira na tela, mas nada é salvo (nem nomes nem resultados) e os campos ficam desabilitados. */
  const canEdit = useAppRole('roleta').can('EDITOR');
  const navigate = useNavigate();
  const listPath = `/o/${org.key}/roleta`;

  const [meta, setMeta] = useState<Wheel | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [draft, setDraft] = useState<WheelInput | null>(null);
  const [text, setText] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<{ entry: WheelEntry; removed: boolean } | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<string | null>('nomes');
  const [sound, setSound] = useLocalStorage({ key: 'smarthub.roleta.sound', defaultValue: true });
  const wheelRef = useRef<SpinWheelHandle>(null);

  useEffect(() => {
    api.listWheels(token, org.id).then(
      (data) => {
        const found = data.wheels.find((w) => w.id === wheelId);
        if (!found) return setLoadError('Roleta não encontrada.');
        setMeta(found);
        setMembers(data.members);
        setDraft(inputOf(found));
        setText(entriesText(found.entries));
      },
      (err) => setLoadError(errorMessage(err)),
    );
  }, [token, org.id, wheelId]);

  /* ---------------------------------------------------- Salvar sozinho */

  const draftRef = useRef<WheelInput | null>(null);
  const statusRef = useRef<SaveStatus>('saved');
  const timer = useRef(0);
  const inflight = useRef(false);
  const again = useRef(false);
  const setSave = (next: SaveStatus) => {
    statusRef.current = next;
    setStatus(next);
  };

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const current = draftRef.current;
    if (!current) return;
    if (!canEdit) return setSave('saved');
    if (inflight.current) {
      again.current = true;
      return;
    }
    if (!current.name.trim()) {
      setSaveError('Dê um nome à roleta.');
      return setSave('error');
    }
    inflight.current = true;
    setSave('saving');
    try {
      const saved = await api.saveWheel(token, org.id, wheelId, current);
      setMeta(saved);
      setSaveError(null);
      setSave(again.current || draftRef.current !== current ? 'pending' : 'saved');
    } catch (err) {
      setSaveError(errorMessage(err));
      setSave('error');
    } finally {
      inflight.current = false;
      if (again.current) {
        again.current = false;
        void flush();
      }
    }
  }, [token, org.id, wheelId, canEdit]);

  const change = (update: (current: WheelInput) => WheelInput, syncText = false) => {
    const current = draftRef.current ?? draft;
    if (!current) return;
    const next = update(current);
    draftRef.current = next;
    setDraft(next);
    if (syncText) setText(entriesText(next.entries));
    setSave('pending');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 900);
  };

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Saiu da tela com alteração pendente: salva na hora. Fechar a aba no meio: o navegador pergunta.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (statusRef.current === 'pending' || statusRef.current === 'saving') event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (statusRef.current === 'pending') void flush();
    };
  }, [flush]);

  /* ------------------------------------------------------------ Giro */

  const active = draft?.entries.filter((e) => !e.out) ?? [];
  const out = draft?.entries.filter((e) => e.out) ?? [];
  const overLimit = text.split('\n').filter((l) => l.trim()).length > WHEEL_LIMITS.entries;

  const onResult = (entry: WheelEntry) => {
    setSpinning(false);
    if (sound) playWin();
    confetti();
    // Com "tirar quem sair", o nome só sai quando o resultado fecha: até lá o marcador continua apontando para ele.
    const removed = !!draftRef.current?.removeWinner;
    change((d) => ({ ...d, history: [{ label: entry.label, at: new Date().toISOString() }, ...d.history].slice(0, WHEEL_LIMITS.history) }));
    setWinner({ entry, removed });
  };

  /** Fecha o resultado; `keep`: não tira da roleta mesmo com a opção ligada. */
  const closeWinner = (keep = false) => {
    if (winner?.removed && !keep) setOut(winner.entry.id, true);
    setWinner(null);
  };

  const setOut = (id: string, value: boolean) =>
    change((d) => ({ ...d, entries: d.entries.map((e) => (e.id === id ? { ...e, out: value } : e)) }), true);

  const spinAgain = () => {
    closeWinner();
    window.setTimeout(() => wheelRef.current?.spin(), 250);
  };

  // Tela cheia: Espaço gira, Esc sai.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !winner) setFullscreen(false);
      if (event.key === ' ' && !winner && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        wheelRef.current?.spin();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, winner]);

  const remove = async () => {
    setDeleting(true);
    try {
      window.clearTimeout(timer.current);
      statusRef.current = 'saved';
      await api.deleteWheel(token, wheelId);
      navigate(listPath, { replace: true });
    } catch (err) {
      setSaveError(errorMessage(err));
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const header = <HeaderTitle back={{ to: listPath, label: 'Roletas' }} icon={<AppIcon app="roleta" size={28} />} title={draft?.name || meta?.name || 'Roleta'} />;

  if (!draft || !meta) {
    return (
      <GridPage left={header}>
        {loadError ? (
          <Alert color="red" variant="light">
            {loadError}{' '}
            <Anchor href={`#${listPath}`} inherit>
              Voltar para as roletas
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

  return (
    <GridPage left={header}>
      <Grid gap={{ base: 'lg', md: 'xl' }}>
        <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
          <Stack gap="md" align="center">
            <div className={fullscreen ? classes.fullscreen : undefined} style={fullscreen ? undefined : { width: '100%' }}>
              {fullscreen && (
                <>
                  <Title order={2} size="h3" ta="center">
                    {draft.name}
                  </Title>
                  <ActionIcon variant="default" size="lg" className={`${classes.fullscreenClose} touch-target`} aria-label="Sair da tela cheia" onClick={() => setFullscreen(false)}>
                    <IconX size={18} />
                  </ActionIcon>
                </>
              )}
              <SpinWheel
                ref={wheelRef}
                entries={active}
                duration={draft.duration}
                sound={sound}
                onSpinStart={() => {
                  setSpinning(true);
                  setWinner(null);
                }}
                onResult={onResult}
              />
              {fullscreen && (
                <Text size="sm" c="dimmed" ta="center">
                  Toque na roleta ou aperte Espaço para girar · Esc sai
                </Text>
              )}
            </div>
            <Group gap="xs" justify="center">
              <Button size="lg" onClick={() => wheelRef.current?.spin()} disabled={!active.length} loading={spinning} miw={160}>
                Girar
              </Button>
              <Tooltip label="Tela cheia">
                <ActionIcon variant="default" size={50} aria-label="Tela cheia" onClick={() => setFullscreen(true)}>
                  <IconMaximize size={20} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label={sound ? 'Tirar o som' : 'Ligar o som'}>
                <ActionIcon variant="default" size={50} aria-label={sound ? 'Tirar o som' : 'Ligar o som'} aria-pressed={sound} onClick={() => setSound(!sound)}>
                  {sound ? <IconVolume size={20} /> : <IconVolumeOff size={20} />}
                </ActionIcon>
              </Tooltip>
            </Group>
            <div aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
              {winner ? `Resultado: ${winner.entry.label}` : spinning ? 'Girando…' : ''}
            </div>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
          <Stack gap="md">
            <fieldset disabled={!canEdit} className="read-only-set">
            <div>
              <TextInput
                label="Nome da roleta"
                value={draft.name}
                maxLength={WHEEL_LIMITS.name}
                onChange={(e) => {
                  const name = e.currentTarget.value;
                  change((d) => ({ ...d, name }));
                }}
                error={status === 'error' && !draft.name.trim() ? 'Dê um nome à roleta.' : undefined}
              />
              {canEdit && <SaveLine status={status} error={draft.name.trim() ? saveError : null} onRetry={() => void flush()} />}
            </div>
            </fieldset>

            <Tabs value={tab} onChange={setTab} keepMounted={false}>
              <Tabs.List grow>
                <Tabs.Tab value="nomes">Nomes ({active.length})</Tabs.Tab>
                <Tabs.Tab value="resultados">Resultados ({draft.history.length})</Tabs.Tab>
              </Tabs.List>

              <Tabs.Panel value="nomes" pt="md">
                <fieldset disabled={!canEdit} className="read-only-set">
                <Stack gap="sm">
                  <Textarea
                    className={classes.names}
                    aria-label="Nomes na roleta, um por linha"
                    description="Um nome por linha. Cole direto de uma planilha, se quiser."
                    placeholder={'Ana\nBruno\nCarla'}
                    autosize
                    minRows={8}
                    maxRows={16}
                    value={text}
                    readOnly={spinning}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setText(value);
                      change((d) => {
                        const entries = applyText(value, d.entries);
                        const inWheel = entries.filter((x) => !x.out).slice(0, WHEEL_LIMITS.entries);
                        return { ...d, entries: [...inWheel, ...entries.filter((x) => x.out)] };
                      });
                    }}
                    error={overLimit ? `Cabem no máximo ${WHEEL_LIMITS.entries} nomes; os que passarem não entram na roleta.` : undefined}
                  />
                  <Group gap="xs">
                    <Button variant="default" leftSection={<IconArrowsShuffle size={16} />} disabled={spinning || active.length < 2} onClick={() => change((d) => ({ ...d, entries: shuffled(d.entries) }), true)}>
                      Embaralhar
                    </Button>
                    <Button variant="default" leftSection={<IconSortAscendingLetters size={16} />} disabled={spinning || active.length < 2} onClick={() => change((d) => ({ ...d, entries: sortedByName(d.entries) }), true)}>
                      A–Z
                    </Button>
                    {members.length > 0 && (
                      <Button variant="default" leftSection={<IconUsersPlus size={16} />} disabled={spinning} onClick={() => change((d) => ({ ...d, entries: withNames(d.entries, members) }), true)}>
                        Membros da org
                      </Button>
                    )}
                  </Group>

                  {out.length > 0 && (
                    <Stack gap={6} mt="xs">
                      <Group justify="space-between" gap="xs">
                        <Text size="sm" fw={600}>
                          Fora da roleta ({out.length})
                        </Text>
                        <Button
                          variant="subtle"
                          leftSection={<IconArrowBackUp size={16} />}
                          disabled={spinning}
                          onClick={() => change((d) => ({ ...d, entries: d.entries.map((e) => ({ ...e, out: false })) }), true)}
                        >
                          Recolocar todos
                        </Button>
                      </Group>
                      <Group gap={6}>
                        {out.map((e) => (
                          <UnstyledButton
                            key={e.id}
                            className="touch-target"
                            onClick={() => setOut(e.id, false)}
                            disabled={spinning}
                            aria-label={`Recolocar ${e.label} na roleta`}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 'var(--mantine-radius-xs)',
                              border: '1px solid var(--mantine-color-default-border)',
                              fontSize: 'var(--mantine-font-size-sm)',
                              textDecoration: 'line-through',
                              color: 'var(--mantine-color-dimmed)',
                            }}
                          >
                            {e.label}
                          </UnstyledButton>
                        ))}
                      </Group>
                      <Text size="xs" c="dimmed">
                        Toque num nome para ele voltar à roleta.
                      </Text>
                    </Stack>
                  )}
                </Stack>
                </fieldset>
              </Tabs.Panel>

              <Tabs.Panel value="resultados" pt="md">
                {draft.history.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" py="lg">
                    Os resultados aparecem aqui depois de girar.
                  </Text>
                ) : (
                  <Stack gap="xs">
                    <Stack gap={0} component="ol" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {draft.history.map((r, i) => (
                        <Group
                          key={`${r.at}-${i}`}
                          component="li"
                          justify="space-between"
                          wrap="nowrap"
                          gap="sm"
                          py={8}
                          style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
                        >
                          <Text size="sm" fw={i === 0 ? 600 : 400} truncate>
                            {r.label}
                          </Text>
                          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                            {whenText(r.at)}
                          </Text>
                        </Group>
                      ))}
                    </Stack>
                    {canEdit && (
                      <Group justify="flex-end">
                        <Button variant="subtle" color="red" onClick={() => change((d) => ({ ...d, history: [] }))}>
                          Limpar resultados
                        </Button>
                      </Group>
                    )}
                  </Stack>
                )}
              </Tabs.Panel>
            </Tabs>

            <fieldset disabled={!canEdit} className="read-only-set">
            <Stack gap="sm" pt="xs" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
              <Text size="sm" fw={600} pt="sm">
                Opções
              </Text>
              <Switch
                label="Tirar da roleta quem for sorteado"
                description="Bom para definir uma ordem sem repetir ninguém."
                checked={draft.removeWinner}
                onChange={(e) => {
                  const removeWinner = e.currentTarget.checked;
                  change((d) => ({ ...d, removeWinner }));
                }}
              />
              <div>
                <Text size="sm" fw={500} mb={6} id="wheel-duration">
                  Duração do giro
                </Text>
                <SegmentedControl
                  fullWidth
                  aria-labelledby="wheel-duration"
                  value={String(DURATIONS.includes(draft.duration) ? draft.duration : 5)}
                  onChange={(v) => change((d) => ({ ...d, duration: Number(v) }))}
                  data={DURATIONS.map((s) => ({ value: String(s), label: `${s} s` }))}
                />
              </div>
              {meta.canDelete && (
                <Group justify="flex-end" mt="sm">
                  <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                    Excluir roleta
                  </Button>
                </Group>
              )}
            </Stack>
            </fieldset>
          </Stack>
        </Grid.Col>
      </Grid>

      <Modal
        opened={!!winner}
        onClose={() => closeWinner()}
        centered
        radius="sm"
        withCloseButton={false}
        zIndex={400}
        aria-label="Resultado"
      >
        {winner && (
          <Stack gap="lg" align="center" py="sm">
            <Text size="sm" c="dimmed" tt="uppercase" fw={600} style={{ letterSpacing: '0.08em' }}>
              Resultado
            </Text>
            <div className={classes.winner}>{winner.entry.label}</div>
            {winner.removed && (
              <Text size="sm" c="dimmed" ta="center">
                Sai da roleta ao fechar.
              </Text>
            )}
            <Stack gap="xs" w="100%">
              <Button size="md" fullWidth onClick={spinAgain} disabled={active.length - (winner.removed ? 1 : 0) === 0} data-autofocus>
                Girar de novo
              </Button>
              <Group grow gap="xs">
                {winner.removed ? (
                  <Button variant="default" onClick={() => closeWinner(true)}>
                    Manter na roleta
                  </Button>
                ) : (
                  <Button
                    variant="default"
                    onClick={() => {
                      setOut(winner.entry.id, true);
                      setWinner(null);
                    }}
                  >
                    Tirar da roleta
                  </Button>
                )}
                <Button variant="default" onClick={() => closeWinner()}>
                  Fechar
                </Button>
              </Group>
            </Stack>
          </Stack>
        )}
      </Modal>

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir roleta?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">A lista de nomes e os resultados de "{draft.name}" são apagados.</Text>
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

function SaveLine({ status, error, onRetry }: { status: SaveStatus; error: string | null; onRetry(): void }) {
  if (status === 'error' && error) {
    return (
      <Text size="xs" c="red" mt={4}>
        Não foi salvo: {error}{' '}
        <Anchor component="button" type="button" inherit onClick={onRetry}>
          Tentar de novo
        </Anchor>
      </Text>
    );
  }
  return (
    <Text size="xs" c="dimmed" mt={4} aria-live="polite">
      {status === 'saved' ? 'Salvo' : 'Salvando…'}
    </Text>
  );
}
