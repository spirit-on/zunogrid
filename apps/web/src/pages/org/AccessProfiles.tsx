import { ActionIcon, Alert, Badge, Button, Card, Group, Modal, Select, Stack, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPencil, IconPlus, IconShieldLock, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { ACCESS_PROFILE_LIMITS, APP_ACCESS_LABELS, APP_ACCESS_LEVELS, APPS, type AccessProfile, type AccessProfileInput, type AppAccessLevel, type AppId } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';

const DEFAULT = 'DEFAULT';

/** Resumo do perfil numa linha: o padrão e o que foge dele. */
function summary(p: AccessProfile, installed: AppId[]): string {
  const name = (id: AppId) => APPS.find((a) => a.id === id)!.name;
  const blocked = installed.filter((app) => (p.apps[app] ?? p.defaultAccess) === 'NONE');
  const open = installed.filter((app) => (p.apps[app] ?? p.defaultAccess) !== 'NONE');
  if (p.defaultAccess === 'NONE') return open.length ? `Só: ${open.map((a) => `${name(a)} (${APP_ACCESS_LABELS[p.apps[a]!]})`).join(', ')}` : 'Nenhum app';
  return `${APP_ACCESS_LABELS[p.defaultAccess]} em tudo${blocked.length ? `, menos ${blocked.map(name).join(', ')}` : ''}`;
}

/**
 * Perfis de acesso (cargos) da org, na tela de Membros: cada perfil diz o acesso padrão aos apps e as exceções
 * ("Desenvolvedor": Editor em tudo, sem acesso ao Financeiro e ao CRM).
 */
export function AccessProfiles({ orgId, installed, profiles, onChange }: { orgId: string; installed: AppId[]; profiles: AccessProfile[]; onChange(): void }) {
  const { token } = useSession();
  const [editing, setEditing] = useState<AccessProfileInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = async (p: AccessProfile) => {
    if (!window.confirm(`Excluir o perfil "${p.name}"?${p.members ? ` ${p.members === 1 ? 'A pessoa que usa volta' : `As ${p.members} pessoas que usam voltam`} ao papel padrão.` : ''}`)) return;
    try {
      await api.deleteAccessProfile(token, orgId, p.id);
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Card withBorder radius="sm" p={{ base: 'md', sm: 'lg' }}>
      <Group justify="space-between" mb="xs" gap="sm">
        <Group gap="xs">
          <IconShieldLock size={20} />
          <Text fw={600}>Perfis de acesso (cargos)</Text>
        </Group>
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setEditing({ id: null, name: '', description: '', defaultAccess: 'EDITOR', apps: {} })}>
          Novo perfil
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mb="sm">
        Defina por cargo quais apps cada um acessa e com que papel. Quem está sem acesso não vê o app no menu e o servidor recusa.
      </Text>
      {error && (
        <Alert color="red" variant="light" mb="sm" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {profiles.length === 0 ? (
        <Text size="sm" c="dimmed">
          Nenhum perfil ainda. Exemplos: Desenvolvedor, Comercial, Financeiro, RH.
        </Text>
      ) : (
        <Stack gap={0}>
          {profiles.map((p, i) => (
            <Group key={p.id} justify="space-between" wrap="nowrap" gap="sm" py="xs" style={i ? { borderTop: '1px solid var(--mantine-color-default-border)' } : undefined}>
              <div style={{ minWidth: 0 }}>
                <Group gap={6} wrap="nowrap">
                  <Text fw={500} truncate>
                    {p.name}
                  </Text>
                  <Badge size="xs" variant="light">
                    {p.members === 1 ? '1 pessoa' : `${p.members} pessoas`}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed" lineClamp={2}>
                  {p.description ? `${p.description} · ` : ''}
                  {summary(p, installed)}
                </Text>
              </div>
              <Group gap={2} wrap="nowrap">
                <Tooltip label="Editar">
                  <ActionIcon variant="subtle" className="touch-target" onClick={() => setEditing({ ...p })} aria-label={`Editar ${p.name}`}>
                    <IconPencil size={18} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Excluir">
                  <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => void remove(p)} aria-label={`Excluir ${p.name}`}>
                    <IconTrash size={18} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </Group>
          ))}
        </Stack>
      )}
      {editing && <ProfileModal orgId={orgId} input={editing} installed={installed} onClose={() => setEditing(null)} onSaved={onChange} />}
    </Card>
  );
}

function ProfileModal({ orgId, input, installed, onClose, onSaved }: { orgId: string; input: AccessProfileInput; installed: AppId[]; onClose(): void; onSaved(): void }) {
  const { token } = useSession();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [draft, setDraft] = useState(input);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const levels = APP_ACCESS_LEVELS.map((l) => ({ value: l, label: APP_ACCESS_LABELS[l] }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveAccessProfile(token, orgId, draft);
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title={input.id ? `Perfil: ${input.name}` : 'Novo perfil de acesso'} radius="sm" fullScreen={isMobile} closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Stack gap="md">
          <TextInput label="Nome do cargo" placeholder="ex.: Desenvolvedor" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} maxLength={ACCESS_PROFILE_LIMITS.name} required data-autofocus />
          <Textarea label="Descrição (opcional)" autosize minRows={1} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.currentTarget.value })} maxLength={ACCESS_PROFILE_LIMITS.description} />
          <Select
            label="Acesso padrão aos apps"
            description={'Vale para todo app sem exceção abaixo (inclusive os que forem instalados depois). "Sem acesso" + exceções = só os apps escolhidos.'}
            data={levels}
            value={draft.defaultAccess}
            allowDeselect={false}
            onChange={(v) => v && setDraft({ ...draft, defaultAccess: v as AppAccessLevel })}
          />
          <Text fw={600} size="sm">
            Por app
          </Text>
          <Stack gap="xs">
            {APPS.filter((a) => installed.includes(a.id)).map((app) => (
              <Group key={app.id} justify="space-between" gap="sm" wrap="nowrap">
                <Text size="sm" truncate c={(draft.apps[app.id] ?? draft.defaultAccess) === 'NONE' ? 'dimmed' : undefined}>
                  {app.name}
                </Text>
                <Select
                  aria-label={`Acesso a ${app.name}`}
                  data={[{ value: DEFAULT, label: `Padrão (${APP_ACCESS_LABELS[draft.defaultAccess]})` }, ...levels]}
                  value={draft.apps[app.id] ?? DEFAULT}
                  allowDeselect={false}
                  w={{ base: 170, xs: 210 }}
                  onChange={(v) => {
                    const { [app.id]: _, ...rest } = draft.apps;
                    void _;
                    setDraft({ ...draft, apps: v && v !== DEFAULT ? { ...rest, [app.id]: v as AppAccessLevel } : rest });
                  }}
                />
              </Group>
            ))}
          </Stack>
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={draft.name.trim().length < 2}>
              Salvar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
