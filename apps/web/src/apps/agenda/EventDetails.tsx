import { Alert, Anchor, Badge, Button, Drawer, Group, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconBrandGoogle, IconCalendarDown, IconMapPin, IconPencil, IconTrash, IconVideo } from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AGENDA_RESPONSES, buildIcs, googleCalendarUrl, type AgendaEvent, type AgendaResponse } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { UserAvatar } from '../../components/UserAvatar';
import { useOrg } from '../../orgs/OrgLayout';
import { fromLocalInput, toLocalInput, whenLabel } from './dates';

/** Baixa o .ics (o sistema abre no calendário padrão: Outlook, Apple, Google pelo navegador...). */
function downloadIcs(event: AgendaEvent, url: string) {
  const blob = new Blob([buildIcs(event, { method: 'PUBLISH', url })], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${event.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'evento'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Detalhes do evento: quem vai, a minha resposta, sugerir outro horário, .ics, reunião; quem organiza edita e cancela. */
export function EventDetails({ event, onClose, onChange, onEdit, onRemoved }: { event: AgendaEvent; onClose(): void; onChange(e: AgendaEvent): void; onEdit(e: AgendaEvent, times?: { start: string; end: string }): void; onRemoved(): void }) {
  const { org } = useOrg();
  const { token, user } = useSession();
  const navigate = useNavigate();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposing, setProposing] = useState(false);
  const [proposal, setProposal] = useState({ start: event.start, end: event.end, note: '' });
  const url = `${window.location.origin}/#/o/${org.key}/agenda?evento=${event.id}`;
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const respond = (response: AgendaResponse) => run(response, async () => onChange(await api.respondAgendaEvent(token, event.id, response, '')));
  const proposals = event.attendees.filter((a) => a.proposal);

  return (
    <Drawer opened onClose={onClose} position="right" size={isMobile ? "100%" : "md"} title={event.busyOnly ? 'Ocupado' : 'Evento'} radius={0}>
      <Stack gap="md">
        <div>
          <Title order={3} size="h4" td={event.canceled ? 'line-through' : undefined}>
            {event.title}
          </Title>
          <Text size="sm" c="dimmed">
            {whenLabel(event).replace(/^./, (c) => c.toUpperCase())}
          </Text>
          {event.canceled && (
            <Badge color="red" mt={4}>
              Cancelado
            </Badge>
          )}
          {event.private && !event.busyOnly && (
            <Badge variant="outline" color="gray" mt={4} ml={4}>
              Privado
            </Badge>
          )}
        </div>
        {event.busyOnly ? (
          <Text size="sm" c="dimmed">
            Evento privado: só quem participa vê os detalhes.
          </Text>
        ) : (
          <>
            {event.location && (
              <Group gap={6} wrap="nowrap">
                <IconMapPin size={16} />
                <Text size="sm">{/^https?:\/\//.test(event.location) ? <Anchor href={event.location} target="_blank" rel="noopener noreferrer">{event.location}</Anchor> : event.location}</Text>
              </Group>
            )}
            {event.description && (
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {event.description}
              </Text>
            )}
            {event.meetingId && !event.canceled && (
              <Button leftSection={<IconVideo size={18} />} color="green" onClick={() => navigate(`/o/${org.key}/reunioes/${event.meetingId}`)}>
                Entrar na reunião
              </Button>
            )}
            {event.myResponse && event.organizer !== user.email && !event.canceled && (
              <Stack gap={6}>
                <Text size="sm" fw={600}>
                  Você vai?
                </Text>
                <Group gap="xs">
                  {(['ACCEPTED', 'TENTATIVE', 'DECLINED'] as const).map((r) => (
                    <Button key={r} size="sm" variant={event.myResponse === r ? 'filled' : 'light'} color={AGENDA_RESPONSES[r].color} loading={busy === r} onClick={() => void respond(r)}>
                      {r === 'ACCEPTED' ? 'Vou' : r === 'TENTATIVE' ? 'Talvez' : 'Não vou'}
                    </Button>
                  ))}
                  <Button size="sm" variant="subtle" onClick={() => setProposing((p) => !p)}>
                    Sugerir outro horário
                  </Button>
                </Group>
                {proposing && (
                  <Stack gap={6}>
                    <Group grow gap="xs">
                      <TextInput label="Início" type={event.allDay ? 'date' : 'datetime-local'} value={event.allDay ? proposal.start.slice(0, 10) : toLocalInput(proposal.start)} onChange={(e) => setProposal({ ...proposal, start: event.allDay ? e.currentTarget.value : fromLocalInput(e.currentTarget.value) })} />
                      <TextInput label="Fim" type={event.allDay ? 'date' : 'datetime-local'} value={event.allDay ? proposal.end.slice(0, 10) : toLocalInput(proposal.end)} onChange={(e) => setProposal({ ...proposal, end: event.allDay ? e.currentTarget.value : fromLocalInput(e.currentTarget.value) })} />
                    </Group>
                    <Textarea label="Recado (opcional)" autosize minRows={1} value={proposal.note} onChange={(e) => setProposal({ ...proposal, note: e.currentTarget.value })} />
                    <Button
                      size="sm"
                      w="fit-content"
                      loading={busy === 'propose'}
                      onClick={() =>
                        void run('propose', async () => {
                          onChange(await api.proposeAgendaTime(token, event.id, proposal.start, proposal.end, proposal.note));
                          setProposing(false);
                        })
                      }
                    >
                      Enviar sugestão
                    </Button>
                  </Stack>
                )}
              </Stack>
            )}
            <Stack gap={6}>
              <Text size="sm" fw={600}>
                Participantes
              </Text>
              <Group gap="xs" wrap="nowrap">
                <UserAvatar email={event.organizer} name={event.organizerName} size={28} />
                <Text size="sm" style={{ flex: 1 }}>
                  {event.organizerName}
                </Text>
                <Badge size="sm" variant="light">
                  Organiza
                </Badge>
              </Group>
              {event.attendees.map((a) => (
                <Group key={a.email} gap="xs" wrap="nowrap">
                  <UserAvatar email={a.external ? null : a.email} name={a.name} size={28} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" truncate>
                      {a.name}
                      {a.external ? ' (de fora)' : ''}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {a.required ? 'Obrigatório' : 'Opcional'}
                      {a.note ? ` · “${a.note}”` : ''}
                    </Text>
                  </div>
                  <Badge size="sm" variant="light" color={AGENDA_RESPONSES[a.response].color}>
                    {a.external && a.response === 'PENDING' ? 'Convidado por e-mail' : AGENDA_RESPONSES[a.response].label}
                  </Badge>
                </Group>
              ))}
            </Stack>
            {event.canEdit && proposals.length > 0 && !event.canceled && (
              <Alert color="blue" variant="light" title="Sugestões de outro horário">
                <Stack gap={6}>
                  {proposals.map((a) => (
                    <Group key={a.email} justify="space-between" gap="xs">
                      <Text size="sm">
                        <b>{a.name}</b>: {whenLabel({ ...a.proposal!, allDay: event.allDay })}
                      </Text>
                      <Button size="compact-sm" onClick={() => onEdit(event, a.proposal!)}>
                        Usar este horário
                      </Button>
                    </Group>
                  ))}
                </Stack>
              </Alert>
            )}
            <Group gap="xs">
              <Button variant="default" leftSection={<IconCalendarDown size={16} />} onClick={() => downloadIcs(event, url)}>
                Baixar .ics
              </Button>
              <Button component="a" href={googleCalendarUrl(event, url)} target="_blank" rel="noopener noreferrer" variant="default" leftSection={<IconBrandGoogle size={16} />}>
                Google Agenda
              </Button>
            </Group>
            {event.canEdit && !event.canceled && (
              <Group gap="xs">
                <Button leftSection={<IconPencil size={16} />} onClick={() => onEdit(event)}>
                  Editar
                </Button>
                <Button
                  variant="subtle"
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  loading={busy === 'cancel'}
                  onClick={() => {
                    if (!window.confirm('Cancelar este evento? Quem foi convidado recebe o aviso.')) return;
                    void run('cancel', async () => {
                      await api.cancelAgendaEvent(token, event.id);
                      onRemoved();
                    });
                  }}
                >
                  Cancelar evento
                </Button>
              </Group>
            )}
          </>
        )}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
      </Stack>
    </Drawer>
  );
}
