import { Alert, Button, Card, Group, List, Modal, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrganizations } from '../../orgs/OrganizationsProvider';
import { useOrg } from '../../orgs/OrgLayout';
import classes from './OrgSettingsPage.module.css';

/** `#/o/:orgKey/configuracoes` (quem gerencia a org): por enquanto, a zona de perigo (excluir a organização). */
export function OrgSettingsPage() {
  const { org } = useOrg();
  const [confirming, setConfirming] = useState(false);
  if (!org.canManage) return <Navigate to={`/o/${org.key}`} replace />;

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<EntityAvatar entity={org} size={28} />} title="Configurações" />}>
      <Stack gap="lg" maw={880}>
        <div>
          <Title order={2} size="h3">
            Configurações da organização
          </Title>
          <Text c="dimmed" size="sm">
            {org.name} ({org.key})
          </Text>
        </div>

        <Card withBorder radius="sm" padding="lg" className={classes.danger}>
          <Group gap="sm" mb="xs">
            <IconAlertTriangle size={20} color="var(--mantine-color-red-6)" />
            <Title order={3} size="h4" c="red">
              Zona de perigo
            </Title>
          </Group>
          <Group justify="space-between" align="center" gap="md">
            <div style={{ flex: '1 1 320px' }}>
              <Text fw={600}>Excluir esta organização</Text>
              <Text size="sm" c="dimmed">
                Apaga a organização e tudo o que há nela, para todos os membros. Não dá para desfazer.
              </Text>
            </div>
            <Button color="red" variant="outline" leftSection={<IconTrash size={16} />} onClick={() => setConfirming(true)}>
              Excluir organização
            </Button>
          </Group>
        </Card>
      </Stack>
      {confirming && <DeleteOrgModal onClose={() => setConfirming(false)} />}
    </GridPage>
  );
}

function DeleteOrgModal({ onClose }: { onClose(): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const { remove } = useOrganizations();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toUpperCase() === org.key;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteOrganization(token, org.id, typed);
      remove(org.id);
      navigate('/organizacoes', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Modal opened onClose={busy ? () => undefined : onClose} title={`Excluir ${org.name}?`} radius="sm" centered size="lg" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (matches) void run();
        }}
      >
        <Stack gap="md">
          <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title="Isto não tem volta">
            Some na hora para todos e, em seguida, apagamos de vez:
          </Alert>
          <List size="sm" spacing={4}>
            <List.Item>os dados de todos os apps (conversas e feed, Kanban, CRM, contatos, formulários e respostas, documentos, RH, desempenho, OKRs, reuniões, dinâmicas…);</List.Item>
            <List.Item>os anexos, fotos, vídeos, áudios e currículos enviados;</List.Item>
            <List.Item>os membros e os papéis deles nesta organização (as contas das pessoas continuam no Zunogrid);</List.Item>
            <List.Item>as notificações e os links de convidados.</List.Item>
          </List>
          <TextInput
            label={
              <>
                Para confirmar, digite <b>{org.key}</b>
              </>
            }
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
            autoComplete="off"
            data-autofocus
          />
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" color="red" loading={busy} disabled={!matches} leftSection={<IconTrash size={16} />}>
              Excluir para sempre
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
