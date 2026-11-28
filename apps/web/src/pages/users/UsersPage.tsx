import { Alert, Avatar, Badge, Button, Card, Center, Group, Loader, Modal, Select, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconLockOpen, IconPencil, IconUserPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { isGlobalManager, USER_LIMITS, type ManagedUser, type UserInput, type UserRole } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { initials } from '../../components/UserMenu';

const ROLE_LABEL: Record<UserRole, string> = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Membro' };
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Quem pode entrar no Zunogrid (#/usuarios). Só OWNER/ADMIN global. */
export function UsersPage() {
  const { token, user } = useSession();
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ManagedUser | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const allowed = isGlobalManager(user.role);

  useEffect(() => {
    if (allowed) api.listUsers(token).then(setUsers, (err) => setError(errorMessage(err)));
  }, [token, allowed]);

  if (!allowed) return <Navigate to="/organizacoes" replace />;

  const saved = (u: ManagedUser, created: boolean) => {
    setUsers((list) => [...(list ?? []).filter((x) => x.email !== u.email), u].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR')));
    setEditing(null);
    if (created) setNotice(`${u.name} já pode entrar: na tela de login, "Primeiro acesso? Defina sua senha" com ${u.email}.`);
  };

  const unlock = async (u: ManagedUser) => {
    setUnlocking(u.email);
    try {
      const updated = await api.unlockUser(token, u.email);
      setUsers((list) => (list ?? []).map((x) => (x.email === u.email ? updated : x)));
      setNotice(`${u.name || u.email} pode tentar entrar de novo.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUnlocking(null);
    }
  };
  const canTouch = (u: ManagedUser) => u.role !== 'OWNER' || user.role === 'OWNER';

  return (
    <GridPage left={<HeaderTitle back={{ to: '/organizacoes', label: 'Organizações' }} icon={<Logo height={24} />} title="Usuários" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Usuários
            </Title>
            <Text size="sm" c="dimmed">
              Quem pode entrar no Zunogrid. Depois de cadastrada, a pessoa cria a própria senha no primeiro acesso; para ver uma organização, ela
              precisa também estar nos membros dela.
            </Text>
          </div>
          <Button leftSection={<IconUserPlus size={18} />} onClick={() => setEditing('new')}>
            Novo usuário
          </Button>
        </Group>
        {notice && (
          <Alert color="teal" variant="light" withCloseButton onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {users === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : (
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }}>
            {users.map((u) => (
              <Card key={u.email} withBorder radius="sm" padding="md">
                <Group wrap="nowrap" align="flex-start" gap="sm">
                  <Avatar radius="xl" color={u.active ? 'brand' : 'gray'}>
                    {initials(u.name || u.email)}
                  </Avatar>
                  <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={600} truncate>
                      {u.name || u.email}
                    </Text>
                    <Text size="sm" c="dimmed" truncate>
                      {u.email}
                    </Text>
                    <Group gap={6}>
                      <Badge variant="light" radius="sm" color={u.role === 'MEMBER' ? 'gray' : 'brand'}>
                        {ROLE_LABEL[u.role]}
                      </Badge>
                      {!u.active ? (
                        <Badge variant="light" radius="sm" color="red">
                          Inativo
                        </Badge>
                      ) : (
                        !u.passwordSet && (
                          <Badge variant="light" radius="sm" color="yellow">
                            Sem senha ainda
                          </Badge>
                        )
                      )}
                      {u.lock && (
                        <Badge variant="light" radius="sm" color="orange">
                          {u.lock.total ? 'Bloqueada' : `Bloqueada até ${time.format(new Date(u.lock.until!))}`}
                        </Badge>
                      )}
                    </Group>
                    {u.lock && canTouch(u) && (
                      <Button
                        variant="light"
                        color="orange"
                        size="compact-md"
                        className="touch-target"
                        leftSection={<IconLockOpen size={16} />}
                        loading={unlocking === u.email}
                        onClick={() => void unlock(u)}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        Destravar
                      </Button>
                    )}
                    {u.lastLoginAt && (
                      <Text size="xs" c="dimmed">
                        Último acesso em {day.format(new Date(u.lastLoginAt))}
                      </Text>
                    )}
                  </Stack>
                  {u.email !== user.email && canTouch(u) && (
                    <Button variant="subtle" size="compact-md" className="touch-target" leftSection={<IconPencil size={16} />} onClick={() => setEditing(u)}>
                      Editar
                    </Button>
                  )}
                </Group>
              </Card>
            ))}
          </SimpleGrid>
        )}
      </Stack>
      <UserModal editing={editing} canGrantOwner={user.role === 'OWNER'} onClose={() => setEditing(null)} onSaved={saved} save={(input) => api.saveUser(token, input)} />
    </GridPage>
  );
}

function UserModal({
  editing,
  canGrantOwner,
  onClose,
  onSaved,
  save,
}: {
  editing: ManagedUser | 'new' | null;
  canGrantOwner: boolean;
  onClose(): void;
  onSaved(user: ManagedUser, created: boolean): void;
  save(input: UserInput): Promise<ManagedUser>;
}) {
  const creating = editing === 'new';
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm<UserInput>({
    initialValues: { email: '', name: '', role: 'MEMBER', active: true },
    validate: {
      email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'Informe um e-mail válido'),
      name: (v) => (v.trim().length >= 2 ? null : 'Informe o nome'),
    },
  });

  useEffect(() => {
    setError(null);
    if (editing === 'new') form.setValues({ email: '', name: '', role: 'MEMBER', active: true });
    else if (editing) form.setValues({ email: editing.email, name: editing.name, role: editing.role, active: editing.active });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const submit = form.onSubmit(async (values) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await save({ ...values, email: values.email.trim().toLowerCase(), name: values.name.trim() }), creating);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  });

  const roles = [
    { value: 'MEMBER', label: 'Membro' },
    { value: 'ADMIN', label: 'Admin (cria organizações e vê todas)' },
    ...(canGrantOwner ? [{ value: 'OWNER', label: 'Owner (também gerencia admins)' }] : []),
  ];

  return (
    <Modal opened={!!editing} onClose={onClose} title={creating ? 'Novo usuário' : 'Editar usuário'} centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput label="E-mail" type="email" autoComplete="off" disabled={!creating} {...form.getInputProps('email')} />
          <TextInput label="Nome" maxLength={USER_LIMITS.name} {...form.getInputProps('name')} />
          <Select label="Papel" data={roles} allowDeselect={false} {...form.getInputProps('role')} />
          <Switch label="Ativo (pode entrar)" {...form.getInputProps('active', { type: 'checkbox' })} />
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy}>
              Salvar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
