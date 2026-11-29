import { ActionIcon, Button, Group, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconChevronLeft, IconChevronRight, IconZoomIn, IconZoomOut, IconZoomReset } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { HrPerson } from '@smarthub/shared';
import { UserAvatar } from '../../components/UserAvatar';
import { useHr } from './bits';
import classes from './hr.module.css';

const ZOOM_KEY = 'smarthub.rh.chart.zoom';

/**
 * #/o/:org/rh/organograma: mapa mental da esquerda para a direita, montado pelo gestor de cada ficha. Cada ramo
 * recolhe; a busca destaca e abre o caminho até a pessoa; zoom pelos botões (fica lembrado); o quadro rola por dentro.
 */
export function HrOrgChartPage() {
  const { data, base, departmentOf } = useHr();
  const active = useMemo(() => data.people.filter((p) => p.active), [data.people]);
  const ids = useMemo(() => new Set(active.map((p) => p.id)), [active]);
  const childrenOf = useMemo(() => {
    const map = new Map<string, HrPerson[]>();
    for (const p of active) if (p.managerId && ids.has(p.managerId)) map.set(p.managerId, [...(map.get(p.managerId) ?? []), p]);
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return map;
  }, [active, ids]);
  const [rootId, setRootId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem(ZOOM_KEY)) || 1);
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => localStorage.setItem(ZOOM_KEY, String(zoom)), [zoom]);

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => new Set(q ? active.filter((p) => `${p.name} ${p.jobTitle} ${departmentOf(p)}`.toLowerCase().includes(q)).map((p) => p.id) : []), [q, active, departmentOf]);
  // Busca: abre os ramos até quem bate.
  useEffect(() => {
    if (!matches.size) return;
    const byId = new Map(active.map((p) => [p.id, p] as const));
    setCollapsed((c) => {
      const next = new Set(c);
      for (const id of matches) for (let m = byId.get(id)?.managerId, hops = 0; m && hops < 100; hops++) next.delete(m), (m = byId.get(m)?.managerId ?? null);
      return next;
    });
  }, [matches, active]);

  const roots = rootId ? active.filter((p) => p.id === rootId) : active.filter((p) => !p.managerId || !ids.has(p.managerId));
  const count = (id: string): number => (childrenOf.get(id) ?? []).reduce((n, k) => n + 1 + count(k.id), 0);
  const toggle = (id: string) => setCollapsed((c) => (c.has(id) ? new Set([...c].filter((x) => x !== id)) : new Set([...c, id])));

  const node = (p: HrPerson, depth: number): ReactNode => {
    const kids = childrenOf.get(p.id) ?? [];
    const open = !collapsed.has(p.id);
    return (
      <div key={p.id} className={classes.mapNode}>
        <Link to={`${base}/pessoas/${p.id}`} className={classes.mapCard} data-match={matches.has(p.id) || undefined} data-root={depth === 0 || undefined}>
          <UserAvatar email={p.email} name={p.name} size={36} />
          <div style={{ minWidth: 0 }}>
            <Text size="sm" fw={600} truncate>
              {p.name}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {p.jobTitle || '—'}
            </Text>
            {departmentOf(p) && (
              <Text size="xs" c="brand" truncate>
                {departmentOf(p)}
              </Text>
            )}
          </div>
        </Link>
        {kids.length > 0 && (
          <Tooltip label={open ? 'Recolher equipe' : `Mostrar ${count(p.id)} na equipe`}>
            <ActionIcon size="sm" radius="xl" variant={open ? 'default' : 'filled'} className={`${classes.mapToggle} touch-target`} onClick={() => toggle(p.id)} aria-label={open ? 'Recolher equipe' : 'Mostrar equipe'}>
              {open ? <IconChevronLeft size={14} /> : <Text size="10px" fw={700}>{count(p.id)}</Text>}
            </ActionIcon>
          </Tooltip>
        )}
        {kids.length > 0 && open && depth < 40 && <div className={classes.mapChildren}>{kids.map((k) => node(k, depth + 1))}</div>}
      </div>
    );
  };

  if (!active.length)
    return (
      <Text size="sm" c="dimmed">
        Sem pessoas ainda.
      </Text>
    );

  const managers = active.filter((p) => childrenOf.has(p.id)).map((p) => ({ value: p.id, label: p.name }));
  return (
    <Stack gap="sm">
      <div className={classes.toolbar}>
        <TextInput placeholder="Achar no organograma" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Achar no organograma" />
        <Select placeholder="A partir de…" clearable searchable data={managers} value={rootId} onChange={setRootId} aria-label="Começar o mapa em" />
        <Group gap={4}>
          <Tooltip label="Diminuir">
            <ActionIcon variant="default" size={42} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} aria-label="Diminuir">
              <IconZoomOut size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Tamanho normal">
            <ActionIcon variant="default" size={42} onClick={() => setZoom(1)} aria-label="Tamanho normal">
              <IconZoomReset size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Aumentar">
            <ActionIcon variant="default" size={42} onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} aria-label="Aumentar">
              <IconZoomIn size={18} />
            </ActionIcon>
          </Tooltip>
        </Group>
        <Group gap={4}>
          <Button variant="subtle" onClick={() => setCollapsed(new Set())}>
            Abrir tudo
          </Button>
          <Button variant="subtle" leftSection={<IconChevronRight size={14} />} onClick={() => setCollapsed(new Set([...childrenOf.keys()].filter((id) => !roots.some((r) => r.id === id))))}>
            Só o 1º nível
          </Button>
        </Group>
      </div>
      <div ref={viewport} className={`${classes.mapViewport} soft-scroll`}>
        <div className={classes.mapCanvas} style={{ zoom }}>
          <Stack gap="lg">{roots.map((r) => node(r, 0))}</Stack>
        </div>
      </div>
      <Text size="xs" c="dimmed">
        Montado pelo campo "Gestor" de cada ficha. Toque num cartão para abrir a ficha.
      </Text>
    </Stack>
  );
}
