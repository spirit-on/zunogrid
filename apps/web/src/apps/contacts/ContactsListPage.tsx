import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Checkbox,
  Group,
  Menu,
  SegmentedControl,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { IconAdjustmentsHorizontal, IconPlus, IconSearch, IconTags } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { onlyDigits, type ContactSummary } from '@smarthub/shared';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { COLUMNS, COLUMNS_KEY, DEFAULT_COLUMNS } from './columns';
import { ContactAvatar } from './ContactAvatar';
import { useContacts } from './ContactsLayout';
import { TagBadges } from '../../components/tags/TagBadges';
import { TagsManagerModal } from './TagsManagerModal';
import classes from './contacts.module.css';

const PAGE = 50;
type KindFilter = 'ALL' | 'PERSON' | 'COMPANY';

/** Busca sem acento e sem maiúsculas; números também casam sem pontuação (CPF, telefone, CEP). */
const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function matches(contact: ContactSummary, query: string, digits: string): boolean {
  const haystack = fold(
    [contact.name, contact.email, contact.companyName ?? '', contact.jobTitle, contact.city, contact.phone].join(' '),
  );
  if (haystack.includes(query)) return true;
  return digits.length >= 3 && [contact.document, onlyDigits(contact.phone), contact.zip].some((v) => v.includes(digits));
}

/** App Contatos: lista (#/o/:orgKey/contatos). Tabela no desktop, cards no celular. */
export function ContactsListPage() {
  const navigate = useNavigate();
  const { org } = useOrg();
  const contactsRole = useAppRole('contatos');
  const { contacts, tags } = useContacts();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('ALL');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [managingTags, setManagingTags] = useState(false);
  const [columns, setColumns] = useLocalStorage<string[]>({
    key: COLUMNS_KEY,
    defaultValue: DEFAULT_COLUMNS,
    getInitialValueInEffect: false,
  });

  const all = contacts.state.status === 'ready' ? contacts.state.data : [];
  const tagList = tags.state.status === 'ready' ? tags.state.data : [];
  const filtered = useMemo(() => {
    const q = fold(query.trim());
    const digits = onlyDigits(query);
    return all.filter(
      (c) =>
        (kind === 'ALL' || c.kind === kind) &&
        (!tagFilter || c.tagIds.includes(tagFilter)) &&
        (!q || matches(c, q, digits)),
    );
  }, [all, query, kind, tagFilter]);
  const visible = filtered.slice(0, limit);
  const shownColumns = COLUMNS.filter((col) => columns.includes(col.id));
  const toggleColumn = (id: string) =>
    setColumns((current) => (current.includes(id) ? current.filter((c) => c !== id) : [...current, id]));
  const contactUrl = (c: ContactSummary) => `/o/${org.key}/contatos/${c.id}`;
  const resetLimit = () => setLimit(PAGE);

  return (
    <GridPage
      left={
        <HeaderTitle
          back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }}
          icon={<EntityAvatar entity={org} size={28} />}
          title={org.name}
        />
      }
    >
      <Stack gap="md">
        <Group justify="space-between" gap="sm" wrap="nowrap">
          <Title order={2}>Contatos</Title>
          <Group gap="xs" wrap="nowrap">
            {contactsRole.can('ADMIN') && (
              <Tooltip label="Marcadores" withArrow>
                <ActionIcon
                  variant="default"
                  size={42}
                  aria-label="Gerenciar marcadores"
                  onClick={() => setManagingTags(true)}
                >
                  <IconTags size={18} />
                </ActionIcon>
              </Tooltip>
            )}
            {contactsRole.can('EDITOR') && (
              <Button
                component={Link}
                to={`/o/${org.key}/contatos/novo`}
                leftSection={<IconPlus size={18} />}
                px={{ base: 'sm', xs: 'lg' }}
              >
                Novo
              </Button>
            )}
          </Group>
        </Group>

        <div className={classes.toolbar}>
          <TextInput
            className={classes.search}
            placeholder="Buscar por nome, e-mail, telefone, CPF/CNPJ…"
            aria-label="Buscar contatos"
            leftSection={<IconSearch size={16} />}
            value={query}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              resetLimit();
            }}
          />
          <SegmentedControl
            value={kind}
            onChange={(v) => {
              setKind(v as KindFilter);
              resetLimit();
            }}
            aria-label="Tipo de contato"
            data={[
              { value: 'ALL', label: 'Todos' },
              { value: 'PERSON', label: 'Pessoas' },
              { value: 'COMPANY', label: 'Empresas' },
            ]}
          />
          {tagList.length > 0 && (
            <Select
              className={classes.tagFilter}
              placeholder="Marcador"
              aria-label="Filtrar por marcador"
              data={tagList.map((t) => ({ value: t.id, label: t.name }))}
              value={tagFilter}
              onChange={(v) => {
                setTagFilter(v);
                resetLimit();
              }}
              clearable
              searchable
            />
          )}
        </div>

        {contacts.state.status === 'loading' && <Skeleton height={240} radius="sm" />}
        {contacts.state.status === 'error' && (
          <Alert color="red" variant="light" title="Não foi possível carregar os contatos">
            <Stack gap="sm" align="flex-start">
              <Text size="sm">{contacts.state.message}</Text>
              <Button variant="default" onClick={contacts.reload}>
                Tentar de novo
              </Button>
            </Stack>
          </Alert>
        )}

        {contacts.state.status === 'ready' && all.length === 0 && (
          <Card withBorder radius="sm" p="xl">
            <Stack align="center" ta="center" gap="sm">
              <Title order={3}>Nenhum contato ainda</Title>
              <Text c="dimmed" size="sm" maw={360}>
                Cadastre pessoas e empresas com quem {org.name} se relaciona: clientes, fornecedores, parceiros.
              </Text>
              {contactsRole.can('EDITOR') && (
                <Button component={Link} to={`/o/${org.key}/contatos/novo`} leftSection={<IconPlus size={18} />} mt="xs">
                  Criar contato
                </Button>
              )}
            </Stack>
          </Card>
        )}

        {contacts.state.status === 'ready' && all.length > 0 && (
          <>
            <Group justify="space-between" gap="xs">
              <Text size="sm" c="dimmed">
                {filtered.length === all.length
                  ? `${all.length} contato${all.length === 1 ? '' : 's'}`
                  : `${filtered.length} de ${all.length} contatos`}
              </Text>
              <Menu position="bottom-end" closeOnItemClick={false} width={220}>
                <Menu.Target>
                  <Button
                    variant="subtle"
                    color="gray"
                    visibleFrom="sm"
                    leftSection={<IconAdjustmentsHorizontal size={16} />}
                  >
                    Colunas
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  {COLUMNS.map((col) => (
                    <Menu.Item key={col.id} onClick={() => toggleColumn(col.id)}>
                      {/* Só visual: o clique é do item do menu (com o checkbox clicável, o clique contaria duas vezes). */}
                      <Checkbox
                        label={col.label}
                        checked={columns.includes(col.id)}
                        readOnly
                        size="sm"
                        tabIndex={-1}
                        style={{ pointerEvents: 'none' }}
                      />
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            </Group>

            {filtered.length === 0 && (
              <Text c="dimmed" size="sm" ta="center" py="xl">
                Nenhum contato encontrado com esses filtros.
              </Text>
            )}

            {filtered.length > 0 && (
              <>
                {/* Desktop: tabela */}
                <Card withBorder radius="sm" p={0} visibleFrom="sm">
                  <Table.ScrollContainer minWidth={640}>
                    <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md" className={classes.table}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th miw={220}>Nome</Table.Th>
                          {shownColumns.map((col) => (
                            <Table.Th key={col.id} miw={col.width}>
                              {col.label}
                            </Table.Th>
                          ))}
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {visible.map((c) => (
                          <Table.Tr key={c.id} className={classes.row} onClick={() => navigate(contactUrl(c))}>
                            <Table.Td>
                              <Group gap="sm" wrap="nowrap">
                                <ContactAvatar contact={c} size={32} />
                                <Link to={contactUrl(c)} className={classes.nameLink} onClick={(e) => e.stopPropagation()}>
                                  {c.name}
                                </Link>
                              </Group>
                            </Table.Td>
                            {shownColumns.map((col) => (
                              <Table.Td key={col.id} maw={260}>
                                {col.render(c, tagList)}
                              </Table.Td>
                            ))}
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </Table.ScrollContainer>
                </Card>

                {/* Celular: cards */}
                <Stack gap="xs" hiddenFrom="sm">
                  {visible.map((c) => (
                    <UnstyledButton
                      key={c.id}
                      component={Link}
                      to={contactUrl(c)}
                      className={classes.mobileCard}
                      aria-label={`Abrir ${c.name}`}
                    >
                      <ContactAvatar contact={c} size={40} />
                      <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={600} truncate>
                          {c.name}
                        </Text>
                        {(c.companyName || c.jobTitle) && (
                          <Text size="sm" c="dimmed" truncate>
                            {[c.jobTitle, c.companyName].filter(Boolean).join(' · ')}
                          </Text>
                        )}
                        {(c.email || c.phone) && (
                          <Text size="sm" c="dimmed" truncate>
                            {c.phone || c.email}
                          </Text>
                        )}
                        <TagBadges ids={c.tagIds} tags={tagList} />
                      </Stack>
                    </UnstyledButton>
                  ))}
                </Stack>

                {filtered.length > visible.length && (
                  <Button variant="default" onClick={() => setLimit((l) => l + PAGE)} mx="auto">
                    Mostrar mais ({filtered.length - visible.length})
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </Stack>

      <TagsManagerModal opened={managingTags} onClose={() => setManagingTags(false)} />
    </GridPage>
  );
}
