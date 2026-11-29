import { ActionIcon, Badge, Button, Checkbox, Group, Modal, Select, Stack, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import {
  OKR_CONFIDENCE,
  OKR_LEVELS,
  OKR_LIMITS,
  type OkrConfidence,
  type OkrCycle,
  type OkrInitiative,
  type OkrObjective,
  type OkrObjectiveInput,
  type OkrPerson,
} from '@smarthub/shared';
import classes from './okrs.module.css';

export const todayIso = () => {
  // "Hoje" no fuso do Brasil (como o CRM).
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return parts;
};

export const levelLabel = (level: OkrObjective['level']) => OKR_LEVELS.find((l) => l.value === level)?.label ?? level;
export const confidenceOf = (c: OkrConfidence) => OKR_CONFIDENCE.find((x) => x.value === c)!;

export function ConfidenceBadge({ value }: { value: OkrConfidence }) {
  const c = confidenceOf(value);
  return (
    <Badge size="sm" variant="light" color={c.color} radius="xs">
      {c.label}
    </Badge>
  );
}

/** Barra de progresso com a marca do "esperado" (quanto do ciclo já passou). */
export function ProgressLine({ value, expected, color }: { value: number; expected?: number | null; color?: string }) {
  const pct = Math.round(value * 100);
  const behind = expected !== undefined && expected !== null && value + 0.1 < expected;
  return (
    <Group gap="xs" wrap="nowrap">
      <div className={classes.track} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% feito`}>
        <div className={classes.fill} style={{ width: `${pct}%`, background: `var(--mantine-color-${color ?? (behind ? 'yellow' : 'brand')}-6)` }} />
        {expected !== undefined && expected !== null && (
          <Tooltip label={`Esperado até hoje: ${Math.round(expected * 100)}%`}>
            <div className={classes.expected} style={{ left: `${Math.round(expected * 100)}%` }} />
          </Tooltip>
        )}
      </div>
      <Text size="sm" fw={600} w={42} ta="right">
        {pct}%
      </Text>
    </Group>
  );
}

/** Criar/editar objetivo. */
export function ObjectiveModal({
  opened,
  onClose,
  title,
  initial,
  cycles,
  objectives,
  people,
  onSave,
}: {
  opened: boolean;
  onClose(): void;
  title: string;
  initial: OkrObjectiveInput;
  cycles: OkrCycle[];
  objectives: OkrObjective[];
  people: OkrPerson[];
  onSave(input: OkrObjectiveInput): Promise<void>;
}) {
  const [draft, setDraft] = useState<OkrObjectiveInput>(initial);
  const [newInitiative, setNewInitiative] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<OkrObjectiveInput>) => setDraft((d) => ({ ...d, ...patch }));
  const cycleName = (id: string) => cycles.find((c) => c.id === id)?.name ?? '';
  // Alinhar a um objetivo de nível acima (empresa ← time ← pessoal), de qualquer ciclo.
  const parents = objectives.filter((o) => (draft.level === 'TEAM' ? o.level === 'COMPANY' : draft.level === 'PERSONAL' ? o.level !== 'PERSONAL' : false));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const setInitiatives = (initiatives: OkrInitiative[]) => set({ initiatives });

  return (
    <Modal opened={opened} onClose={onClose} title={title} radius="sm" size="lg" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Stack>
          <TextInput label="Objetivo" description="Qualitativo e inspirador: aonde queremos chegar." value={draft.title} onChange={(e) => set({ title: e.currentTarget.value })} maxLength={OKR_LIMITS.title} required data-autofocus />
          <Textarea label="Descrição" autosize minRows={2} maxRows={8} value={draft.description} onChange={(e) => set({ description: e.currentTarget.value })} maxLength={OKR_LIMITS.description} />
          <div className={classes.formGrid}>
            <Select label="Ciclo" data={cycles.map((c) => ({ value: c.id, label: c.name }))} value={draft.cycleId} onChange={(v) => v && set({ cycleId: v })} allowDeselect={false} required />
            <Select label="Nível" data={OKR_LEVELS} value={draft.level} onChange={(v) => v && set({ level: v as OkrObjectiveInput['level'], parentId: v === 'COMPANY' ? null : draft.parentId })} allowDeselect={false} />
            {draft.level === 'TEAM' && <TextInput label="Time" value={draft.team} onChange={(e) => set({ team: e.currentTarget.value })} maxLength={OKR_LIMITS.team} />}
            <Select label="Dono" clearable searchable data={people.map((p) => ({ value: p.email, label: p.name }))} value={draft.owner} onChange={(v) => set({ owner: v })} />
          </div>
          {draft.level !== 'COMPANY' && (
            <Select
              label="Alinhado a"
              description="O objetivo de cima que este ajuda a atingir."
              clearable
              searchable
              data={parents.map((o) => ({ value: o.id, label: `${o.title} (${levelLabel(o.level)} · ${cycleName(o.cycleId)})` }))}
              value={draft.parentId}
              onChange={(v) => set({ parentId: v })}
            />
          )}
          <Stack gap={6}>
            <Text size="sm" fw={500}>
              Iniciativas
            </Text>
            <Text size="xs" c="dimmed">
              O que o time vai fazer para mover os resultados-chave.
            </Text>
            {draft.initiatives.map((i, index) => (
              <Group key={i.id || index} gap="xs" wrap="nowrap">
                <Checkbox checked={i.done} onChange={() => setInitiatives(draft.initiatives.map((x, j) => (j === index ? { ...x, done: !x.done } : x)))} aria-label={`Feita: ${i.title}`} />
                <Text size="sm" style={{ flex: 1 }} td={i.done ? 'line-through' : undefined}>
                  {i.title}
                </Text>
                <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => setInitiatives(draft.initiatives.filter((_, j) => j !== index))} aria-label={`Tirar ${i.title}`}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            ))}
            <Group gap="xs" wrap="nowrap">
              <TextInput style={{ flex: 1 }} placeholder="Nova iniciativa" value={newInitiative} onChange={(e) => setNewInitiative(e.currentTarget.value)} maxLength={OKR_LIMITS.title} aria-label="Nova iniciativa" />
              <Button
                variant="light"
                leftSection={<IconPlus size={16} />}
                disabled={!newInitiative.trim() || draft.initiatives.length >= OKR_LIMITS.initiatives}
                onClick={() => {
                  setInitiatives([...draft.initiatives, { id: '', title: newInitiative.trim(), done: false }]);
                  setNewInitiative('');
                }}
              >
                Adicionar
              </Button>
            </Group>
          </Stack>
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={!draft.title.trim() || !draft.cycleId}>
              Salvar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
