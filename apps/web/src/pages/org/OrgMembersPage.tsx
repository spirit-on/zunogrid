import {
  ActionIcon,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAdjustmentsHorizontal, IconMailForward, IconTrash, IconUserPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { AccessProfile, AppRoleExceptions, OrgMember, OrgRole } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { initials } from '../../components/UserMenu';
import { useList } from '../../entities/useList';
import { useOrganizations } from '../../orgs/OrganizationsProvider';
import { useOrg } from '../../orgs/OrgLayout';
import { AccessProfiles } from './AccessProfiles';
import { MemberRolesModal, ROLE_OPTIONS } from './MemberRolesModal';


type Row = OrgMember & { id: string };

/** Membros da organização (#/o/:orgKey/membros). Só para quem gerencia a organização. */
export function OrgMembersPage() {
  const { token, user } = useSession();
  const { org } = useOrg();
  const orgs = useOrganizations();
  const navigate = useNavigate();
  const members = useList<Row>(
    () => api.listOrgMembers(token, org.id).then((list) => list.map((m) => ({ ...m, id: m.email }))),
    [token, org.id],
  );
  const profiles = useList<AccessProfile>(() => api.listAccessProfiles(token, org.id), [token, org.id]);
  const profileList = profiles.state.status === 'ready' ? profiles.state.data : [];

  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editingRoles, setEditingRoles] = useState<Row | null>(null);
  /** Admin tirando o próprio papel de Admin: pede confirmação antes (perde a gestão da org). */
  const [selfDemote, setSelfDemote] = useState<{ member: Row; role: OrgRole; apps: AppRoleExceptions; profileId: string | null } | null>(null);
  const [demoting, setDemoting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const form = useForm({
    initialValues: { email: '', name: '', role: 'EDITOR' as OrgRole, profileId: '' },
    validate: { email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'Informe um e-mail válido') },
  });

  const add = form.onSubmit(async ({ email, name, role, profileId }) => {
    setAddError(null);
    setNotice(null);
    setAdding(true);
    try {
      const member = await api.setOrgMember(token, org.id, { email: email.trim().toLowerCase(), name: name.trim(), role, apps: {}, profileId: profileId || null });
      members.upsert({ ...member, id: member.email });
      profiles.reload();
      form.reset();
      setNotice(member.pending ? `Convite enviado para ${member.email}.` : `${member.name} entrou na organização e recebeu um aviso.`);
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  });

  /** Grava papel, perfil e exceções. Quem muda o próprio acesso recarrega as permissões (pode perder a gestão). */
  const saveRoles = async (member: Row, role: OrgRole, apps: AppRoleExceptions, profileId: string | null) => {
    const updated = await api.setOrgMember(token, org.id, { email: member.email, role, apps, profileId });
    members.upsert({ ...updated, id: updated.email });
    if (profileId !== member.profileId) profiles.reload();
    if (member.email === user.email) orgs.reload();
  };

  const isSelfDemote = (member: Row, role: OrgRole) => member.email === user.email && member.role === 'ADMIN' && role !== 'ADMIN';

  /** Salva pela janela de permissões; se for se rebaixar, fecha a janela e pede confirmação. */
  const requestSave = async (member: Row, role: OrgRole, apps: AppRoleExceptions, profileId: string | null) => {
    if (isSelfDemote(member, role)) {
      setSelfDemote({ member, role, apps, profileId });
      return;
    }
    await saveRoles(member, role, apps, profileId);
  };

  const confirmSelfDemote = async () => {
    if (!selfDemote) return;
    setDemoting(true);
    setRowError(null);
    try {
      await saveRoles(selfDemote.member, selfDemote.role, selfDemote.apps, selfDemote.profileId);
      setSelfDemote(null);
    } catch (err) {
      setSelfDemote(null);
      setRowError(errorMessage(err));
    } finally {
      setDemoting(false);
    }
  };

  const changeRole = async (member: Row, role: OrgRole) => {
    if (isSelfDemote(member, role)) {
      setSelfDemote({ member, role, apps: member.apps, profileId: member.profileId });
      return;
    }
    setRowError(null);
    setBusy(member.email);
    try {
      await saveRoles(member, role, member.apps, member.profileId);
    } catch (err) {
      setRowError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const reinvite = async (member: Row) => {
    setRowError(null);
    setNotice(null);
    setBusy(member.email);
    try {
      await api.reinviteOrgMember(token, org.id, member.email);
      setNotice(`Convite reenviado para ${member.email}.`);
    } catch (err) {
      setRowError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (member: Row) => {
    setRowError(null);
    setBusy(member.email);
    try {
      await api.removeOrgMember(token, org.id, member.email);
      members.remove(member.id);
      setConfirming(null);
      if (member.email === user.email) {
        orgs.reload();
        navigate('/organizacoes', { replace: true });
      }
    } catch (err) {
      setRowError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <HeaderTitle
      back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }}
      icon={<EntityAvatar entity={org} size={28} />}
      title={org.name}
    />
  );

  if (!org.canManage) {
    return (
      <GridPage left={header}>
        <Alert color="yellow" variant="light" title="Sem permissão">
          Só administradores desta organização gerenciam os membros.
        </Alert>
      </GridPage>
    );
  }

  return (
    <GridPage left={header}>
      <Stack gap="lg">
        <div>
          <Title order={2}>Membros</Title>
          <Text c="dimmed" size="sm" mt={4}>
            Cada pessoa tem um papel (Editor ou Leitor) e, de preferência, um perfil de acesso (cargo) que diz quais apps ela
            usa. Dá para abrir exceções por pessoa. Admin da org gerencia membros e apps e pode tudo em todos os apps.
          </Text>
        </div>

        <Card withBorder radius="sm" p={{ base: 'md', sm: 'lg' }}>
          <form onSubmit={add} noValidate>
            <Stack gap="sm">
              <Text fw={600}>Adicionar pessoa</Text>
              {addError && (
                <Alert color="red" variant="light" role="alert">
                  {addError}
                </Alert>
              )}
              <Group align="flex-start" gap="sm" wrap="wrap">
                <TextInput
                  aria-label="E-mail"
                  placeholder="email@exemplo.com"
                  type="email"
                  autoComplete="off"
                  style={{ flex: '100 1 220px' }}
                  {...form.getInputProps('email')}
                />
                <TextInput
                  aria-label="Nome (opcional)"
                  placeholder="Nome (opcional)"
                  autoComplete="off"
                  maxLength={80}
                  style={{ flex: '100 1 180px' }}
                  {...form.getInputProps('name')}
                />
                <Select
                  aria-label="Papel"
                  data={ROLE_OPTIONS}
                  allowDeselect={false}
                  w={{ base: 'calc(50% - 6px)', xs: 150 }}
                  {...form.getInputProps('role')}
                />
                {profileList.length > 0 && (
                  <Select
                    aria-label="Perfil de acesso"
                    data={[{ value: '', label: 'Sem perfil' }, ...profileList.map((p) => ({ value: p.id, label: p.name }))]}
                    allowDeselect={false}
                    w={{ base: 'calc(50% - 6px)', xs: 180 }}
                    {...form.getInputProps('profileId')}
                  />
                )}
                <Button type="submit" loading={adding} leftSection={<IconUserPlus size={18} />} style={{ flex: '1 0 auto' }}>
                  Adicionar
                </Button>
              </Group>
              <Text size="xs" c="dimmed">
                Quem ainda não usa o Zunogrid recebe um e-mail para criar a senha. O nome só vale para quem é novo.
              </Text>
            </Stack>
          </form>
        </Card>

        <AccessProfiles orgId={org.id} installed={org.apps} profiles={profileList} onChange={() => profiles.reload()} />

        {notice && (
          <Alert color="teal" variant="light" role="status" withCloseButton onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}

        {rowError && (
          <Alert color="red" variant="light" role="alert" withCloseButton onClose={() => setRowError(null)}>
            {rowError}
          </Alert>
        )}

        {members.state.status === 'loading' && <Skeleton height={72} radius="sm" />}
        {members.state.status === 'error' && (
          <Alert color="red" variant="light">
            {members.state.message}
          </Alert>
        )}
        {members.state.status === 'ready' && members.state.data.length === 0 && (
          <Text c="dimmed" size="sm" ta="center" py="lg">
            Ninguém ainda. Adicione a primeira pessoa acima.
          </Text>
        )}
        {members.state.status === 'ready' && members.state.data.length > 0 && (
          <Card withBorder radius="sm" p={0}>
            {members.state.data.map((member, index) => (
              <Group
                key={member.email}
                justify="space-between"
                gap="sm"
                px={{ base: 'md', sm: 'lg' }}
                py="sm"
                wrap="wrap"
                style={index ? { borderTop: '1px solid var(--mantine-color-default-border)' } : undefined}
              >
                <Group gap="sm" wrap="nowrap" miw={0} style={{ flex: '100 1 220px' }}>
                  <Avatar radius="xl" color="brand">
                    {initials(member.name || member.email)}
                  </Avatar>
                  <div style={{ minWidth: 0 }}>
                    <Group gap={6} wrap="nowrap">
                      <Text fw={500} truncate>
                        {member.name}
                      </Text>
                      {member.email === user.email && (
                        <Badge size="xs" variant="light">
                          Você
                        </Badge>
                      )}
                      {!member.active && (
                        <Badge size="xs" color="gray" variant="light">
                          Inativo
                        </Badge>
                      )}
                      {member.active && member.pending && (
                        <Badge size="xs" color="yellow" variant="light">
                          Convite pendente
                        </Badge>
                      )}
                      {member.role !== 'ADMIN' && member.profileId && profileList.find((p) => p.id === member.profileId) && (
                        <Badge size="xs" color="grape" variant="light">
                          {profileList.find((p) => p.id === member.profileId)!.name}
                        </Badge>
                      )}
                      {member.role !== 'ADMIN' && Object.keys(member.apps).length > 0 && (
                        <Badge size="xs" color="brand" variant="outline">
                          {Object.keys(member.apps).length === 1 ? '1 exceção' : `${Object.keys(member.apps).length} exceções`}
                        </Badge>
                      )}
                    </Group>
                    <Text size="sm" c="dimmed" truncate>
                      {member.email}
                    </Text>
                  </div>
                </Group>

                {confirming === member.email ? (
                  <Group gap="xs" wrap="nowrap">
                    <Button variant="default" onClick={() => setConfirming(null)} disabled={busy === member.email}>
                      Cancelar
                    </Button>
                    <Button color="red" onClick={() => remove(member)} loading={busy === member.email}>
                      Remover
                    </Button>
                  </Group>
                ) : (
                  <Group gap="xs" wrap="nowrap">
                    {member.active && member.pending && (
                      <Tooltip label="Reenviar convite" withArrow>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          size="lg"
                          className="touch-target"
                          aria-label={`Reenviar convite para ${member.name}`}
                          loading={busy === member.email}
                          onClick={() => void reinvite(member)}
                        >
                          <IconMailForward size={18} />
                        </ActionIcon>
                      </Tooltip>
                    )}
                    <Select
                      aria-label={`Papel de ${member.name}`}
                      data={ROLE_OPTIONS}
                      value={member.role}
                      allowDeselect={false}
                      w={140}
                      visibleFrom="xs"
                      disabled={busy === member.email}
                      onChange={(value) => value && value !== member.role && changeRole(member, value as OrgRole)}
                    />
                    <Tooltip label="Permissões por app" withArrow>
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="lg"
                        className="touch-target"
                        aria-label={`Permissões de ${member.name} por app`}
                        onClick={() => setEditingRoles(member)}
                      >
                        <IconAdjustmentsHorizontal size={18} />
                      </ActionIcon>
                    </Tooltip>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      size="lg"
                      className="touch-target"
                      aria-label={`Remover ${member.name}`}
                      onClick={() => setConfirming(member.email)}
                    >
                      <IconTrash size={18} />
                    </ActionIcon>
                  </Group>
                )}
              </Group>
            ))}
          </Card>
        )}

        <Text size="xs" c="dimmed">
          OWNER e ADMIN do Zunogrid acessam todas as organizações, mesmo sem estar nesta lista.
        </Text>
      </Stack>
      <MemberRolesModal
        member={editingRoles}
        apps={org.apps}
        profiles={profileList}
        onClose={() => setEditingRoles(null)}
        onSave={(role, apps, profileId) => requestSave(editingRoles!, role, apps, profileId)}
      />
      <Modal
        opened={!!selfDemote}
        onClose={() => !demoting && setSelfDemote(null)}
        title="Deixar de ser Admin da org?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">
            Você deixa de gerenciar membros e apps de {org.name}. Para voltar, outro admin precisa promover você.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setSelfDemote(null)} disabled={demoting}>
              Cancelar
            </Button>
            <Button color="red" onClick={() => void confirmSelfDemote()} loading={demoting}>
              Deixar de ser Admin
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}
