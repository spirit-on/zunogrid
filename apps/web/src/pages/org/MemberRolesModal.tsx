import { Alert, Button, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { APP_ROLE_LABELS, APPS, type AppId, type AppRole, type AppRoleExceptions, type OrgMember, type OrgRole } from '@smarthub/shared';
import { errorMessage } from '../../api';

export const ROLE_OPTIONS: { value: OrgRole; label: string }[] = [
  { value: 'EDITOR', label: 'Editor' },
  { value: 'VIEWER', label: 'Leitor' },
  { value: 'ADMIN', label: 'Admin da org' },
];

/** O que cada papel faz, numa linha (aparece embaixo do papel padrão). */
const ROLE_HELP: Record<OrgRole, string> = {
  ADMIN: 'Gerencia membros e apps, e é Administrador em todos os apps.',
  EDITOR: 'Cria e edita nos apps; exclui o que criou.',
  VIEWER: 'Só vê. Nos apps ao vivo (Quiz, Poker, Retro), participa sem criar.',
};

const DEFAULT = 'DEFAULT';

interface Props {
  member: OrgMember | null;
  /** Apps instalados na org (os outros não aparecem; a exceção deles fica guardada). */
  apps: AppId[];
  onClose(): void;
  onSave(role: OrgRole, apps: AppRoleExceptions): Promise<void>;
}

/** Papel padrão do membro e exceções por app instalado. Tela cheia no celular. */
export function MemberRolesModal({ member, apps, onClose, onSave }: Props) {
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [role, setRole] = useState<OrgRole>('EDITOR');
  const [exceptions, setExceptions] = useState<AppRoleExceptions>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!member) return;
    setRole(member.role);
    setExceptions(member.apps);
    setError(null);
  }, [member]);

  const installed = APPS.filter((app) => apps.includes(app.id));
  const isOrgAdmin = role === 'ADMIN';
  const options = [
    { value: DEFAULT, label: `Padrão (${APP_ROLE_LABELS[role === 'ADMIN' ? 'ADMIN' : role]})` },
    ...(['ADMIN', 'EDITOR', 'VIEWER'] as const).map((r) => ({ value: r, label: APP_ROLE_LABELS[r] })),
  ];

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(role, exceptions);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      opened={!!member}
      onClose={onClose}
      title={member ? `Permissões de ${member.name}` : ''}
      radius="sm"
      fullScreen={isMobile}
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" variant="light" role="alert">
            {error}
          </Alert>
        )}
        <Select
          label="Papel padrão"
          description={ROLE_HELP[role]}
          data={ROLE_OPTIONS}
          value={role}
          allowDeselect={false}
          onChange={(value) => value && setRole(value as OrgRole)}
        />
        <div>
          <Text fw={600} size="sm">
            Por app
          </Text>
          <Text size="xs" c="dimmed">
            {isOrgAdmin ? 'Admin da org é Administrador em todos os apps.' : 'Deixe em "Padrão" ou escolha outro papel só para aquele app.'}
          </Text>
        </div>
        <Stack gap="xs">
          {installed.map((app) => (
            <Group key={app.id} justify="space-between" gap="sm" wrap="nowrap">
              <Text size="sm" style={{ minWidth: 0 }} truncate>
                {app.name}
              </Text>
              <Select
                aria-label={`Papel em ${app.name}`}
                data={options}
                value={isOrgAdmin ? 'ADMIN' : (exceptions[app.id] ?? DEFAULT)}
                disabled={isOrgAdmin}
                allowDeselect={false}
                w={{ base: 170, xs: 200 }}
                onChange={(value) =>
                  setExceptions((current) => {
                    const { [app.id]: _, ...rest } = current;
                    void _;
                    return value && value !== DEFAULT ? { ...rest, [app.id]: value as AppRole } : rest;
                  })
                }
              />
            </Group>
          ))}
        </Stack>
        <Group justify="flex-end" gap="sm" mt="sm">
          <Button variant="default" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
