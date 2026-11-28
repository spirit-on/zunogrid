import {
  ActionIcon,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Group,
  Select,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconTrash, IconUserPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { OrgMember, OrgRole } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { initials } from '../../components/UserMenu';
import { useList } from '../../entities/useList';
import { useOrganizations } from '../../orgs/OrganizationsProvider';
import { useOrg } from '../../orgs/OrgLayout';

const ROLE_OPTIONS = [
  { value: 'EDITOR', label: 'Editor' },
  { value: 'VIEWER', label: 'Leitor' },
  { value: 'ADMIN', label: 'Admin da org' },
];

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

  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const form = useForm({
    initialValues: { email: '', role: 'EDITOR' as OrgRole },
    validate: { email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'Informe um e-mail válido') },
  });

  const add = form.onSubmit(async ({ email, role }) => {
    setAddError(null);
    setAdding(true);
    try {
      const member = await api.setOrgMember(token, org.id, { email: email.trim().toLowerCase(), role, apps: {} });
      members.upsert({ ...member, id: member.email });
      form.reset();
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  });

  const changeRole = async (member: Row, role: OrgRole) => {
    setRowError(null);
    setBusy(member.email);
    try {
      const updated = await api.setOrgMember(token, org.id, { email: member.email, role, apps: member.apps });
      members.upsert({ ...updated, id: updated.email });
      // Quem se rebaixa perde a gestão: recarrega as permissões.
      if (member.email === user.email) orgs.reload();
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
            Quem está aqui vê a organização e os projetos dela. Admins também criam projetos e gerenciam membros.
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
                <Select
                  aria-label="Papel"
                  data={ROLE_OPTIONS}
                  allowDeselect={false}
                  w={{ base: 'calc(50% - 6px)', xs: 140 }}
                  {...form.getInputProps('role')}
                />
                <Button type="submit" loading={adding} leftSection={<IconUserPlus size={18} />} style={{ flex: '1 0 auto' }}>
                  Adicionar
                </Button>
              </Group>
              <Text size="xs" c="dimmed">
                A pessoa precisa estar cadastrada no Zunogrid (aba usuarios).
              </Text>
            </Stack>
          </form>
        </Card>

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
                    <Select
                      aria-label={`Papel de ${member.name}`}
                      data={ROLE_OPTIONS}
                      value={member.role}
                      allowDeselect={false}
                      w={130}
                      disabled={busy === member.email}
                      onChange={(value) => value && value !== member.role && changeRole(member, value as OrgRole)}
                    />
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
    </GridPage>
  );
}
