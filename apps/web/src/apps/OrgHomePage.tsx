import { Box, Button, Card, Group, SimpleGrid, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconApps, IconChevronRight, IconUsers } from '@tabler/icons-react';
import { Link, useNavigate } from 'react-router';
import { APPS } from '@smarthub/shared';
import { EntityAvatar } from '../components/EntityAvatar';
import { GridPage } from '../components/GridPage';
import { HeaderTitle } from '../components/HeaderTitle';
import { useGridView, ViewToggle } from '../entities/view';
import { useOrg } from '../orgs/OrgLayout';
import { AppIcon } from './AppIcon';
import { SoonBadge } from './SoonBadge';
import grid from '../entities/EntityGrid.module.css';
import classes from './apps.module.css';

/** Entrada da organização (#/o/:orgKey): os apps dela, estilo Odoo. */
export function OrgHomePage() {
  const navigate = useNavigate();
  const { org, hasOrgSwitch } = useOrg();
  const [view, setView] = useGridView();
  const apps = APPS.filter((app) => org.apps.includes(app.id));
  const open = (id: string) => navigate(`/o/${org.key}/${id}`);

  return (
    <GridPage
      left={
        <HeaderTitle
          back={hasOrgSwitch ? { to: '/organizacoes', label: 'Organizações' } : undefined}
          icon={<EntityAvatar entity={org} size={28} />}
          title={org.name}
        />
      }
    >
      <Stack gap="lg">
        <Stack gap="sm">
          <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
            <div style={{ minWidth: 0 }}>
              <Title order={2}>Apps</Title>
              <Text c="dimmed" size="sm" mt={4}>
                Escolha por onde começar.
              </Text>
            </div>
            <ViewToggle value={view} onChange={setView} />
          </Group>
          <Group gap="xs" className={grid.actions}>
            {org.canManage && (
              <Button component={Link} to={`/o/${org.key}/membros`} variant="default" leftSection={<IconUsers size={16} />}>
                Membros
              </Button>
            )}
            <Button component={Link} to={`/o/${org.key}/aplicativos`} variant="default" leftSection={<IconApps size={16} />}>
              Aplicativos
            </Button>
          </Group>
        </Stack>

        {apps.length === 0 && (
          <Stack align="center" gap="sm" py="xl">
            <Text fw={600}>Nenhum app instalado ainda</Text>
            <Text c="dimmed" size="sm" ta="center">
              {org.canManage ? 'Escolha na loja os apps que a organização vai usar.' : 'Peça a um administrador da organização para instalar os apps.'}
            </Text>
            {org.canManage && (
              <Button component={Link} to={`/o/${org.key}/aplicativos`} leftSection={<IconApps size={18} />}>
                Abrir a loja de aplicativos
              </Button>
            )}
          </Stack>
        )}

        {view === 'cards' ? (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }} spacing="md">
            {apps.map((app) => (
              <Card key={app.id} withBorder radius="sm" p={0} className={grid.card}>
                <UnstyledButton className={grid.cardMain} onClick={() => open(app.id)} aria-label={`Abrir ${app.name}`}>
                  <Box className={classes.iconBox}>
                    <AppIcon app={app.id} size={40} />
                  </Box>
                  <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                    <Group gap={6} wrap="nowrap">
                      <Text fw={600} truncate>
                        {app.name}
                      </Text>
                      {app.status === 'soon' && <SoonBadge />}
                    </Group>
                    <Text size="sm" c="dimmed" lineClamp={2}>
                      {app.description}
                    </Text>
                  </Stack>
                  <IconChevronRight size={18} className={grid.chevron} aria-hidden="true" />
                </UnstyledButton>
              </Card>
            ))}
          </SimpleGrid>
        ) : (
          <SimpleGrid cols={{ base: 3, xs: 4, sm: 5, md: 6, xl: 8 }} spacing={{ base: 'sm', sm: 'lg' }} verticalSpacing="lg">
            {apps.map((app) => (
              <UnstyledButton key={app.id} className={grid.tile} onClick={() => open(app.id)} aria-label={`Abrir ${app.name}`}>
                <Box className={classes.tileIcon}>
                  <AppIcon app={app.id} size={44} />
                </Box>
                <Text size="sm" fw={500} ta="center" className={grid.name}>
                  {app.name}
                </Text>
              </UnstyledButton>
            ))}
          </SimpleGrid>
        )}
      </Stack>

    </GridPage>
  );
}

