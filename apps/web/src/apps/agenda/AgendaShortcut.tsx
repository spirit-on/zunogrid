import { ActionIcon, Anchor, Badge, Button, Center, Group, Loader, Popover, ScrollArea, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCalendar, IconPlus, IconVideo } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AgendaEvent, Organization } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { addDays, dayKey, longDayLabel, monthKey, timeLabel } from './dates';
import classes from '../../components/HeaderShortcuts.module.css';

/** O evento toca o dia (horário local; dia inteiro pela data). */
const onDay = (e: AgendaEvent, day: string) =>
  e.allDay ? e.start.slice(0, 10) <= day && e.end.slice(0, 10) >= day : dayKey(new Date(e.start)) <= day && dayKey(new Date(Date.parse(e.end) - 1)) >= day;

/**
 * Atalho da Agenda no topo: resumo de hoje (e de amanhã) num popover, com "Novo evento" e "Abrir a agenda". Busca só
 * ao abrir (não custa nada a quem não usa).
 */
export function AgendaShortcut({ org }: { org: Organization }) {
  const { token } = useSession();
  const navigate = useNavigate();
  const [opened, setOpened] = useState(false);
  const [events, setEvents] = useState<AgendaEvent[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      const now = new Date();
      const view = await api.getAgenda(token, org.id, monthKey(now), monthKey(addDays(now, 1)), null);
      setEvents(view.events.filter((e) => !e.canceled && e.myResponse !== 'DECLINED'));
      setCanCreate(view.canCreate);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const toggle = () => {
    if (!opened) void load();
    setOpened((o) => !o);
  };
  const go = (to: string) => {
    setOpened(false);
    navigate(to);
  };

  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayKey(addDays(now, 1));
  const days = [
    { key: today, label: `Hoje · ${longDayLabel(now)}`, list: (events ?? []).filter((e) => onDay(e, today)) },
    { key: tomorrow, label: 'Amanhã', list: (events ?? []).filter((e) => onDay(e, tomorrow)) },
  ];
  const nowIso = now.toISOString();

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" width={340} shadow="md" radius="sm" withinPortal>
      <Popover.Target>
        <Tooltip label="Agenda" disabled={opened}>
          <ActionIcon variant="default" size={34} onClick={toggle} aria-label="Agenda de hoje" className="touch-target">
            <IconCalendar size={18} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Group justify="space-between" px="sm" py={6} className={classes.head}>
          <Text fw={700}>Agenda</Text>
          {canCreate && (
            <Button size="compact-sm" variant="light" leftSection={<IconPlus size={14} />} onClick={() => go(`/o/${org.key}/agenda?novo=1`)}>
              Novo evento
            </Button>
          )}
        </Group>
        <ScrollArea.Autosize mah={440} type="auto">
          {error ? (
            <Text size="sm" c="red" p="md">
              {error}
            </Text>
          ) : !events ? (
            <Center p="md">
              <Loader size="sm" />
            </Center>
          ) : (
            days.map((d) => (
              <div key={d.key}>
                <Text size="xs" fw={700} c="dimmed" px="sm" pt={8} pb={2} style={{ textTransform: 'none' }}>
                  {d.label.replace(/^./, (c) => c.toUpperCase())}
                </Text>
                {d.list.length === 0 ? (
                  <Text size="sm" c="dimmed" px="sm" pb={6}>
                    {d.key === today ? 'Nada marcado para hoje.' : 'Nada marcado.'}
                  </Text>
                ) : (
                  d.list.map((e) => {
                    const past = !e.allDay && e.end <= nowIso;
                    const live = !e.allDay && e.start <= nowIso && e.end > nowIso;
                    return (
                      <UnstyledButton key={`${d.key}-${e.id}`} className={classes.row} onClick={() => go(`/o/${org.key}/agenda?evento=${e.id}`)} style={{ opacity: past ? 0.5 : 1 }}>
                        <Text size="xs" c="dimmed" w={78} style={{ flex: 'none' }}>
                          {e.allDay ? 'Dia todo' : `${timeLabel(e.start)}–${timeLabel(e.end)}`}
                        </Text>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Text size="sm" fw={600} truncate>
                            {e.title}
                          </Text>
                          {e.location && (
                            <Text size="xs" c="dimmed" truncate>
                              {e.location}
                            </Text>
                          )}
                        </div>
                        {live && e.meetingId ? (
                          <ActionIcon
                            color="green"
                            variant="filled"
                            aria-label="Entrar na reunião"
                            className="touch-target"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              go(`/o/${org.key}/reunioes/${e.meetingId}`);
                            }}
                          >
                            <IconVideo size={16} />
                          </ActionIcon>
                        ) : live ? (
                          <Badge size="sm" color="green">
                            Agora
                          </Badge>
                        ) : e.myResponse === 'PENDING' ? (
                          <Badge size="sm" variant="outline">
                            Responder
                          </Badge>
                        ) : null}
                      </UnstyledButton>
                    );
                  })
                )}
              </div>
            ))
          )}
        </ScrollArea.Autosize>
        <Text ta="center" py={8} className={classes.foot}>
          <Anchor component={Link} to={`/o/${org.key}/agenda`} size="sm" onClick={() => setOpened(false)}>
            Abrir a agenda completa
          </Anchor>
        </Text>
      </Popover.Dropdown>
    </Popover>
  );
}
