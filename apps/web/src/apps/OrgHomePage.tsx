import { ActionIcon, Box, Button, Card, Group, SimpleGrid, Stack, Text, TextInput, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconApps, IconChevronRight, IconSearch, IconSettings, IconStar, IconStarFilled, IconUsers } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { APP_CATEGORIES, APPS, type AppDefinition, type AppId } from '@smarthub/shared';
import { EntityAvatar } from '../components/EntityAvatar';
import { GridPage } from '../components/GridPage';
import { HeaderTitle } from '../components/HeaderTitle';
import { useGridView, ViewToggle } from '../entities/view';
import { useOrg } from '../orgs/OrgLayout';
import { AppIcon } from './AppIcon';
import { SoonBadge } from './SoonBadge';
import grid from '../entities/EntityGrid.module.css';
import classes from './apps.module.css';
import { canUseApp } from '../orgs/useAppRole';

const readList = (key: string): AppId[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const normalize = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Entrada da organização (#/o/:orgKey): os apps dela, estilo Odoo. Para o dia a dia: busca (Enter abre o primeiro),
 * favoritos no topo (`smarthub.apps.fav.<org>`), os usados por último (`smarthub.apps.recent.<org>`) e, com muitos
 * apps, agrupados por categoria.
 */
export function OrgHomePage() {
  const navigate = useNavigate();
  const { org, hasOrgSwitch } = useOrg();
  const [view, setView] = useGridView();
  const favKey = `smarthub.apps.fav.${org.id}`;
  const recentKey = `smarthub.apps.recent.${org.id}`;
  const [favorites, setFavorites] = useState<AppId[]>(() => readList(favKey));
  const [query, setQuery] = useState('');
  const installedApps = APPS.filter((app) => canUseApp(org, app.id));
  const q = normalize(query.trim());
  const apps = installedApps.filter((app) => !q || normalize(`${app.name} ${app.description}`).includes(q));
  const recent = readList(recentKey).filter((id) => canUseApp(org, id)).slice(0, 4);
  const open = (id: string) => {
    localStorage.setItem(recentKey, JSON.stringify([id, ...readList(recentKey).filter((x) => x !== id)].slice(0, 8)));
    navigate(`/o/${org.key}/${id}`);
  };
  const toggleFav = (id: AppId) => {
    const next = favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id];
    localStorage.setItem(favKey, JSON.stringify(next));
    setFavorites(next);
  };
  const favApps = apps.filter((a) => favorites.includes(a.id));
  const rest = apps.filter((a) => !favorites.includes(a.id));
  // Muitos apps: separados por categoria (sem busca).
  const grouped = installedApps.length > 8 && !q;
  const sections: { title: string | null; list: AppDefinition[] }[] = [
    ...(favApps.length ? [{ title: 'Favoritos', list: favApps }] : []),
    ...(grouped
      ? APP_CATEGORIES.map((c) => ({ title: c.name, list: rest.filter((a) => a.category === c.id) })).filter((x) => x.list.length)
      : [{ title: favApps.length ? 'Todos' : null, list: rest }]),
  ];
  const renderApps = (list: AppDefinition[]): ReactNode => (
    <>
        {view === 'cards' ? (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }} spacing="md">
            {list.map((app) => (
              <Card key={app.id} withBorder radius="sm" p={0} className={grid.card} pos="relative">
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
                <Box pos="absolute" top={4} right={4}>
                  {star(app)}
                </Box>
              </Card>
            ))}
          </SimpleGrid>
        ) : (
          <SimpleGrid cols={{ base: 3, xs: 4, sm: 5, md: 6, xl: 8 }} spacing={{ base: 'sm', sm: 'lg' }} verticalSpacing="lg">
            {list.map((app) => (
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
    </>
  );
  const star = (app: AppDefinition) => (
    <Tooltip label={favorites.includes(app.id) ? 'Tirar dos favoritos' : 'Favoritar'}>
      <ActionIcon
        variant="subtle"
        color={favorites.includes(app.id) ? 'yellow' : 'gray'}
        className="touch-target"
        onClick={(e) => {
          e.stopPropagation();
          toggleFav(app.id);
        }}
        aria-label={favorites.includes(app.id) ? `Tirar ${app.name} dos favoritos` : `Favoritar ${app.name}`}
        aria-pressed={favorites.includes(app.id)}
      >
        {favorites.includes(app.id) ? <IconStarFilled size={18} /> : <IconStar size={18} />}
      </ActionIcon>
    </Tooltip>
  );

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
            {org.canManage && (
              <Button component={Link} to={`/o/${org.key}/configuracoes`} variant="default" leftSection={<IconSettings size={16} />}>
                Configurações
              </Button>
            )}
          </Group>
        </Stack>

        {installedApps.length > 4 && (
          <Group gap="sm" align="center">
            <TextInput
              style={{ flex: '1 1 260px', maxWidth: 420 }}
              placeholder="Buscar app (Enter abre)"
              aria-label="Buscar app"
              leftSection={<IconSearch size={16} />}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && apps[0]) open(apps[0].id);
              }}
            />
            {!q && recent.length > 1 && (
              <Group gap={6}>
                <Text size="xs" c="dimmed">
                  Usados por último:
                </Text>
                {recent.map((id) => (
                  <Button key={id} size="compact-sm" variant="default" leftSection={<AppIcon app={id} size={16} />} onClick={() => open(id)}>
                    {APPS.find((a) => a.id === id)!.name}
                  </Button>
                ))}
              </Group>
            )}
          </Group>
        )}

        {q && apps.length === 0 && (
          <Text c="dimmed" size="sm">
            Nenhum app instalado com esse nome.{' '}
            {org.canManage && <Link to={`/o/${org.key}/aplicativos`}>Procurar na loja</Link>}
          </Text>
        )}

        {installedApps.length === 0 && (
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

        {sections.map((section) => (
          <Stack key={section.title ?? 'all'} gap="sm">
            {section.title && (
              <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                {section.title}
              </Text>
            )}
            {renderApps(section.list)}
          </Stack>
        ))}
      </Stack>

    </GridPage>
  );
}

