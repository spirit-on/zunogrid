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
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCheck, IconClockHour4, IconDotsVertical, IconSearch, IconTrash } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { APP_CATEGORIES, APP_DATA_SUMMARY, APP_DEPENDENTS, APP_REMOVAL_DAYS, APPS, type AppCategory, type AppDefinition, type AppId } from '@smarthub/shared';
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

  const setInstalled = async (app: AppDefinition, on: boolean) => {
    setBusy(app.id);
    setError(null);
    try {
      const next = APPS.filter((a) => (a.id === app.id ? on : installed(a.id))).map((a) => a.id);
      upsert(await api.setOrgApps(token, org.id, next));
      setUninstalling(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const actions = (app: AppDefinition, inModal = false) => {
    const isOn = installed(app.id);
    return (
      <Group gap="xs" justify="space-between" className={classes.storeActions}>
        {isOn ? (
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
