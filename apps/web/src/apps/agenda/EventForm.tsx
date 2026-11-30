import { Alert, Button, Checkbox, Group, Modal, MultiSelect, Select, SimpleGrid, Stack, Switch, TagsInput, Text, TextInput, Textarea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useState } from 'react';
import { AGENDA_LIMITS, AGENDA_REMINDERS, type AgendaConflict, type AgendaEvent, type AgendaEventInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { fromLocalInput, toLocalInput, whenLabel } from './dates';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Criar/editar evento. Antes de salvar, confere o conflito de agenda de quem participa: mostra quem está ocupado e
 * deixa "Marcar mesmo assim".
 */
export function EventForm({
  input,
  people,
  meetAvailable,
  onClose,
  onSaved,
}: {
  input: AgendaEventInput;
  people: { email: string; name: string }[];
  meetAvailable: boolean;
  onClose(): void;
  onSaved(event: AgendaEvent): void;
}) {
  const { org } = useOrg();
  const { token, user } = useSession();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [draft, setDraft] = useState(input);
  const [conflicts, setConflicts] = useState<AgendaConflict[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AgendaEventInput>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setConflicts(null);
  };
  const internal = new Set(people.map((p) => p.email));
  const inside = draft.attendees.filter((a) => internal.has(a.email)).map((a) => a.email);
  const outside = draft.attendees.filter((a) => !internal.has(a.email)).map((a) => a.email);
  const requiredOf = (email: string) => draft.attendees.find((a) => a.email === email)?.required ?? true;
  const setAttendees = (insideList: string[], outsideList: string[]) =>
    set({ attendees: [...insideList, ...outsideList].map((email) => ({ email, required: requiredOf(email) })) });
  const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email;

  const save = async (force: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (!force) {
        const found = await api.checkAgendaConflicts(token, org.id, draft);
        if (found.length) {
          setConflicts(found);
          setBusy(false);
          return;
        }
      }
      onSaved(await api.saveAgendaEvent(token, org.id, draft));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const switchAllDay = (allDay: boolean) => {
    if (allDay) set({ allDay, start: toLocalInput(draft.start).slice(0, 10), end: toLocalInput(draft.end).slice(0, 10) });
    else {
      const day = draft.start.slice(0, 10);
      set({ allDay, start: fromLocalInput(`${day}T09:00`), end: fromLocalInput(`${day}T10:00`) });
    }
  };

  return (
    <Modal opened onClose={onClose} title={input.id ? 'Editar evento' : 'Novo evento'} radius="sm" size="lg" fullScreen={isMobile} closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <Stack gap="sm">
          <TextInput label="Título" value={draft.title} onChange={(e) => set({ title: e.currentTarget.value })} maxLength={AGENDA_LIMITS.title} required data-autofocus />
          <Switch label="Dia inteiro" checked={draft.allDay} onChange={(e) => switchAllDay(e.currentTarget.checked)} />
          {draft.allDay ? (
            <SimpleGrid cols={2} spacing="sm">
              <TextInput label="De" type="date" value={draft.start} onChange={(e) => set({ start: e.currentTarget.value, end: draft.end < e.currentTarget.value ? e.currentTarget.value : draft.end })} />
              <TextInput label="Até" type="date" value={draft.end} onChange={(e) => set({ end: e.currentTarget.value })} />
            </SimpleGrid>
          ) : (
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
              <TextInput
                label="Início"
                type="datetime-local"
                value={toLocalInput(draft.start)}
                onChange={(e) => {
                  if (!e.currentTarget.value) return;
                  const start = fromLocalInput(e.currentTarget.value);
                  // Mantém a duração ao mudar o início.
                  const length = Date.parse(draft.end) - Date.parse(draft.start);
                  set({ start, end: new Date(Date.parse(start) + Math.max(length, 15 * 60_000)).toISOString() });
                }}
              />
              <TextInput label="Fim" type="datetime-local" value={toLocalInput(draft.end)} onChange={(e) => e.currentTarget.value && set({ end: fromLocalInput(e.currentTarget.value) })} />
            </SimpleGrid>
          )}
          <MultiSelect
            label="Participantes da organização"
            searchable
            data={people.filter((p) => p.email !== user.email).map((p) => ({ value: p.email, label: p.name }))}
            value={inside}
            onChange={(list) => setAttendees(list, outside)}
          />
          <TagsInput
            label="Participantes de fora (e-mail)"
            description="Recebem o convite por e-mail, com o arquivo .ics para o calendário deles."
            placeholder="email@empresa.com e Enter"
            value={outside}
            onChange={(list) => setAttendees(inside, list.map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e) && !internal.has(e)))}
            splitChars={[',', ' ', ';']}
          />
          {draft.attendees.length > 0 && (
            <Stack gap={4}>
              <Text size="xs" c="dimmed">
                Obrigatório ou opcional
              </Text>
              {draft.attendees.map((a) => (
                <Group key={a.email} justify="space-between" wrap="nowrap" gap="xs">
                  <Text size="sm" truncate>
                    {nameOf(a.email)}
                  </Text>
                  <Switch
                    size="sm"
                    label={a.required ? 'Obrigatório' : 'Opcional'}
                    checked={a.required}
                    onChange={(e) => set({ attendees: draft.attendees.map((x) => (x.email === a.email ? { ...x, required: e.currentTarget.checked } : x)) })}
                  />
                </Group>
              ))}
            </Stack>
          )}
          <TextInput label="Local" placeholder="Sala, endereço ou link" value={draft.location} onChange={(e) => set({ location: e.currentTarget.value })} maxLength={AGENDA_LIMITS.location} />
          <Textarea label="Descrição" autosize minRows={2} maxRows={8} value={draft.description} onChange={(e) => set({ description: e.currentTarget.value })} maxLength={AGENDA_LIMITS.description} />
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <Select
              label="Lembrete"
              data={[{ value: '', label: 'Sem lembrete' }, ...AGENDA_REMINDERS.map((r) => ({ value: String(r.value), label: r.label }))]}
              value={draft.reminderMinutes === null ? '' : String(draft.reminderMinutes)}
              onChange={(v) => set({ reminderMinutes: v ? Number(v) : null })}
              allowDeselect={false}
            />
            <Stack gap={6} justify="flex-end">
              <Checkbox label="Privado (os outros veem só “Ocupado”)" checked={draft.private} onChange={(e) => set({ private: e.currentTarget.checked })} />
              {meetAvailable && <Checkbox label="Criar sala de reunião (vídeo)" checked={draft.withMeeting} onChange={(e) => set({ withMeeting: e.currentTarget.checked })} />}
            </Stack>
          </SimpleGrid>
          {conflicts && (
            <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />} title="Conflito de agenda">
              <Stack gap={2}>
                {conflicts.map((c, i) => (
                  <Text key={i} size="sm">
                    <b>{c.name}</b> já tem “{c.title}”: {whenLabel({ start: c.start, end: c.end, allDay: c.start.length <= 10 })}
                  </Text>
                ))}
              </Stack>
            </Alert>
          )}
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            {conflicts ? (
              <Button color="orange" loading={busy} onClick={() => void save(true)}>
                Marcar mesmo assim
              </Button>
            ) : (
              <Button type="submit" loading={busy} disabled={!draft.title.trim()}>
                {input.id ? 'Salvar' : 'Marcar'}
              </Button>
            )}
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
