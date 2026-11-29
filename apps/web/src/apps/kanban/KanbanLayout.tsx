import { Alert, Center, Loader, Tabs } from '@mantine/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router';
import type { KanbanBoard, KanbanItemSummary, KanbanPerson } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { FullScreenLoader, NotFound, useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppGate } from '../AppGate';

interface KanbanContextValue {
  board: KanbanBoard;
  /** Base das rotas deste projeto (`/o/ACME/projetos/SHV`). */
  base: string;
  canEdit: boolean;
  canAdmin: boolean;
  me: string;
  people: Map<string, KanbanPerson>;
  nameOf(email: string | null): string;
  reload(): Promise<void>;
  /** Troca (ou acrescenta) um item na lista local depois de uma ação. */
  upsert(item: KanbanItemSummary): void;
  remove(id: string): void;
  setConfig(config: KanbanBoard['config']): void;
}

const KanbanContext = createContext<KanbanContextValue | null>(null);

export function useKanban(): KanbanContextValue {
  const value = useContext(KanbanContext);
  if (!value) throw new Error('useKanban fora do KanbanLayout');
  return value;
}

/** Projeto do Kanban (#/o/:orgKey/projetos/:projectKey/...): carrega o quadro uma vez e dá as abas. */
export function KanbanLayout() {
  return (
    <AppGate app="projetos">
      <KanbanArea />
    </AppGate>
  );
}

function KanbanArea() {
  const { projectKey = '' } = useParams();
  const { org, projects } = useOrg();
  const { state } = projects;
  if (state.status === 'loading') return <FullScreenLoader />;
  const project = state.status === 'ready' ? state.data.find((p) => p.key === projectKey.toUpperCase()) : undefined;
  if (!project) {
    return (
      <NotFound
        title="Projeto não encontrado"
        message={state.status === 'error' ? state.message : `${org.name} não tem projeto com a chave ${projectKey.toUpperCase()}.`}
        to={`/o/${org.key}/projetos`}
        action="Ver projetos"
      />
    );
  }
  return <KanbanProject key={project.id} projectId={project.id} />;
}

const TABS = [
  { value: 'quadro', label: 'Quadro' },
  { value: 'lista', label: 'Lista' },
  { value: 'epicos', label: 'Épicos' },
];

function KanbanProject({ projectId }: { projectId: string }) {
  const session = useSession();
  const { org, projects } = useOrg();
  const project = projects.state.status === 'ready' ? projects.state.data.find((p) => p.id === projectId)! : null;
  const role = useAppRole('projetos');
  const canEdit = role.can('EDITOR');
  const canAdmin = role.can('ADMIN');
  const navigate = useNavigate();
  const location = useLocation();
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/o/${org.key}/projetos/${project?.key ?? ''}`;

  const reload = useCallback(async () => {
    try {
      setBoard(await api.getKanbanBoard(session.token, projectId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [session.token, projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo<KanbanContextValue | null>(() => {
    if (!board) return null;
    const people = new Map(board.people.map((p) => [p.email, p] as const));
    return {
      board,
      base,
      canEdit,
      canAdmin,
      me: session.user.email.toLowerCase(),
      people,
      nameOf: (email) => (email ? (people.get(email)?.name ?? email.split('@')[0] ?? email) : 'Ninguém'),
      reload,
      upsert: (item) => setBoard((b) => (b ? { ...b, items: b.items.some((i) => i.id === item.id) ? b.items.map((i) => (i.id === item.id ? item : i)) : [...b.items, item] } : b)),
      remove: (id) => setBoard((b) => (b ? { ...b, items: b.items.filter((i) => i.id !== id && i.parentId !== id).map((i) => (i.epicId === id ? { ...i, epicId: null } : i)) } : b)),
      setConfig: (config) => setBoard((b) => (b ? { ...b, config } : b)),
    };
  }, [board, base, canEdit, canAdmin, session.user.email, reload]);

  // Aba atual pela rota: `/projetos/SHV` = quadro; `/projetos/SHV/lista` etc. A ficha do item fica fora das abas.
  const rest = location.pathname.slice(base.length).replace(/^\//, '');
  // O Mantine não aceita aba com valor vazio: a raiz do projeto é a aba "quadro".
  const tab = rest.split('/')[0] || 'quadro';
  const tabs = canAdmin ? [...TABS, { value: 'configuracoes', label: 'Configurar' }] : TABS;

  return (
    <GridPage
      left={
        <HeaderTitle back={{ to: `/o/${org.key}/projetos`, label: 'Projetos do Kanban' }} icon={project ? <EntityAvatar entity={project} size={28} /> : null} title={project?.name ?? 'Kanban'} />
      }
    >
      {tab !== 'itens' && (
        <Tabs value={tab} onChange={(v) => navigate(!v || v === 'quadro' ? base : `${base}/${v}`)} mb="md">
          <Tabs.List>
            {tabs.map((t) => (
              <Tabs.Tab key={t.value} value={t.value}>
                {t.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
      )}
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !value ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : (
        <KanbanContext.Provider value={value}>
          <Outlet />
        </KanbanContext.Provider>
      )}
    </GridPage>
  );
}
