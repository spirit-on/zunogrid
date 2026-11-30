import { Alert, Button, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { APP_ACCESS_LABELS, APP_ACCESS_LEVELS, APPS, type AccessProfile, type AppAccessLevel, type AppId, type AppRoleExceptions, type OrgMember, type OrgRole } from '@smarthub/shared';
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
const NO_PROFILE = '';

/** Acesso que vale para o app sem exceção do membro: o do perfil, ou o papel padrão. */
export function baseAccess(role: OrgRole, profile: AccessProfile | null | undefined, app: AppId): AppAccessLevel {
  if (role === 'ADMIN') return 'ADMIN';
  return profile ? (profile.apps[app] ?? profile.defaultAccess) : role;
}

interface Props {
  member: OrgMember | null;
  /** Apps instalados na org (os outros não aparecem; a exceção deles fica guardada). */
  apps: AppId[];
  profiles: AccessProfile[];
  onClose(): void;
  onSave(role: OrgRole, apps: AppRoleExceptions, profileId: string | null): Promise<void>;
}

/** Papel padrão, perfil de acesso e exceções por app instalado (inclusive "sem acesso"). Tela cheia no celular. */
export function MemberRolesModal({ member, apps, profiles, onClose, onSave }: Props) {
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [role, setRole] = useState<OrgRole>('EDITOR');
  const [profileId, setProfileId] = useState<string | null>(null);
  const [exceptions, setExceptions] = useState<AppRoleExceptions>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!member) return;
    setRole(member.role);
    setProfileId(member.profileId);
    setExceptions(member.apps);
    setError(null);
  }, [member]);

  const installed = APPS.filter((app) => apps.includes(app.id));
  const isOrgAdmin = role === 'ADMIN';
  const profile = profiles.find((p) => p.id === profileId) ?? null;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(role, exceptions, profileId);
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
          label="Papel na organização"
          description={ROLE_HELP[role]}
          data={ROLE_OPTIONS}
          value={role}
          allowDeselect={false}
          onChange={(value) => value && setRole(value as OrgRole)}
        />
        <Select
          label="Perfil de acesso (cargo)"
          description={
            isOrgAdmin
              ? 'Admin da org acessa todos os apps; o perfil não vale para ele.'
              : profile
                ? `Os apps seguem o perfil ${profile.name}.`
                : 'Sem perfil: todos os apps com o papel acima.'
          }
          data={[{ value: NO_PROFILE, label: 'Sem perfil' }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]}
          value={profileId ?? NO_PROFILE}
          allowDeselect={false}
          disabled={isOrgAdmin}
          onChange={(value) => setProfileId(value || null)}
        />
        <div>
          <Text fw={600} size="sm">
            Por app
          </Text>
          <Text size="xs" c="dimmed">
            {isOrgAdmin ? 'Admin da org é Administrador em todos os apps.' : 'Deixe em "Padrão" para seguir o perfil (ou o papel), ou abra uma exceção só para esta pessoa.'}
          </Text>
        </div>
        <Stack gap="xs">
          {installed.map((app) => {
            const base = baseAccess(role, profile, app.id);
            return (
              <Group key={app.id} justify="space-between" gap="sm" wrap="nowrap">
                <Text size="sm" style={{ minWidth: 0 }} truncate c={(exceptions[app.id] ?? base) === 'NONE' ? 'dimmed' : undefined}>
                  {app.name}
                </Text>
                <Select
                  aria-label={`Acesso a ${app.name}`}
                  data={[{ value: DEFAULT, label: `Padrão (${APP_ACCESS_LABELS[base]})` }, ...APP_ACCESS_LEVELS.map((l) => ({ value: l, label: APP_ACCESS_LABELS[l] }))]}
                  value={isOrgAdmin ? 'ADMIN' : (exceptions[app.id] ?? DEFAULT)}
                  disabled={isOrgAdmin}
                  allowDeselect={false}
                  w={{ base: 170, xs: 210 }}
                  onChange={(value) =>
                    setExceptions((current) => {
                      const { [app.id]: _, ...rest } = current;
                      void _;
                      return value && value !== DEFAULT ? { ...rest, [app.id]: value as AppAccessLevel } : rest;
                    })
                  }
                />
              </Group>
            );
          })}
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
