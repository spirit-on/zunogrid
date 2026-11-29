import { ActionIcon, Alert, Button, Card, Group, Modal, Select, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { HR_CATALOG_KINDS, HR_LIMITS, type HrCatalogInput, type HrCatalogItem, type HrCatalogKind } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { useHr } from './bits';

/** #/o/:org/rh/estrutura (Administrador do app): departamentos (com liderança e hierarquia), filiais e skills sugeridas. */
export function HrStructurePage() {
  const { data, reload, departmentOf, branchOf } = useHr();
  const { token } = useSession();
  const [editing, setEditing] = useState<HrCatalogInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!data.canManage) return <Alert color="yellow">Só o Administrador do app mexe na estrutura.</Alert>;

  const usage = (item: HrCatalogItem) =>
    item.kind === 'DEPARTMENT'
      ? data.people.filter((p) => p.departmentId === item.id).length
      : item.kind === 'BRANCH'
        ? data.people.filter((p) => p.branchId === item.id).length
        : data.people.filter((p) => p.skills.some((s) => s.toLowerCase() === item.name.toLowerCase())).length;
  const remove = async (item: HrCatalogItem) => {
    if (!window.confirm(`Apagar "${item.name}"?`)) return;
    setError(null);
    try {
      await api.deleteHrCatalogItem(token, item.id);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const legacy = [...new Set(data.people.filter((p) => !p.departmentId && p.department).map(departmentOf))];
  void branchOf;

  return (
    <Stack gap="md">
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {legacy.length > 0 && (
        <Alert color="blue" variant="light">
          Fichas com área em texto, de antes da estrutura: {legacy.join(', ')}. Crie os departamentos e escolha em cada ficha.
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
        {HR_CATALOG_KINDS.map((kind) => {
          const items = data.catalog.filter((c) => c.kind === kind.value);
          return (
            <Card key={kind.value} withBorder radius="sm" padding="md">
              <Group justify="space-between" mb="sm">
                <Title order={3} size="h5">
                  {kind.plural}
                </Title>
                <Button size="sm" variant="light" leftSection={<IconPlus size={16} />} onClick={() => setEditing({ id: null, kind: kind.value, name: '', detail: '', parentId: null, headId: null })}>
                  Adicionar
                </Button>
              </Group>
              {items.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Nenhum ainda.
                </Text>
              ) : (
                <Stack gap={4}>
                  {items.map((item) => {
                    const parent = item.parentId ? data.catalog.find((c) => c.id === item.parentId) : null;
                    const head = item.headId ? data.people.find((p) => p.id === item.headId) : null;
                    const n = usage(item);
                    return (
                      <Group key={item.id} justify="space-between" wrap="nowrap" gap="xs">
                        <div style={{ minWidth: 0 }}>
                          <Text size="sm" fw={600} truncate>
                            {item.name}
                          </Text>
                          <Text size="xs" c="dimmed" truncate>
                            {[parent && `em ${parent.name}`, head && `liderança: ${head.name}`, item.detail, `${n} ${n === 1 ? 'pessoa' : 'pessoas'}`].filter(Boolean).join(' · ')}
                          </Text>
                        </div>
                        <Group gap={2} wrap="nowrap">
                          <ActionIcon variant="subtle" className="touch-target" onClick={() => setEditing({ ...item })} aria-label={`Editar ${item.name}`}>
                            <IconPencil size={16} />
                          </ActionIcon>
                          <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => void remove(item)} aria-label={`Apagar ${item.name}`}>
                            <IconTrash size={16} />
                          </ActionIcon>
                        </Group>
                      </Group>
                    );
                  })}
                </Stack>
              )}
            </Card>
          );
        })}
      </SimpleGrid>
      {editing && <CatalogModal input={editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}

function CatalogModal({ input, onClose }: { input: HrCatalogInput; onClose(): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const { data, reload } = useHr();
  const [draft, setDraft] = useState(input);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = HR_CATALOG_KINDS.find((k) => k.value === draft.kind)!;
  const isDept = (k: HrCatalogKind) => k === 'DEPARTMENT';
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveHrCatalogItem(token, org.id, draft);
      await reload();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`${draft.id ? 'Editar' : 'Novo'}: ${kind.label.toLowerCase()}`} radius="sm" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Stack gap="sm">
          <TextInput label="Nome" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} maxLength={HR_LIMITS.text} required data-autofocus />
          <TextInput label={kind.detail} value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
          {isDept(draft.kind) && (
            <>
              <Select
                label="Dentro de"
                clearable
                searchable
                data={data.catalog.filter((c) => c.kind === 'DEPARTMENT' && c.id !== draft.id).map((c) => ({ value: c.id, label: c.name }))}
                value={draft.parentId}
                onChange={(v) => setDraft({ ...draft, parentId: v })}
              />
              <Select label="Liderança" clearable searchable data={data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))} value={draft.headId} onChange={(v) => setDraft({ ...draft, headId: v })} />
            </>
          )}
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={!draft.name.trim()}>
              Salvar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
