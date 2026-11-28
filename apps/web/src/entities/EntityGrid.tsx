import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Group,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import {
  IconCheck,
  IconChevronRight,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSettings,
} from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import type { EntityInput } from '@smarthub/shared';
import { EntityAvatar, type AvatarEntity } from '../components/EntityAvatar';
import { Isotype } from '../components/Isotype';
import type { LoadState } from './useList';
import { EntityFormModal } from './EntityFormModal';
import type { EntityLabels } from './labels';
import classes from './EntityGrid.module.css';
import { useGridView, ViewToggle, type GridView } from './view';

/** A partir de quantos itens aparece a busca. */
const SEARCH_THRESHOLD = 9;
const GRID_COLS = { base: 3, xs: 4, sm: 5, md: 6, xl: 8 };
const CARD_COLS = { base: 1, xs: 2, md: 3, xl: 4 };


const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
function updatedLabel(iso: string | undefined) {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? `Atualizado em ${dateFormat.format(date)}` : null;
}

type Item = AvatarEntity & { id: string; updatedAt?: string };

interface Props<T extends Item> {
  labels: EntityLabels;
  state: LoadState<T[]>;
  reload(): void;
  /** Pode criar e editar (mostra "+" e "Gerenciar"). */
  canManage: boolean;
  onOpen(item: T): void;
  create(input: EntityInput): Promise<T>;
  update(item: T, input: EntityInput): Promise<T>;
  onSaved(item: T): void;
  /** Ações extras ao lado de "Gerenciar" (ex.: "Membros"). */
  actions?: ReactNode;
  /** Selos extras no card (ex.: papel do usuário na organização). */
  renderBadges?(item: T): ReactNode;
}

/**
 * Lista de organizações ou projetos em duas visões (a escolha fica salva no navegador):
 * - cards (padrão): logo, nome, chave e data; quem gerencia edita pelo lápis de cada card;
 * - ícones, estilo "apps" do Odoo: quem gerencia edita no modo "Gerenciar" (tocar no bloco abre o formulário).
 * Nada depende de hover, então funciona igual no celular.
 */
export function EntityGrid<T extends Item>({
  labels,
  state,
  reload,
  canManage,
  onOpen,
  create,
  update,
  onSaved,
  actions,
  renderBadges,
}: Props<T>) {
  const [view, setView] = useGridView();
  const [managing, setManaging] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ opened: boolean; item: T | null }>({ opened: false, item: null });

  const openCreate = () => setForm({ opened: true, item: null });
  const closeForm = () => setForm((f) => ({ ...f, opened: false }));

  const items = state.status === 'ready' ? state.data : [];
  const normalized = query.trim().toLowerCase();
  const visible = normalized
    ? items.filter((i) => i.name.toLowerCase().includes(normalized) || i.key.toLowerCase().includes(normalized))
    : items;

  const openEdit = (item: T) => setForm({ opened: true, item });
  const handleTile = (item: T) => (managing ? openEdit(item) : onOpen(item));
  const isIcons = view === 'icons';
  // "Gerenciar" só existe na visão de ícones; nos cards, o lápis fica sempre à mão.
  const showManageToggle = isIcons && canManage && items.length > 0;
  const changeView = (value: GridView) => {
    setView(value);
    setManaging(false);
  };

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Title order={2}>{labels.plural}</Title>
            <Text c="dimmed" size="sm" mt={4}>
              {managing ? 'Toque para editar.' : labels.choose}
            </Text>
          </div>
          <ViewToggle value={view} onChange={changeView} />
        </Group>
        {(actions || showManageToggle) && (
          <Group gap="xs" className={classes.actions}>
            {!managing && actions}
            {showManageToggle && (
              <Button
                variant={managing ? 'filled' : 'default'}
                leftSection={managing ? <IconCheck size={16} /> : <IconSettings size={16} />}
                onClick={() => setManaging((m) => !m)}
              >
                {managing ? 'Concluir' : 'Gerenciar'}
              </Button>
            )}
          </Group>
        )}
      </Stack>

      {items.length >= SEARCH_THRESHOLD && (
        <TextInput
          placeholder={labels.search}
          aria-label={labels.search}
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}

      {state.status === 'loading' && !isIcons && (
        <SimpleGrid cols={CARD_COLS} spacing="md">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} height={92} radius="sm" />
          ))}
        </SimpleGrid>
      )}

      {state.status === 'loading' && isIcons && (
        <SimpleGrid cols={GRID_COLS} spacing={{ base: 'sm', sm: 'lg' }} verticalSpacing="lg">
          {Array.from({ length: 6 }, (_, i) => (
            <Stack key={i} align="center" gap={8}>
              <Skeleton height={64} width={64} radius={10} />
              <Skeleton height={10} width="70%" />
            </Stack>
          ))}
        </SimpleGrid>
      )}

      {state.status === 'error' && (
        <Alert color="red" variant="light" title="Não foi possível carregar">
          <Stack gap="sm" align="flex-start">
            <Text size="sm">{state.message}</Text>
            <Button variant="default" onClick={reload}>
              Tentar de novo
            </Button>
          </Stack>
        </Alert>
      )}

      {state.status === 'ready' && items.length === 0 && (
        <Center py={48}>
          <Stack align="center" gap="sm" maw={340} ta="center">
            <Isotype size={56} />
            <Title order={3}>{labels.emptyTitle}</Title>
            <Text c="dimmed" size="sm">
              {canManage ? labels.emptyManager : labels.emptyMember}
            </Text>
            {canManage && (
              <Button mt="xs" leftSection={<IconPlus size={18} />} onClick={openCreate}>
                {labels.createAction}
              </Button>
            )}
          </Stack>
        </Center>
      )}

      {state.status === 'ready' && items.length > 0 && (
        <>
          {visible.length === 0 && (
            <Text c="dimmed" size="sm" ta="center" py="xl">
              {labels.notFound} para “{query.trim()}”.
            </Text>
          )}
          {!isIcons && (
            <SimpleGrid cols={CARD_COLS} spacing="md">
              {visible.map((item) => (
                <Card key={item.id} withBorder radius="sm" p={0} className={classes.card}>
                  <UnstyledButton className={classes.cardMain} onClick={() => onOpen(item)} aria-label={`Abrir ${item.name}`}>
                    <EntityAvatar entity={item} size={52} />
                    <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={600} lineClamp={2} className={classes.name} pr={canManage ? 36 : 0}>
                        {item.name}
                      </Text>
                      <Group gap={6}>
                        <Badge variant="light" color="gray" radius="sm" className={classes.keyBadge}>
                          {item.key}
                        </Badge>
                        {renderBadges?.(item)}
                      </Group>
                      {updatedLabel(item.updatedAt) && (
                        <Text size="xs" c="dimmed">
                          {updatedLabel(item.updatedAt)}
                        </Text>
                      )}
                    </Stack>
                    {!canManage && <IconChevronRight size={18} className={classes.chevron} aria-hidden="true" />}
                  </UnstyledButton>
                  {canManage && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="lg"
                      className={`touch-target ${classes.cardEdit}`}
                      aria-label={`Editar ${item.name}`}
                      onClick={() => openEdit(item)}
                    >
                      <IconPencil size={18} />
                    </ActionIcon>
                  )}
                </Card>
              ))}
              {canManage && !normalized && (
                <UnstyledButton className={classes.addCard} onClick={openCreate} aria-label={labels.create}>
                  <IconPlus size={22} stroke={1.75} />
                  <Text fw={500}>{labels.create}</Text>
                </UnstyledButton>
              )}
            </SimpleGrid>
          )}

          {isIcons && (
          <SimpleGrid cols={GRID_COLS} spacing={{ base: 'sm', sm: 'lg' }} verticalSpacing="lg">
            {visible.map((item) => (
              <UnstyledButton
                key={item.id}
                className={classes.tile}
                data-managing={managing || undefined}
                onClick={() => handleTile(item)}
                aria-label={managing ? `Editar ${item.name}` : `Abrir ${item.name}`}
              >
                <Box className={classes.icon}>
                  <EntityAvatar entity={item} size={64} />
                  {managing && (
                    <span className={classes.editBadge} aria-hidden="true">
                      <IconPencil size={14} stroke={2.25} />
                    </span>
                  )}
                </Box>
                <Text size="sm" fw={500} ta="center" lineClamp={2} className={classes.name}>
                  {item.name}
                </Text>
              </UnstyledButton>
            ))}
            {canManage && !normalized && (
              <UnstyledButton className={classes.tile} onClick={openCreate} aria-label={labels.create}>
                <Box className={classes.addIcon}>
                  <IconPlus size={28} stroke={1.75} />
                </Box>
                <Text size="sm" fw={500} ta="center" c="dimmed" className={classes.name}>
                  {labels.create}
                </Text>
              </UnstyledButton>
            )}
          </SimpleGrid>
          )}
        </>
      )}

      <EntityFormModal
        opened={form.opened}
        labels={labels}
        entity={form.item}
        save={(input) => (form.item ? update(form.item, input) : create(input))}
        onClose={closeForm}
        onSaved={(saved) => {
          onSaved(saved);
          closeForm();
        }}
      />
    </Stack>
  );
}

