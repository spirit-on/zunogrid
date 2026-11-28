import { ActionIcon, Checkbox, Divider, Pill, PillsInput, Popover, Select, Stack, Text } from '@mantine/core';
import { IconChevronDown, IconFilter, IconSearch } from '@tabler/icons-react';
import { useState } from 'react';
import type { CrmPerson, CrmTag } from '@smarthub/shared';
import classes from './crm.module.css';

export interface BoardFilters {
  mine: boolean;
  owner: string | null;
  tag: string | null;
  stale: boolean;
  overdue: boolean;
  lateTasks: boolean;
}

export const NO_FILTERS: BoardFilters = { mine: false, owner: null, tag: null, stale: false, overdue: false, lateTasks: false };

/** Busca com os filtros ativos como etiquetas (removíveis) e o painel de filtros na seta. */
export function BoardSearch({
  query,
  onQuery,
  filters,
  onFilters,
  people,
  tags,
  myEmail,
}: {
  query: string;
  onQuery(value: string): void;
  filters: BoardFilters;
  onFilters(value: BoardFilters): void;
  people: CrmPerson[];
  tags: CrmTag[];
  myEmail: string;
}) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<BoardFilters>) => onFilters({ ...filters, ...patch });

  const pills: { label: string; clear(): void }[] = [];
  if (filters.mine) pills.push({ label: 'Minhas', clear: () => set({ mine: false }) });
  if (filters.owner) pills.push({ label: people.find((p) => p.email === filters.owner)?.name ?? filters.owner, clear: () => set({ owner: null }) });
  if (filters.tag) pills.push({ label: tags.find((t) => t.id === filters.tag)?.name ?? 'Marcador', clear: () => set({ tag: null }) });
  if (filters.stale) pills.push({ label: 'Paradas', clear: () => set({ stale: false }) });
  if (filters.overdue) pills.push({ label: 'Fechamento vencido', clear: () => set({ overdue: false }) });
  if (filters.lateTasks) pills.push({ label: 'Tarefa atrasada', clear: () => set({ lateTasks: false }) });

  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={300} shadow="md" radius="sm">
      <Popover.Target>
        <PillsInput
          leftSection={<IconSearch size={16} />}
          rightSection={
            <ActionIcon variant="subtle" color="gray" size={36} className="touch-target" aria-label="Filtros" onClick={() => setOpen((o) => !o)}>
              <IconChevronDown size={16} />
            </ActionIcon>
          }
          rightSectionWidth={44}
        >
          <Pill.Group>
            {pills.map((pill) => (
              <Pill
                key={pill.label}
                withRemoveButton
                onRemove={pill.clear}
                removeButtonProps={{ 'aria-label': `Tirar filtro ${pill.label}`, 'aria-hidden': false, tabIndex: 0, className: classes.pillRemove }}
                styles={{ root: { background: 'var(--mantine-color-brand-light)', color: 'var(--mantine-color-brand-light-color)' } }}
              >
                <IconFilter size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                {pill.label}
              </Pill>
            ))}
            <PillsInput.Field
              placeholder={pills.length ? '' : 'Buscar por nome ou contato…'}
              aria-label="Buscar oportunidades"
              value={query}
              onChange={(e) => onQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !query && pills.length) pills[pills.length - 1]!.clear();
              }}
            />
          </Pill.Group>
        </PillsInput>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Text size="xs" fw={700} c="dimmed" tt="uppercase">
            Filtros
          </Text>
          <Checkbox label="Minhas" checked={filters.mine} onChange={(e) => set({ mine: e.currentTarget.checked, owner: null })} />
          <Checkbox label="Paradas há mais de 7 dias" checked={filters.stale} onChange={(e) => set({ stale: e.currentTarget.checked })} />
          <Checkbox label="Fechamento vencido" checked={filters.overdue} onChange={(e) => set({ overdue: e.currentTarget.checked })} />
          <Checkbox label="Com tarefa atrasada" checked={filters.lateTasks} onChange={(e) => set({ lateTasks: e.currentTarget.checked })} />
          <Divider my={4} />
          <Select
            label="Responsável"
            placeholder="Qualquer um"
            data={people.filter((p) => p.email !== myEmail).map((p) => ({ value: p.email, label: p.name }))}
            value={filters.owner}
            onChange={(owner) => set({ owner, mine: false })}
            clearable
            searchable
            comboboxProps={{ withinPortal: false }}
          />
          <Select
            label="Marcador"
            placeholder="Qualquer um"
            data={tags.map((t) => ({ value: t.id, label: t.name }))}
            value={filters.tag}
            onChange={(tag) => set({ tag })}
            clearable
            searchable
            nothingFoundMessage="Nenhum marcador"
            comboboxProps={{ withinPortal: false }}
          />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
