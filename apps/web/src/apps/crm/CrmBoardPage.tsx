import { ActionIcon, Alert, Button, Group, Indicator, Menu, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useLocalStorage, useMediaQuery } from '@mantine/hooks';
import { IconAdjustmentsHorizontal, IconChecklist, IconForms, IconPlus, IconSettings, IconTags } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { formatMoney, type CrmStage, type CrmTaskItem, type DealSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { TagsManagerModal } from '../../components/tags/TagsManagerModal';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { BoardViewport } from './BoardViewport';
import { BoardSearch, NO_FILTERS, type BoardFilters } from './BoardSearch';
import { useCrm } from './CrmLayout';
import { STALE_DAYS, daysSince, dueState, isOverdue, normalize, toSummary } from './crm-utils';
import { CardTasks } from './CardTasks';
import { OpenTasksModal } from './OpenTasksModal';
import { DealCard } from './DealCard';
import { LostReasonModal } from './LostReasonModal';
import { StageBar } from './StageBar';
import { StagesModal } from './StagesModal';
import { overlayTransform, useBoardDrag } from './useBoardDrag';
import classes from './crm.module.css';

/** Situação de cada oportunidade, para a barra da coluna. */
function health(deal: DealSummary, stage: CrmStage): 'overdue' | 'stale' | 'ok' {
  if (isOverdue(deal, stage)) return 'overdue';
  if (stage.kind === 'OPEN' && daysSince(deal.stageSince) > STALE_DAYS) return 'stale';
  return 'ok';
}
const HEALTH_COLOR = { ok: 'var(--mantine-color-teal-5)', stale: 'var(--mantine-color-orange-5)', overdue: 'var(--mantine-color-red-6)' };

/** Quadro do CRM (#/o/:orgKey/crm): uma coluna por etapa no desktop; uma etapa por vez no celular. */
export function CrmBoardPage() {
  const navigate = useNavigate();
  const { token, user } = useSession();
  const { org } = useOrg();
  const crm = useAppRole('crm');
  const canEdit = crm.can('EDITOR');
  const { board, upsertDeal, setBoard, reload } = useCrm();
  const isDesktop = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });

  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<BoardFilters>(NO_FILTERS);
  const [mobileStage, setMobileStage] = useLocalStorage<string>({ key: `smarthub.crm.stage.${org.id}`, defaultValue: '' });
  const [pendingMove, setPendingMove] = useState<{ deal: DealSummary; stage: CrmStage } | null>(null);
  const [losing, setLosing] = useState<{ deal: DealSummary; stage: CrmStage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingStages, setEditingStages] = useState(false);
  const [managingTags, setManagingTags] = useState(false);
  // Cartões com as tarefas abertas (lembrado por org, para continuar aberto ao voltar da ficha).
  const [expanded, setExpanded] = useLocalStorage<string[]>({ key: `smarthub.crm.expanded.${org.id}`, defaultValue: [] });
  const [tasks, setTasks] = useState<CrmTaskItem[] | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const { stages, deals, tags, people } = board;
  const stageById = useMemo(() => new Map(stages.map((s) => [s.id, s] as const)), [stages]);

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return deals.filter((d) => {
      const stage = stageById.get(d.stageId);
      if (!stage) return false;
      if (q && !normalize(`${d.title} ${d.contactName ?? ''}`).includes(q)) return false;
      if (filters.mine && !d.owners.includes(user.email)) return false;
      if (filters.owner && !d.owners.includes(filters.owner)) return false;
      if (filters.tag && !d.tagIds.includes(filters.tag)) return false;
      if (filters.stale && health(d, stage) !== 'stale') return false;
      if (filters.overdue && health(d, stage) !== 'overdue') return false;
      if (filters.lateTasks && !(d.openTasks && dueState(d.nextTaskDue) === 'overdue')) return false;
      return true;
    });
  }, [deals, query, filters, user.email, stageById]);

  const byStage = useMemo(() => {
    const map = new Map<string, DealSummary[]>(stages.map((s) => [s.id, []]));
    for (const deal of visible) map.get(deal.stageId)?.push(deal);
    // Mais estrelas primeiro; depois as mais recentes.
    for (const list of map.values()) list.sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt));
    return map;
  }, [stages, visible]);

  // Tarefas em aberto da org inteira, buscadas numa chamada só e só quando algum cartão está aberto. Rebusca se o
  // número de tarefas abertas de um cartão aberto não bater (ex.: tarefa criada na ficha ou pelo roteiro da etapa).
  const tasksByDeal = useMemo(() => {
    const map = new Map<string, CrmTaskItem[]>();
    for (const t of tasks ?? []) map.set(t.dealId, [...(map.get(t.dealId) ?? []), t]);
    return map;
  }, [tasks]);
  const loadTasks = useCallback(() => {
    api.listCrmTasks(token, org.id).then(setTasks, (err) => setError(errorMessage(err)));
  }, [token, org.id]);
  // Assinatura "cartão:nº de tarefas abertas" dos cartões abertos: só rebusca quando ela muda (nunca em laço).
  const openSignature = deals
    .filter((d) => expanded.includes(d.id))
    .map((d) => `${d.id}:${d.openTasks}`)
    .join(',');
  const [loadedSignature, setLoadedSignature] = useState<string | null>(null);
  useEffect(() => {
    if (!openSignature || openSignature === loadedSignature) return;
    const mismatch = openSignature.split(',').some((pair) => {
      const [id, n] = pair.split(':');
      return (tasksByDeal.get(id!)?.length ?? 0) !== Number(n);
    });
    setLoadedSignature(openSignature);
    if (tasks === null || mismatch) loadTasks();
  }, [openSignature, loadedSignature, tasks, tasksByDeal, loadTasks]);

  const toggleTasks = (dealId: string) =>
    setExpanded((ids) => (ids.includes(dealId) ? ids.filter((id) => id !== dealId) : [...ids, dealId]));

  const completeTask = async (task: CrmTaskItem) => {
    setCompleting(task.id);
    setError(null);
    try {
      const deal = await api.setDealTaskDone(token, task.id, true);
      setTasks((list) => list && list.filter((t) => t.id !== task.id));
      upsertDeal(toSummary(deal));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCompleting(null);
    }
  };

  // Oportunidades minhas com tarefa atrasada (aviso no ícone de Tarefas).
  const lateMine = deals.filter((d) => d.owners.includes(user.email) && d.openTasks && dueState(d.nextTaskDue) === 'overdue').length;

  const open = visible.filter((d) => stageById.get(d.stageId)?.kind === 'OPEN');
  const pipeline = open.reduce((sum, d) => sum + (d.expectedRevenue ?? 0), 0);
  const weighted = open.reduce((sum, d) => sum + ((d.expectedRevenue ?? 0) * d.probability) / 100, 0);

  /** Move já na tela e confirma no servidor; se falhar, volta. */
  const move = async (deal: DealSummary, stage: CrmStage, lostReason?: string, confirmed = false) => {
    if (!confirmed && !lostReason && deal.openTasks && stage.id !== deal.stageId) return setPendingMove({ deal, stage });
    if (stage.kind === 'LOST' && !lostReason) return setLosing({ deal, stage });
    const before = deal;
    upsertDeal({ ...deal, stageId: stage.id, probability: deal.probabilityIsManual ? deal.probability : stage.probability });
    setError(null);
    try {
      upsertDeal(await api.moveDeal(token, deal.id, { stageId: stage.id, lostReason }));
    } catch (err) {
      upsertDeal(before);
      setError(errorMessage(err));
    }
  };

  const setPriority = async (deal: DealSummary, priority: number) => {
    upsertDeal({ ...deal, priority });
    try {
      upsertDeal(await api.setDealPriority(token, deal.id, priority));
    } catch (err) {
      upsertDeal(deal);
      setError(errorMessage(err));
    }
  };

  const { drag, start: startDrag, overlayRef } = useBoardDrag((dealId, stageId) => {
    const deal = deals.find((d) => d.id === dealId);
    const stage = stageById.get(stageId);
    if (deal && stage && deal.stageId !== stage.id) void move(deal, stage);
  });
  const dragged = drag ? deals.find((d) => d.id === drag.dealId) : undefined;

  /**
   * Cartões de uma coluna durante o arrasto: o cartão arrastado sai da lista e, na coluna sob o ponteiro, um
   * espaço vazio mostra onde ele vai cair. A coluna se ordena sozinha (estrelas, depois o mais recente), então
   * o espaço fica onde o cartão de fato vai parar: na própria coluna, no lugar de onde saiu; em outra, antes
   * dos que têm mais estrelas que ele não, depois deles sim.
   */
  const columnCards = (stage: CrmStage, list: DealSummary[]) => {
    if (!drag || !dragged) return list.map(card);
    const rest = list.filter((d) => d.id !== drag.dealId);
    const nodes = rest.map(card);
    if (drag.over === stage.id) {
      const index = stage.id === drag.from ? Math.max(0, list.findIndex((d) => d.id === drag.dealId)) : rest.filter((d) => d.priority > dragged.priority).length;
      nodes.splice(index, 0, <div key="__drop" className={classes.dropSlot} style={{ height: drag.height }} aria-hidden />);
    }
    return nodes;
  };

  const canCreateIn = (stage: CrmStage) => stage.kind === 'OPEN' || stage.kind === 'SLEEPING';
  const newIn = (stage: CrmStage) => `/o/${org.key}/crm/nova?etapa=${stage.id}`;

  const columnHeader = (stage: CrmStage, list: DealSummary[]) => {
    const total = list.reduce((sum, d) => sum + (d.expectedRevenue ?? 0), 0);
    const counts = { ok: 0, stale: 0, overdue: 0 };
    for (const d of list) counts[health(d, stage)]++;
    return (
      <div className={classes.columnHeader}>
        <Group justify="space-between" gap={4} wrap="nowrap" mih={30}>
          <Text fw={600} truncate>
            {stage.name}
          </Text>
          {canEdit && canCreateIn(stage) && (
            <ActionIcon component={Link} to={newIn(stage)} variant="subtle" color="gray" size={30} className="touch-target" aria-label={`Nova oportunidade em ${stage.name}`}>
              <IconPlus size={18} />
            </ActionIcon>
          )}
        </Group>
        <Group gap="sm" wrap="nowrap" mt={6}>
          <Tooltip
            label={`${counts.ok} em dia · ${counts.stale} parada(s) · ${counts.overdue} com fechamento vencido`}
            withArrow
            disabled={!list.length}
          >
            <div className={classes.columnBar} role="img" aria-label={`${list.length} oportunidade(s)`}>
              {(['ok', 'stale', 'overdue'] as const).map((key) =>
                counts[key] ? <span key={key} style={{ flex: counts[key], background: HEALTH_COLOR[key] }} /> : null,
              )}
            </div>
          </Tooltip>
          <Text size="sm" fw={600} c={total ? undefined : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>
            {total ? formatMoney(total, { compact: true }) : list.length}
          </Text>
        </Group>
      </div>
    );
  };

  const card = (deal: DealSummary) => (
    <DealCard
      key={deal.id}
      deal={deal}
      stages={stages}
      tags={tags}
      people={people}
      onOpen={() => navigate(`/o/${org.key}/crm/${deal.id}`)}
      onMove={canEdit ? (stage) => void move(deal, stage) : undefined}
      onPriority={canEdit ? (p) => void setPriority(deal, p) : undefined}
      onDragPointerDown={isDesktop && canEdit ? (e) => startDrag(e, deal.id, deal.stageId) : undefined}
      tasksOpen={expanded.includes(deal.id)}
      onToggleTasks={() => toggleTasks(deal.id)}
      tasks={
        <CardTasks
          tasks={tasks === null ? null : (tasksByDeal.get(deal.id) ?? [])}
          people={people}
          busyId={completing}
          onComplete={canEdit ? (t) => void completeTask(t) : undefined}
        />
      }
    />
  );

  const currentMobile = stages.find((s) => s.id === mobileStage) ?? stages.find((s) => s.kind === 'OPEN') ?? stages[0]!;

  return (
    <GridPage
      left={<HeaderTitle back={{ to: `/o/${org.key}`, label: 'Apps' }} icon={<EntityAvatar entity={org} size={28} />} title={org.name} />}
    >
      <Stack gap="md">
        <div className={classes.boardHeader}>
          <Group gap="sm" wrap="nowrap">
            {canEdit && (
              <Button component={Link} to={`/o/${org.key}/crm/nova`} leftSection={<IconPlus size={18} />} px={{ base: 'sm', xs: 'lg' }} style={{ flex: 'none' }}>
                Nova
              </Button>
            )}
            <Title order={2} size="h3" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              Funil<Text span inherit visibleFrom="xs"> de vendas</Text>
            </Title>
            <Tooltip label="Tarefas de todas as oportunidades" withArrow>
              <ActionIcon component={Link} to={`/o/${org.key}/crm/tarefas`} variant="subtle" color="gray" size={42} aria-label="Tarefas">
                <Indicator label={lateMine || undefined} size={16} color="red" disabled={!lateMine} offset={2}>
                  <IconChecklist size={20} />
                </Indicator>
              </ActionIcon>
            </Tooltip>
            {crm.can('ADMIN') && (
              <Menu position="bottom-start">
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" size={42} aria-label="Configurar o CRM">
                    <IconSettings size={20} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconAdjustmentsHorizontal size={16} />} onClick={() => setEditingStages(true)}>
                    Etapas do funil
                  </Menu.Item>
                  <Menu.Item leftSection={<IconTags size={16} />} onClick={() => setManagingTags(true)}>
                    Marcadores
                  </Menu.Item>
                  <Menu.Item leftSection={<IconForms size={16} />} component={Link} to={`/o/${org.key}/formularios`}>
                    Formulários
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
          <BoardSearch query={query} onQuery={setQuery} filters={filters} onFilters={setFilters} people={people} tags={tags} myEmail={user.email} />
          <div className={classes.summary}>
            <Text size="sm" c="dimmed">
              {open.length} em andamento
            </Text>
            {pipeline > 0 && (
              <Text size="sm" c="dimmed">
                Funil <b>{formatMoney(pipeline, { compact: true })}</b>
              </Text>
            )}
            {weighted > 0 && (
              <Tooltip label="Receita × probabilidade das oportunidades em andamento" withArrow>
                <Text size="sm" c="dimmed">
                  Previsto <b>{formatMoney(Math.round(weighted), { compact: true })}</b>
                </Text>
              </Tooltip>
            )}
          </div>
        </div>

        {error && (
          <Alert color="red" variant="light" role="alert" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {deals.length === 0 && (
          <Text size="sm" c="dimmed" ta="center">
            Nenhuma oportunidade ainda. Crie a primeira em "Nova".
          </Text>
        )}

        {isDesktop ? (
          <BoardViewport columns={stages.length}>
            {stages.map((stage) => {
              const list = byStage.get(stage.id) ?? [];
              return (
                <section
                  key={stage.id}
                  className={classes.column}
                  data-kind={stage.kind}
                  data-stage={stage.id}
                  data-over={drag?.over === stage.id || undefined}
                  aria-label={`Etapa ${stage.name}`}
                >
                  {columnHeader(stage, list)}
                  <div className={`${classes.columnCards} soft-scroll`} data-cards>
                    {columnCards(stage, list)}
                  </div>
                </section>
              );
            })}
          </BoardViewport>
        ) : (
          <Stack gap="sm">
            <StageBar stages={stages} current={currentMobile.id} onSelect={(s) => setMobileStage(s.id)} count={(s) => byStage.get(s.id)?.length ?? 0} />
            {columnHeader(currentMobile, byStage.get(currentMobile.id) ?? [])}
            {(byStage.get(currentMobile.id) ?? []).length > 0 ? (
              <div className={classes.mobileCards}>{(byStage.get(currentMobile.id) ?? []).map(card)}</div>
            ) : (
              <Text size="sm" c="dimmed" ta="center" py="lg">
                Nenhuma oportunidade em {currentMobile.name}.
              </Text>
            )}
          </Stack>
        )}

      </Stack>

      {drag &&
        dragged &&
        createPortal(
          <div
            ref={overlayRef}
            className={classes.dragOverlay}
            style={{ width: drag.width, transform: overlayTransform(drag.x, drag.y) }}
            aria-hidden
          >
            <DealCard deal={dragged} stages={stages} tags={tags} people={people} onOpen={() => {}} onMove={() => {}} onPriority={() => {}} />
          </div>,
          document.body,
        )}

      <OpenTasksModal
        pending={pendingMove && { title: pendingMove.deal.title, count: pendingMove.deal.openTasks, stage: pendingMove.stage.name }}
        onCancel={() => setPendingMove(null)}
        onConfirm={() => {
          const target = pendingMove!;
          setPendingMove(null);
          void move(target.deal, target.stage, undefined, true);
        }}
      />
      <LostReasonModal
        opened={!!losing}
        dealTitle={losing?.deal.title ?? ''}
        onClose={() => setLosing(null)}
        onConfirm={async (reason) => {
          const target = losing!;
          setLosing(null);
          await move(target.deal, target.stage, reason);
        }}
      />
      <StagesModal opened={editingStages} onClose={() => setEditingStages(false)} />
      <TagsManagerModal
        opened={managingTags}
        onClose={() => setManagingTags(false)}
        tags={tags}
        createHint="de uma oportunidade"
        usedBy="oportunidades"
        update={(id, input) => api.updateCrmTag(token, id, input)}
        remove={(id) => api.deleteCrmTag(token, id)}
        onSaved={(saved) => setBoard((b) => ({ ...b, tags: b.tags.map((t) => (t.id === saved.id ? saved : t)) }))}
        onDeleted={() => reload()}
      />
    </GridPage>
  );
}
