import { ActionIcon, Alert, Button, Group, Menu, Modal, ScrollArea, Select, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconChevronRight, IconDots, IconFileText, IconLock, IconPlus, IconSearch, IconTrash, IconArrowsMove, IconBuilding } from '@tabler/icons-react';
import { useMemo, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DOC_UNTITLED, type DocItem } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { childrenMap, descendantIds, useDocTree } from './useDocTree';
import classes from './docs.module.css';

const EXPANDED_KEY = (orgId: string) => `smarthub.docs.expanded.${orgId}`;

function loadExpanded(orgId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY(orgId)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Arrastar só com mouse (no toque, o menu "Mover para…"). */
const finePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;

type Drop = { targetId: string; where: 'before' | 'inside' };

/** Árvore de páginas: seções Organização e Privado, busca por título, criar, mover e excluir. */
export function DocsTree({ onNavigate }: { onNavigate?: () => void }) {
  const tree = useDocTree();
  const { org } = useOrg();
  const canEdit = useAppRole('documentos').can('EDITOR');
  const navigate = useNavigate();
  const { itemId } = useParams();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(() => loadExpanded(org.id));
  const [moving, setMoving] = useState<DocItem | null>(null);
  const [deleting, setDeleting] = useState<DocItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  const items = tree.state.status === 'ready' ? tree.state.items : [];
  const children = useMemo(() => childrenMap(items), [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const toggle = (id: string, open?: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      try {
        localStorage.setItem(EXPANDED_KEY(org.id), JSON.stringify([...next]));
      } catch {
        // sem localStorage: só não lembra
      }
      return next;
    });
  };

  const go = (id: string) => {
    navigate(`/o/${org.key}/documentos/${id}`);
    onNavigate?.();
  };

  const create = async (parentId: string | null, isPrivate: boolean) => {
    setError(null);
    try {
      const item = await tree.create({ parentId, private: isPrivate });
      if (parentId) toggle(parentId, true);
      go(item.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const move = async (item: DocItem, parentId: string | null, beforeId: string | null, isPrivate: boolean) => {
    setError(null);
    try {
      await tree.move(item.id, parentId, beforeId, isPrivate);
      if (parentId) toggle(parentId, true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const onDrop = (event: DragEvent, target: DocItem) => {
    event.preventDefault();
    const source = dragging ? byId.get(dragging) : null;
    const where = drop?.where ?? 'before';
    setDragging(null);
    setDrop(null);
    if (!source || source.id === target.id) return;
    if (where === 'inside') void move(source, target.id, null, target.private);
    else void move(source, target.parentId, target.id, target.private);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>, target: DocItem) => {
    const source = dragging ? byId.get(dragging) : null;
    if (!source || descendantIds(items, source.id).has(target.id)) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const where = event.clientY - box.top < box.height / 3 ? 'before' : 'inside';
    if (drop?.targetId !== target.id || drop.where !== where) setDrop({ targetId: target.id, where });
  };

  const search = query.trim().toLowerCase();
  const matches = search ? items.filter((i) => (i.title || DOC_UNTITLED).toLowerCase().includes(search)) : [];

  const renderItem = (item: DocItem, depth: number) => {
    const kids = children.get(item.id) ?? [];
    const open = expanded.has(item.id);
    const active = item.id === itemId;
    const draggable = item.canEdit && finePointer();
    const dropClass = drop?.targetId === item.id ? (drop.where === 'inside' ? classes.dropInside : classes.dropBefore) : '';
    return (
      <div key={item.id}>
        <div
          className={`${classes.row} ${active ? classes.rowActive : ''} ${dropClass}`}
          style={{ paddingLeft: 4 + depth * 14 }}
          draggable={draggable}
          onDragStart={draggable ? () => setDragging(item.id) : undefined}
          onDragEnd={() => {
            setDragging(null);
            setDrop(null);
          }}
          onDragOver={(e) => onDragOver(e, item)}
          onDragLeave={() => drop?.targetId === item.id && setDrop(null)}
          onDrop={(e) => onDrop(e, item)}
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            className={`touch-target ${kids.length ? '' : classes.hidden}`}
            aria-label={open ? `Recolher ${item.title || DOC_UNTITLED}` : `Expandir ${item.title || DOC_UNTITLED}`}
            aria-expanded={open}
            onClick={() => toggle(item.id)}
            tabIndex={kids.length ? 0 : -1}
          >
            <IconChevronRight size={14} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 120ms' }} />
          </ActionIcon>
          <UnstyledButton
            component={Link}
            to={`/o/${org.key}/documentos/${item.id}`}
            onClick={() => onNavigate?.()}
            className={classes.rowLink}
            aria-current={active ? 'page' : undefined}
          >
            <span className={classes.rowIcon} aria-hidden>
              {item.icon || <IconFileText size={16} stroke={1.5} />}
            </span>
            <Text span size="sm" truncate="end" c={item.title ? undefined : 'dimmed'}>
              {item.title || DOC_UNTITLED}
            </Text>
          </UnstyledButton>
          {item.canEdit && (
            <ActionIcon variant="subtle" color="gray" size="sm" className="touch-target" aria-label={`Nova subpágina em ${item.title || DOC_UNTITLED}`} onClick={() => void create(item.id, item.private)}>
              <IconPlus size={14} />
            </ActionIcon>
          )}
          {(item.canEdit || item.canDelete) && (
            <Menu position="bottom-end" withinPortal radius="sm">
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size="sm" className="touch-target" aria-label={`Ações de ${item.title || DOC_UNTITLED}`}>
                  <IconDots size={14} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {item.canEdit && (
                  <Menu.Item leftSection={<IconPlus size={14} />} onClick={() => void create(item.id, item.private)}>
                    Nova subpágina
                  </Menu.Item>
                )}
                {item.canEdit && (
                  <Menu.Item leftSection={<IconArrowsMove size={14} />} onClick={() => setMoving(item)}>
                    Mover para…
                  </Menu.Item>
                )}
                {item.canDelete && (
                  <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(item)}>
                    Excluir
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </div>
        {open && kids.map((kid) => renderItem(kid, depth + 1))}
      </div>
    );
  };

  const section = (label: string, isPrivate: boolean, empty: string) => {
    const roots = children.get(isPrivate ? 'root:private' : 'root:org') ?? [];
    return (
      <Stack gap={2}>
        <Group justify="space-between" gap={4} wrap="nowrap" pl={4}>
          <Group gap={6} wrap="nowrap">
            {isPrivate ? <IconLock size={14} stroke={1.75} /> : <IconBuilding size={14} stroke={1.75} />}
            <Text size="xs" fw={700} tt="uppercase" c="dimmed">
              {label}
            </Text>
          </Group>
          {canEdit && (
            <ActionIcon variant="subtle" color="gray" size="sm" className="touch-target" aria-label={`Nova página em ${label}`} onClick={() => void create(null, isPrivate)}>
              <IconPlus size={16} />
            </ActionIcon>
          )}
        </Group>
        {roots.length ? (
          roots.map((item) => renderItem(item, 0))
        ) : (
          <Text size="sm" c="dimmed" fs="italic" pl={4} py={4}>
            {empty}
          </Text>
        )}
      </Stack>
    );
  };

  return (
    <Stack gap="md" h="100%">
      <TextInput
        placeholder="Buscar página"
        aria-label="Buscar página pelo título"
        leftSection={<IconSearch size={16} />}
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)} p="xs">
          {error}
        </Alert>
      )}
      <ScrollArea type="auto" style={{ flex: 1 }} className="soft-scroll" offsetScrollbars>
        {tree.state.status === 'loading' && (
          <Text size="sm" c="dimmed">
            Carregando…
          </Text>
        )}
        {tree.state.status === 'error' && (
          <Stack gap="xs">
            <Text size="sm" c="red">
              {tree.state.message}
            </Text>
            <Button variant="default" size="xs" onClick={tree.reload}>
              Tentar de novo
            </Button>
          </Stack>
        )}
        {tree.state.status === 'ready' &&
          (search ? (
            <Stack gap={2}>
              {matches.length ? (
                matches.map((item) => (
                  <UnstyledButton key={item.id} className={classes.row} onClick={() => go(item.id)}>
                    <span className={classes.rowIcon} aria-hidden>
                      {item.icon || <IconFileText size={16} stroke={1.5} />}
                    </span>
                    <Text span size="sm" truncate="end">
                      {item.title || DOC_UNTITLED}
                    </Text>
                  </UnstyledButton>
                ))
              ) : (
                <Text size="sm" c="dimmed">
                  Nenhuma página com esse título.
                </Text>
              )}
            </Stack>
          ) : (
            <Stack gap="lg">
              {section('Organização', false, canEdit ? 'Nenhuma página ainda.' : 'Nenhuma página ainda.')}
              {canEdit && section('Privado', true, 'Você não tem páginas privadas.')}
            </Stack>
          ))}
      </ScrollArea>

      {moving && <MoveModal item={moving} items={items} onClose={() => setMoving(null)} onMove={move} />}
      {deleting && (
        <DeleteModal
          item={deleting}
          subpages={descendantIds(items, deleting.id).size - 1}
          onClose={() => setDeleting(null)}
          onDeleted={(ids) => {
            if (itemId && ids.includes(itemId)) navigate(`/o/${org.key}/documentos`);
          }}
        />
      )}
    </Stack>
  );
}

function MoveModal({
  item,
  items,
  onClose,
  onMove,
}: {
  item: DocItem;
  items: DocItem[];
  onClose(): void;
  onMove(item: DocItem, parentId: string | null, beforeId: string | null, isPrivate: boolean): Promise<void>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = descendantIds(items, item.id);
  const children = childrenMap(items);
  const options: { value: string; label: string }[] = [
    { value: 'root:org', label: 'Organização (no topo)' },
    { value: 'root:private', label: 'Privado (no topo)' },
  ];
  const walk = (key: string, depth: number) => {
    for (const child of children.get(key) ?? []) {
      if (blocked.has(child.id) || !child.canEdit) continue;
      options.push({ value: child.id, label: `${'— '.repeat(depth + 1)}${child.icon ? `${child.icon} ` : ''}${child.title || DOC_UNTITLED}${child.private ? ' (privada)' : ''}` });
      walk(child.id, depth + 1);
    }
  };
  walk('root:org', 0);
  walk('root:private', 0);

  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    const parent = target.startsWith('root:') ? null : items.find((i) => i.id === target)!;
    await onMove(item, parent?.id ?? null, null, parent ? parent.private : target === 'root:private');
    setBusy(false);
    onClose();
  };

  return (
    <Modal opened onClose={onClose} title={`Mover ${item.title || DOC_UNTITLED}`} centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        <Select label="Para dentro de" data={options} value={target} onChange={setTarget} searchable placeholder="Escolha o destino" comboboxProps={{ withinPortal: true }} />
        <Text size="xs" c="dimmed">
          As subpáginas vão junto. Levar ao Privado só vale para páginas que você criou.
        </Text>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void confirm()} disabled={!target} loading={busy}>
            Mover
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function DeleteModal({ item, subpages, onClose, onDeleted }: { item: DocItem; subpages: number; onClose(): void; onDeleted(ids: string[]): void }) {
  const tree = useDocTree();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      onDeleted(await tree.remove(item.id));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title="Excluir página" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        <Text size="sm">
          Excluir <b>{item.title || DOC_UNTITLED}</b>
          {subpages > 0 ? ` e ${subpages === 1 ? 'a subpágina dela' : `as ${subpages} subpáginas dela`}` : ''}? Não dá para desfazer.
        </Text>
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button color="red" onClick={() => void remove()} loading={busy}>
            Excluir
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
