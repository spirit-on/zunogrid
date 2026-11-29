import { ActionIcon, Alert, Button, Card, Group, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { KANBAN_CATEGORIES, KANBAN_LIMITS, TAG_COLORS, type KanbanConfig } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useKanban } from './KanbanLayout';

const LEVELS = [
  { value: 'EPIC', label: 'Épico (agrupa itens)' },
  { value: 'STANDARD', label: 'Item (vai para o quadro)' },
  { value: 'SUBTASK', label: 'Subtarefa (dentro de um item)' },
];
const COLORS = TAG_COLORS.map((c) => ({ value: c, label: c }));

function move<T>(list: T[], index: number, delta: number): T[] {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, item!);
  return next;
}

/** Linhas editáveis de uma lista (nome + campos extras), com subir/descer e excluir. */
function EditableList<T extends { id: string; name: string }>({
  title,
  hint,
  items,
  onChange,
  extra,
  create,
  max,
}: {
  title: string;
  hint: string;
  items: T[];
  onChange(items: T[]): void;
  extra(item: T, set: (patch: Partial<T>) => void): ReactNode;
  create(): T;
  max: number;
}) {
  return (
    <Card withBorder radius="sm" padding="md">
      <Stack gap="sm">
        <div>
          <Title order={3} size="h5">
            {title}
          </Title>
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
        </div>
        {items.map((item, i) => {
          const set = (patch: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <Group key={item.id || `novo-${i}`} gap="xs" align="flex-end" wrap="wrap">
              <TextInput label={i === 0 ? 'Nome' : undefined} aria-label="Nome" value={item.name} onChange={(e) => set({ name: e.currentTarget.value } as Partial<T>)} maxLength={KANBAN_LIMITS.name} style={{ flex: '1 1 180px' }} />
              {extra(item, set)}
              <Group gap={2} wrap="nowrap">
                <ActionIcon variant="subtle" color="gray" className="touch-target" disabled={i === 0} onClick={() => onChange(move(items, i, -1))} aria-label="Subir">
                  <IconArrowUp size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="gray" className="touch-target" disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))} aria-label="Descer">
                  <IconArrowDown size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Excluir ${item.name}`}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Group>
          );
        })}
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => onChange([...items, create()])} disabled={items.length >= max} w="fit-content">
          Acrescentar
        </Button>
      </Stack>
    </Card>
  );
}

/** Configurar o quadro (#/o/:org/projetos/:KEY/configuracoes): Administrador do app. */
export function KanbanConfigPage() {
  const { board, canAdmin, setConfig } = useKanban();
  const { token } = useSession();
  const [draft, setDraft] = useState<KanbanConfig>(board.config);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!canAdmin) return <Alert color="gray">Só o Administrador do app configura o quadro.</Alert>;

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const config = await api.saveKanbanConfig(token, board.projectId, draft);
      setConfig(config);
      setDraft(config);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="md">
      <EditableList
        title="Colunas"
        hint='Da esquerda para a direita no quadro. A categoria diz o que a coluna significa: "Concluído" marca o item como feito.'
        items={draft.statuses}
        onChange={(statuses) => setDraft({ ...draft, statuses })}
        max={KANBAN_LIMITS.statuses}
        create={() => ({ id: '', name: 'Nova coluna', category: 'DOING' as const })}
        extra={(s, set) => (
          <Select aria-label="Categoria" data={KANBAN_CATEGORIES} value={s.category} onChange={(v) => v && set({ category: v as typeof s.category })} allowDeselect={false} style={{ flex: '0 1 170px' }} />
        )}
      />
      <EditableList
        title="Tipos"
        hint="Épicos agrupam itens; itens vão para o quadro; subtarefas ficam dentro de um item. O nível de um tipo em uso não muda."
        items={draft.types}
        onChange={(types) => setDraft({ ...draft, types })}
        max={KANBAN_LIMITS.types}
        create={() => ({ id: '', name: 'Novo tipo', color: 'blue' as const, level: 'STANDARD' as const })}
        extra={(t, set) => (
          <>
            <Select aria-label="Nível" data={LEVELS} value={t.level} onChange={(v) => v && set({ level: v as typeof t.level })} allowDeselect={false} style={{ flex: '0 1 220px' }} />
            <Select aria-label="Cor" data={COLORS} value={t.color} onChange={(v) => v && set({ color: v as typeof t.color })} allowDeselect={false} style={{ flex: '0 1 120px' }} />
          </>
        )}
      />
      <EditableList
        title="Marcadores"
        hint="Etiquetas livres para filtrar (ex.: Front, Back, Cliente X). Excluir um marcador tira ele dos itens."
        items={draft.labels}
        onChange={(labels) => setDraft({ ...draft, labels })}
        max={KANBAN_LIMITS.labels}
        create={() => ({ id: '', name: 'Novo marcador', color: 'gray' as const })}
        extra={(l, set) => <Select aria-label="Cor" data={COLORS} value={l.color} onChange={(v) => v && set({ color: v as typeof l.color })} allowDeselect={false} style={{ flex: '0 1 120px' }} />}
      />
      {error && (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      )}
      {saved && (
        <Alert color="green" variant="light">
          Configuração salva.
        </Alert>
      )}
      <Group>
        <Button onClick={() => void save()} loading={busy}>
          Salvar configuração
        </Button>
        <Button variant="default" onClick={() => setDraft(board.config)} disabled={busy}>
          Desfazer mudanças
        </Button>
      </Group>
    </Stack>
  );
}
