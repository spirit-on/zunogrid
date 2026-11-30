import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Group,
  List,
  Menu,
  Modal,
  ActionIcon,
  NavLink,
  Select,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCheck, IconClockHour4, IconDotsVertical, IconInfoCircle, IconLayoutGrid, IconList, IconPackage, IconSearch, IconTrash } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { APP_BUNDLES, APP_CATEGORIES, APP_DATA_SUMMARY, APP_DEPENDENTS, APP_REMOVAL_DAYS, APP_REQUIRES, APPS, type AppBundle, type AppCategory, type AppDefinition, type AppId } from '@smarthub/shared';
import { api, errorMessage } from '../api';
import { useSession } from '../auth/useAuth';
import { EntityAvatar } from '../components/EntityAvatar';
import { GridPage } from '../components/GridPage';
import { HeaderTitle } from '../components/HeaderTitle';
import { useOrganizations } from '../orgs/OrganizationsProvider';
import { useOrg } from '../orgs/OrgLayout';
import { AppIcon } from './AppIcon';
import { SoonBadge } from './SoonBadge';
import classes from './apps.module.css';

type StatusFilter = 'all' | 'installed' | 'available';
const STATUS_LABELS: Record<StatusFilter, string> = { all: 'Tudo', installed: 'Instalados', available: 'Não instalados' };

const VIEW_KEY = 'smarthub.store.view';
const appById = (id: AppId) => APPS.find((a) => a.id === id)!;

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Loja de aplicativos da organização (#/o/:orgKey/aplicativos). Todos os membros veem o catálogo;
 * instalar e desinstalar (ligar/desligar o app na org) é de quem gerencia a org.
 */
export function AppStorePage() {
  const { token } = useSession();
  const { org } = useOrg();
  const { upsert } = useOrganizations();
  const isMobile = useMediaQuery('(max-width: 36em)');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [category, setCategory] = useState<AppCategory | 'all'>('all');
  const [busy, setBusy] = useState<AppId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<AppDefinition | null>(null);
  const [uninstalling, setUninstalling] = useState<AppDefinition | null>(null);
  const [bundle, setBundle] = useState<AppBundle | null>(null);
  const [view, setViewState] = useState<'cards' | 'list'>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'));
  const setView = (v: 'cards' | 'list') => {
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  };

  const installed = (id: AppId) => org.apps.includes(id);
  /** Desinstalado com dados à espera de serem apagados (reinstalar no prazo devolve tudo). */
  const removalOf = (id: AppId) => (org.appRemovals ?? {})[id] ?? null;
  const byStatus = (app: AppDefinition, s: StatusFilter) => s === 'all' || (s === 'installed') === installed(app.id);

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return APPS.filter(
      (app) =>
        byStatus(app, status) &&
        (category === 'all' || app.category === category) &&
        (!q || normalize(`${app.name} ${app.description} ${app.details}`).includes(q)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, category, org.apps]);

  const categoryCount = (id: AppCategory) => APPS.filter((a) => a.category === id && byStatus(a, status)).length;
  const statusCount = (s: StatusFilter) => APPS.filter((a) => byStatus(a, s)).length;

  /** Liga/desliga apps; ligar leva junto o que o app precisa (`APP_REQUIRES`, o servidor faz o mesmo). */
  const change = async (ids: AppId[], on: boolean) => {
    setBusy(ids[0]!);
    setError(null);
    try {
      const target = new Set(ids);
      if (on) for (const id of ids) for (const need of APP_REQUIRES[id] ?? []) target.add(need);
      const next = APPS.filter((a) => (target.has(a.id) ? on : installed(a.id))).map((a) => a.id);
      upsert(await api.setOrgApps(token, org.id, next));
      setUninstalling(null);
      setBundle(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const setInstalled = (app: AppDefinition, on: boolean) => change([app.id], on);
  const missingOf = (b: AppBundle) => b.apps.filter((id) => !installed(id) && appById(id).status === 'ready');
  const showBundles = org.canManage && status !== 'installed' && category === 'all' && !query.trim();

  const actions = (app: AppDefinition, inModal = false) => {
    const isOn = installed(app.id);
    return (
      <Group gap="xs" justify="space-between" className={classes.storeActions}>
        {isOn && (org.blockedApps ?? []).includes(app.id) ? (
          <Text size="xs" c="dimmed">
            Sem acesso pelo seu perfil.
          </Text>
        ) : isOn ? (
          <Button component={Link} to={`/o/${org.key}/${app.id}`} variant="light" aria-label={`Abrir ${app.name}`}>
            Abrir
          </Button>
        ) : org.canManage ? (
          <Button onClick={() => setInstalled(app, true)} loading={busy === app.id} aria-label={`${removalOf(app.id) ? 'Reinstalar' : 'Instalar'} ${app.name}`}>
            {removalOf(app.id) ? 'Reinstalar' : 'Instalar'}
          </Button>
        ) : (
          <Text size="xs" c="dimmed">
            Peça a quem gerencia a org para instalar.
          </Text>
        )}
        {inModal ? (
          isOn &&
          org.canManage && (
            <Button variant="subtle" color="red" onClick={() => setUninstalling(app)}>
              Desinstalar
            </Button>
          )
        ) : (
          <Button variant="default" onClick={() => setDetails(app)} aria-label={`Saiba mais sobre ${app.name}`}>
            Saiba mais
          </Button>
        )}
      </Group>
    );
  };

  const statusNav = (Object.keys(STATUS_LABELS) as StatusFilter[]).map((s) => (
    <NavLink
      key={s}
      label={STATUS_LABELS[s]}
      active={status === s}
      onClick={() => setStatus(s)}
      rightSection={<Text size="xs" c="dimmed">{statusCount(s)}</Text>}
      className={classes.navLink}
    />
  ));
  const categoryNav = [
    <NavLink key="all" label="Tudo" active={category === 'all'} onClick={() => setCategory('all')} className={classes.navLink} />,
    ...APP_CATEGORIES.map((c) => (
      <NavLink
        key={c.id}
        label={c.name}
        active={category === c.id}
        onClick={() => setCategory(c.id)}
        rightSection={<Text size="xs" c="dimmed">{categoryCount(c.id)}</Text>}
        className={classes.navLink}
      />
    )),
  ];

  return (
    <GridPage
      left={
        <HeaderTitle back={{ to: `/o/${org.key}`, label: 'Apps' }} icon={<EntityAvatar entity={org} size={28} />} title={org.name} />
      }
    >
      <Stack gap="lg">
        <Group justify="space-between" align="flex-end" gap="md">
          <div>
            <Title order={2}>Aplicativos</Title>
            <Text c="dimmed" size="sm" mt={4}>
              {org.canManage
                ? 'Instale os apps que a organização usa. Eles aparecem para todos os membros.'
                : 'Os apps disponíveis para a organização.'}
            </Text>
          </div>
          <TextInput
            className={classes.storeSearch}
            placeholder="Buscar aplicativo…"
            aria-label="Buscar aplicativo"
            leftSection={<IconSearch size={16} />}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </Group>

        {/* Celular: os filtros da barra lateral viram dois selects. */}
        <SimpleGrid cols={2} spacing="sm" hiddenFrom="md">
          <Select
            aria-label="Mostrar"
            data={(Object.keys(STATUS_LABELS) as StatusFilter[]).map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
            value={status}
            onChange={(v) => setStatus((v as StatusFilter) ?? 'all')}
            allowDeselect={false}
          />
          <Select
            aria-label="Categoria"
            data={[{ value: 'all', label: 'Todas as categorias' }, ...APP_CATEGORIES.map((c) => ({ value: c.id, label: c.name }))]}
            value={category}
            onChange={(v) => setCategory((v as AppCategory | 'all') ?? 'all')}
            allowDeselect={false}
          />
        </SimpleGrid>

        {error && (
          <Alert color="red" variant="light" role="alert" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {showBundles && (
          <Stack gap="xs">
            <Group gap={6}>
              <IconPackage size={18} />
              <Text fw={600}>Pacotes</Text>
              <Text size="sm" c="dimmed">
                instale vários apps de uma vez
              </Text>
            </Group>
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 5 }} spacing="sm">
              {APP_BUNDLES.map((b) => {
                const missing = missingOf(b);
                return (
                  <Card key={b.id} withBorder radius="sm" p="sm" className={classes.bundleCard}>
                    <Text fw={600}>{b.name}</Text>
                    <Text size="xs" c="dimmed" lineClamp={2}>
                      {b.description}
                    </Text>
                    <Group gap={4} my={6}>
                      {b.apps.map((id) => (
                        <Box key={id} className={classes.bundleIcon} data-on={installed(id) || undefined} title={appById(id).name}>
                          <AppIcon app={id} size={24} />
                        </Box>
                      ))}
                    </Group>
                    {missing.length === 0 ? (
                      <Badge variant="light" color="teal" leftSection={<IconCheck size={12} />} style={{ alignSelf: 'flex-start' }}>
                        Tudo instalado
                      </Badge>
                    ) : (
                      <Button variant="light" size="sm" onClick={() => setBundle(b)} loading={!!busy && bundle?.id === b.id}>
                        {missing.length === b.apps.length ? `Instalar pacote (${missing.length})` : `Instalar o que falta (${missing.length})`}
                      </Button>
                    )}
                  </Card>
                );
              })}
            </SimpleGrid>
          </Stack>
        )}

        <Group justify="flex-end" mb={-8}>
          <SegmentedControl
            size="xs"
            value={view}
            onChange={(v) => setView(v as 'cards' | 'list')}
            data={[
              { value: 'cards', label: <IconLayoutGrid size={16} aria-label="Cartões" /> },
              { value: 'list', label: <IconList size={16} aria-label="Lista" /> },
            ]}
          />
        </Group>

        <div className={classes.storeLayout}>
          <Box component="nav" aria-label="Filtros" visibleFrom="md" className={classes.storeNav}>
            <Text className={classes.navTitle}>Aplicativos</Text>
            {statusNav}
            <Text className={classes.navTitle} mt="lg">
              Categorias
            </Text>
            {categoryNav}
          </Box>

          <div style={{ minWidth: 0 }}>
            {visible.length === 0 ? (
              <Text c="dimmed" size="sm" ta="center" py="xl">
                Nenhum aplicativo encontrado.
              </Text>
            ) : view === 'list' ? (
              <Card withBorder radius="sm" p={0}>
                {visible.map((app) => (
                  <div key={app.id} className={classes.storeRow}>
                    <Box className={classes.bundleIcon} data-on>
                      <AppIcon app={app.id} size={28} />
                    </Box>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Group gap={6} wrap="nowrap">
                        <Text fw={600} size="sm" truncate>
                          {app.name}
                        </Text>
                        {app.status === 'soon' && <SoonBadge />}
                        {installed(app.id) && <IconCheck size={14} color="var(--mantine-color-teal-6)" aria-label="Instalado" />}
                      </Group>
                      <Text size="xs" c="dimmed" truncate>
                        {removalOf(app.id) ? `Dados apagados em ${formatDate(removalOf(app.id)!)}` : app.description}
                      </Text>
                    </div>
                    <Group gap={4} wrap="nowrap">
                      {installed(app.id) && (org.blockedApps ?? []).includes(app.id) ? (
                        <Text size="xs" c="dimmed">
                          Sem acesso
                        </Text>
                      ) : installed(app.id) ? (
                        <Button size="sm" variant="light" component={Link} to={`/o/${org.key}/${app.id}`}>
                          Abrir
                        </Button>
                      ) : (
                        org.canManage && (
                          <Button size="sm" onClick={() => setInstalled(app, true)} loading={busy === app.id}>
                            {removalOf(app.id) ? 'Reinstalar' : 'Instalar'}
                          </Button>
                        )
                      )}
                      <ActionIcon variant="subtle" color="gray" size={40} onClick={() => setDetails(app)} aria-label={`Saiba mais sobre ${app.name}`}>
                        <IconInfoCircle size={20} />
                      </ActionIcon>
                    </Group>
                  </div>
                ))}
              </Card>
            ) : (
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }} spacing="md">
                {visible.map((app) => (
                  <Card key={app.id} withBorder radius="sm" p="md" className={classes.storeCard} data-app={app.id}>
                    <Group align="flex-start" gap="md" wrap="nowrap" style={{ flex: 1 }}>
                      <Box className={classes.iconBox}>
                        <AppIcon app={app.id} size={40} />
                      </Box>
                      <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                        <Group gap={6} wrap="nowrap" pr={installed(app.id) && org.canManage ? 36 : 0}>
                          <Text fw={600} truncate>
                            {app.name}
                          </Text>
                          {app.status === 'soon' && <SoonBadge />}
                        </Group>
                        <Text size="sm" c="dimmed" lineClamp={2}>
                          {app.description}
                        </Text>
                        {removalOf(app.id) && (
                          <Text size="xs" c="orange.8" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <IconClockHour4 size={14} aria-hidden="true" />
                            Dados apagados em {formatDate(removalOf(app.id)!)}. Reinstalar recupera tudo.
                          </Text>
                        )}
                        {installed(app.id) && (
                          <Badge
                            variant="light"
                            color="teal"
                            radius="sm"
                            leftSection={<IconCheck size={12} />}
                            style={{ alignSelf: 'flex-start' }}
                          >
                            Instalado
                          </Badge>
                        )}
                      </Stack>
                    </Group>
                    {actions(app)}
                    {installed(app.id) && org.canManage && (
                      <Menu position="bottom-end" withinPortal>
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            className={`${classes.cardMenu} touch-target`}
                            aria-label={`Mais opções de ${app.name}`}
                          >
                            <IconDotsVertical size={18} />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setUninstalling(app)}>
                            Desinstalar
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    )}
                  </Card>
                ))}
              </SimpleGrid>
            )}
          </div>
        </div>
      </Stack>

      {/* Saiba mais */}
      <Modal
        opened={!!details}
        onClose={() => setDetails(null)}
        title={null}
        fullScreen={isMobile}
        radius="sm"
        centered
        size="lg"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        {details && (
          <Stack gap="md">
            <Group gap="md" wrap="nowrap">
              <Box className={classes.tileIcon}>
                <AppIcon app={details.id} size={44} />
              </Box>
              <div style={{ minWidth: 0 }}>
                <Group gap={6}>
                  <Title order={3}>{details.name}</Title>
                  {details.status === 'soon' && <SoonBadge />}
                </Group>
                <Text size="sm" c="dimmed">
                  {APP_CATEGORIES.find((c) => c.id === details.category)?.name}
                </Text>
              </div>
            </Group>
            <Text>{details.details}</Text>
            <div>
              <Text fw={600} size="sm" mb={6}>
                {details.status === 'soon' ? 'O que vai ter' : 'O que tem'}
              </Text>
              <List spacing={6} size="sm" icon={<IconCheck size={16} color="var(--mantine-color-teal-6)" />}>
                {details.features.map((f) => (
                  <List.Item key={f}>{f}</List.Item>
                ))}
              </List>
            </div>
            {details.status === 'soon' && (
              <Text size="sm" c="dimmed">
                Ainda em construção. Instalado, ele já aparece no menu com um aviso de "em breve".
              </Text>
            )}
            {actions(details, true)}
          </Stack>
        )}
      </Modal>

      {/* Confirmação do pacote */}
      <Modal opened={!!bundle} onClose={() => setBundle(null)} title={`Instalar ${bundle?.name ?? ''}?`} centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
        {bundle && (
          <Stack gap="md">
            <Text size="sm">Estes apps passam a aparecer para todos os membros de {org.name}:</Text>
            <Stack gap={6}>
              {missingOf(bundle).map((id) => (
                <Group key={id} gap="sm" wrap="nowrap">
                  <AppIcon app={id} size={28} />
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" fw={600}>
                      {appById(id).name}
                    </Text>
                    <Text size="xs" c="dimmed" truncate>
                      {appById(id).description}
                    </Text>
                  </div>
                </Group>
              ))}
            </Stack>
            {bundle.apps.some((id) => appById(id).status === 'soon') && (
              <Text size="xs" c="dimmed">
                Os apps &quot;em breve&quot; do pacote ficam de fora até ficarem prontos.
              </Text>
            )}
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={() => setBundle(null)} disabled={!!busy}>
                Cancelar
              </Button>
              <Button loading={!!busy} onClick={() => void change(missingOf(bundle), true)}>
                Instalar {missingOf(bundle).length} {missingOf(bundle).length === 1 ? 'app' : 'apps'}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Confirmação de desinstalar */}
      <Modal
        opened={!!uninstalling}
        onClose={() => setUninstalling(null)}
        title={`Desinstalar ${uninstalling?.name ?? ''}?`}
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">
            {uninstalling?.name} sai do menu de todos os membros de {org.name}.
          </Text>
          {uninstalling && (
            <Alert color="red" variant="light" title={`Os dados serão apagados em ${formatDate(new Date(Date.now() + APP_REMOVAL_DAYS * 86_400_000).toISOString())}`}>
              Daqui a {APP_REMOVAL_DAYS} dias, apagamos de vez {APP_DATA_SUMMARY[uninstalling.id] ?? 'os dados do app'}. Até lá, reinstalar
              recupera tudo.
            </Alert>
          )}
          {uninstalling && APP_DEPENDENTS[uninstalling.id] && (
            <Text size="sm" c="dimmed">
              {APP_DEPENDENTS[uninstalling.id]}
            </Text>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setUninstalling(null)} disabled={!!busy}>
              Cancelar
            </Button>
            <Button color="red" loading={!!busy} onClick={() => uninstalling && setInstalled(uninstalling, false).then(() => setDetails(null))}>
              Desinstalar
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}
