import { ActionIcon, Alert, Button, Center, Group, Loader, SegmentedControl, Select, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconChevronLeft, IconChevronRight, IconPlus } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router';
import type { AgendaEvent, AgendaEventInput, AgendaView } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { addDays, dayKey, dayLabel, longDayLabel, monthKey, startOfMonth, startOfWeek, timeLabel } from './dates';
import { EventDetails } from './EventDetails';
import { EventForm } from './EventForm';
import classes from './agenda.module.css';

type Mode = 'week' | 'month' | 'list';
const HOUR = 48;
const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

/** App Agenda (#/o/:orgKey/agenda): semana, mês ou lista; a minha agenda ou a de um colega. `?evento=<id>` abre o evento. */
export function AgendaPage() {
  return (
    <AppGate app="agenda">
      <AgendaArea />
    </AppGate>
  );
}

/** Como o evento aparece (cor/traço) para quem vê. */
function stateOf(e: AgendaEvent): string {
  if (e.canceled) return 'canceled';
  if (e.busyOnly) return 'busy';
  if (e.myResponse === null) return 'other';
  if (e.myResponse === 'DECLINED') return 'declined';
  if (e.myResponse === 'TENTATIVE') return 'tentative';
  if (e.myResponse === 'PENDING') return 'pending';
  return 'accepted';
}

function AgendaArea() {
  const { org } = useOrg();
  const { token, user } = useSession();
  const desktop = useMediaQuery('(min-width: 62em)');
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<Mode | null>(null);
  const view: Mode = mode ?? (desktop ? 'week' : 'list');
  const [anchor, setAnchor] = useState(() => new Date());
  const [person, setPerson] = useState<string | null>(null);
  const [data, setData] = useState<AgendaView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AgendaEventInput | null>(null);
  const [open, setOpen] = useState<AgendaEvent | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Período visível → meses a buscar.
  const range = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeek(anchor);
      return { start, end: addDays(start, 7) };
    }
    if (view === 'month') {
      const start = startOfWeek(startOfMonth(anchor));
      return { start, end: addDays(start, 42) };
    }
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    return { start, end: addDays(start, 30) };
  }, [view, anchor]);

  const load = useCallback(async () => {
    try {
      setData(await api.getAgenda(token, org.id, monthKey(range.start), monthKey(addDays(range.end, -1)), person));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [token, org.id, range, person]);
  useEffect(() => {
    void load();
  }, [load]);

  // Abre o evento do link (?evento=), vindo da notificação.
  const eventParam = params.get('evento');
  useEffect(() => {
    if (!eventParam) return;
    api.getAgendaEvent(token, eventParam).then(
      (e) => {
        setOpen(e);
        setAnchor(new Date(e.allDay ? `${e.start}T12:00:00` : e.start));
      },
      (e) => setError(errorMessage(e)),
    );
  }, [eventParam, token]);

  // Semana: começa mostrando as 7h.
  const loaded = !!data;
  useEffect(() => {
    if (view === 'week' && scroller.current) scroller.current.scrollTop = 7 * HOUR;
  }, [view, range.start, loaded]);

  const move = (dir: number) => setAnchor((a) => (view === 'week' ? addDays(a, 7 * dir) : view === 'month' ? new Date(a.getFullYear(), a.getMonth() + dir, 1) : addDays(a, 30 * dir)));

  const newEvent = (start?: Date, allDay = false) => {
    const s = start ?? (() => {
      const d = new Date();
      d.setMinutes(0, 0, 0);
      d.setHours(d.getHours() + 1);
      return d;
    })();
    setEditing({
      id: null,
      title: '',
      description: '',
      location: '',
      start: allDay ? dayKey(s) : s.toISOString(),
      end: allDay ? dayKey(s) : new Date(s.getTime() + 3600_000).toISOString(),
      allDay,
      attendees: [],
      private: false,
      reminderMinutes: 10,
      withMeeting: false,
    });
  };
  // "Novo evento" do atalho do topo (?novo=1).
  const wantsNew = params.get('novo') === '1';
  const canCreateNow = !!data?.canCreate;
  useEffect(() => {
    if (!wantsNew || !canCreateNow) return;
    setParams({}, { replace: true });
    newEvent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsNew, canCreateNow]);
  const editEvent = (e: AgendaEvent, times?: { start: string; end: string }) => {
    setOpen(null);
    setEditing({
      id: e.id,
      title: e.title,
      description: e.description,
      location: e.location,
      start: times?.start ?? e.start,
      end: times?.end ?? e.end,
      allDay: e.allDay,
      attendees: e.attendees.map((a) => ({ email: a.email, required: a.required })),
      private: e.private,
      reminderMinutes: e.reminderMinutes,
      withMeeting: !!e.meetingId,
    });
  };
  const closeDetails = () => {
    setOpen(null);
    if (eventParam) setParams({}, { replace: true });
  };

  const events = data?.events ?? [];
  const byDay = useMemo(() => {
    const map = new Map<string, AgendaEvent[]>();
    for (const e of events) {
      // Evento de vários dias aparece em cada dia.
      const first = new Date(e.allDay ? `${e.start.slice(0, 10)}T12:00:00` : e.start);
      const last = new Date(e.allDay ? `${e.end.slice(0, 10)}T12:00:00` : new Date(Date.parse(e.end) - 1).toISOString());
      for (let d = new Date(first), i = 0; dayKey(d) <= dayKey(last) && i < 40; d = addDays(d, 1), i++) map.set(dayKey(d), [...(map.get(dayKey(d)) ?? []), e]);
    }
    return map;
  }, [events]);
  const today = dayKey(new Date());
  const canCreate = data?.canCreate && !person;
  const title = view === 'week' ? `${dayLabel(range.start)} – ${dayLabel(addDays(range.end, -1))}` : MONTH.format(view === 'month' ? anchor : range.start);
  const chip = (e: AgendaEvent) => (
    <button key={e.id} type="button" className={classes.chip} data-state={stateOf(e)} onClick={(ev) => (ev.stopPropagation(), setOpen(e))} title={e.title}>
      {e.allDay ? '' : `${timeLabel(e.start)} `}
      {e.title}
    </button>
  );

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="agenda" size={28} />} title="Agenda" />}>
      <Stack gap="md">
        <div className={classes.toolbar}>
          <Button variant="default" onClick={() => setAnchor(new Date())}>
            Hoje
          </Button>
          <Group gap={2}>
            <ActionIcon variant="subtle" size={40} onClick={() => move(-1)} aria-label="Anterior">
              <IconChevronLeft size={20} />
            </ActionIcon>
            <ActionIcon variant="subtle" size={40} onClick={() => move(1)} aria-label="Próximo">
              <IconChevronRight size={20} />
            </ActionIcon>
          </Group>
          <Text className={classes.period}>{title}</Text>
          <Select
            aria-label="Agenda de"
            w={{ base: '100%', xs: 220 }}
            data={[{ value: '', label: 'Minha agenda' }, ...(data?.people ?? []).filter((p) => p.email !== user.email).map((p) => ({ value: p.email, label: `Agenda de ${p.name}` }))]}
            value={person ?? ''}
            onChange={(v) => setPerson(v || null)}
            allowDeselect={false}
            searchable
          />
          <SegmentedControl
            value={view}
            onChange={(v) => setMode(v as Mode)}
            data={[
              ...(desktop ? [{ value: 'week', label: 'Semana' }] : []),
              { value: 'month', label: 'Mês' },
              { value: 'list', label: 'Lista' },
            ]}
          />
          {canCreate && (
            <Button leftSection={<IconPlus size={18} />} onClick={() => newEvent()}>
              Novo evento
            </Button>
          )}
        </div>
        {person && (
          <Alert variant="light" color="blue">
            Você está vendo a agenda de {data?.people.find((p) => p.email === person)?.name}. Eventos privados aparecem como “Ocupado”.
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {!data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : view === 'week' ? (
          <div ref={scroller} className={`${classes.week} soft-scroll`}>
            <div className={classes.corner} />
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(range.start, i);
              return (
                <div key={i} className={classes.weekHead} data-today={dayKey(d) === today || undefined}>
                  {dayLabel(d)}
                </div>
              );
            })}
            <div className={classes.cornerAllDay}>dia todo</div>
            {Array.from({ length: 7 }, (_, i) => {
              const key = dayKey(addDays(range.start, i));
              return (
                <div key={i} className={classes.allDay} onClick={() => canCreate && newEvent(addDays(range.start, i), true)}>
                  {(byDay.get(key) ?? []).filter((e) => e.allDay).map(chip)}
                </div>
              );
            })}
            <>
              <div className={classes.hours}>
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className={classes.hourLabel}>
                    {h ? `${String(h).padStart(2, '0')}:00` : ''}
                  </div>
                ))}
              </div>
              {Array.from({ length: 7 }, (_, i) => {
                const day = addDays(range.start, i);
                const key = dayKey(day);
                const timed = (byDay.get(key) ?? []).filter((e) => !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
                // Lado a lado quando se sobrepõem (coluna por evento dentro do grupo).
                const lanes: string[] = [];
                const laneOf = new Map<string, number>();
                for (const e of timed) {
                  let lane = lanes.findIndex((end) => end <= e.start);
                  if (lane < 0) lane = lanes.length;
                  lanes[lane] = e.end;
                  laneOf.set(e.id, lane);
                }
                const width = 100 / Math.max(1, lanes.length);
                const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
                return (
                  <div
                    key={i}
                    className={classes.dayCol}
                    data-today={key === today || undefined}
                    style={{ height: 24 * HOUR }}
                    onClick={(ev) => {
                      if (!canCreate) return;
                      const y = ev.nativeEvent.offsetY;
                      const d = new Date(day);
                      d.setHours(Math.floor(y / HOUR), y % HOUR < HOUR / 2 ? 0 : 30, 0, 0);
                      newEvent(d);
                    }}
                  >
                    {key === today && <div className={classes.now} style={{ top: (nowMin / 60) * HOUR }} />}
                    {timed.map((e) => {
                      const s = new Date(e.start);
                      const startMin = dayKey(s) === key ? s.getHours() * 60 + s.getMinutes() : 0;
                      const endD = new Date(e.end);
                      const endMin = dayKey(endD) === key ? endD.getHours() * 60 + endD.getMinutes() : 24 * 60;
                      const style: CSSProperties = { top: (startMin / 60) * HOUR, height: Math.max(20, ((endMin - startMin) / 60) * HOUR - 2), left: `calc(${laneOf.get(e.id)! * width}% + 2px)`, width: `calc(${width}% - 4px)` };
                      return (
                        <UnstyledButton key={e.id} className={classes.event} data-state={stateOf(e)} style={style} onClick={(ev) => (ev.stopPropagation(), setOpen(e))}>
                          <Text size="xs" fw={700} truncate inherit>
                            {e.title}
                          </Text>
                          <Text size="10px" inherit>
                            {timeLabel(e.start)}–{timeLabel(e.end)}
                          </Text>
                        </UnstyledButton>
                      );
                    })}
                  </div>
                );
              })}
            </>
          </div>
        ) : view === 'month' ? (
          <div className={classes.month}>
            {Array.from({ length: 42 }, (_, i) => {
              const d = addDays(range.start, i);
              const key = dayKey(d);
              const list = byDay.get(key) ?? [];
              return (
                <div key={i} className={classes.monthCell} data-out={d.getMonth() !== anchor.getMonth() || undefined} onClick={() => canCreate && newEvent(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9))}>
                  <span className={classes.monthDay} data-today={key === today || undefined}>
                    {d.getDate()}
                  </span>
                  {list.slice(0, 3).map(chip)}
                  {list.length > 3 && (
                    <Text size="10px" c="dimmed">
                      +{list.length - 3}
                    </Text>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Stack gap={4}>
            {Array.from({ length: 30 }, (_, i) => addDays(range.start, i))
              .filter((d) => byDay.has(dayKey(d)))
              .map((d) => (
                <div key={dayKey(d)}>
                  <div className={classes.listDay}>{dayKey(d) === today ? `Hoje · ${longDayLabel(d)}` : longDayLabel(d)}</div>
                  <Stack gap={6}>
                    {byDay.get(dayKey(d))!.map((e) => (
                      <UnstyledButton key={e.id} className={classes.listItem} data-state={stateOf(e)} onClick={() => setOpen(e)}>
                        <Text size="sm" c="dimmed" w={88} style={{ flex: 'none' }}>
                          {e.allDay ? 'Dia todo' : `${timeLabel(e.start)}–${timeLabel(e.end)}`}
                        </Text>
                        <div style={{ minWidth: 0 }}>
                          <Text size="sm" fw={600} truncate>
                            {e.title}
                          </Text>
                          {e.location && (
                            <Text size="xs" c="dimmed" truncate>
                              {e.location}
                            </Text>
                          )}
                        </div>
                      </UnstyledButton>
                    ))}
                  </Stack>
                </div>
              ))}
            {!events.length && (
              <Text c="dimmed" size="sm" ta="center" py="xl">
                Nada marcado nos próximos 30 dias.
              </Text>
            )}
          </Stack>
        )}
        <Group gap="md">
          <Tooltip label="Sem resposta: tracejado · Talvez: listrado · Não vai ou cancelado: riscado">
            <Text size="xs" c="dimmed">
              Como ler as cores
            </Text>
          </Tooltip>
        </Group>
      </Stack>
      {open && (
        <EventDetails
          event={open}
          onClose={closeDetails}
          onChange={(e) => {
            setOpen(e);
            void load();
          }}
          onEdit={editEvent}
          onRemoved={() => {
            closeDetails();
            void load();
          }}
        />
      )}
      {editing && data && (
        <EventForm
          input={editing}
          people={data.people}
          meetAvailable={data.meetAvailable}
          onClose={() => setEditing(null)}
          onSaved={(e) => {
            setEditing(null);
            setOpen(e);
            void load();
          }}
        />
      )}
    </GridPage>
  );
}
