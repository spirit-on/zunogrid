import {
  ActionIcon,
  Alert,
  Anchor,
  Breadcrumbs,
  Button,
  Card,
  Center,
  Checkbox,
  Group,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  Select,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { KANBAN_LIMITS, KANBAN_PRIORITIES, type KanbanItem, type KanbanItemPatch } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { AttachmentsPanel } from '../../components/attachments/AttachmentsPanel';
import { MentionTextarea, mentionedEmails, renderMentions } from '../crm/mentions';
import { CreateItemModal, PersonAvatar, PriorityIcon, TypeIcon, typeById } from './bits';
import { useKanban } from './KanbanLayout';
import classes from './kanban.module.css';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Ficha do item (#/o/:org/projetos/:KEY/itens/:ITEMKEY). */
export function KanbanItemPage() {
  const { itemKey = '' } = useParams();
  const { board, base, canEdit, canAdmin, me, people, upsert, remove, nameOf } = useKanban();
  const { token } = useSession();
  const navigate = useNavigate();
  const [item, setItem] = useState<KanbanItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [editingComment, setEditingComment] = useState<{ id: string; text: string } | null>(null);
  const [addingSub, setAddingSub] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const peopleList = [...people.values()];

  const load = useCallback(async () => {
    try {
      setItem(await api.getKanbanItem(token, board.projectId, itemKey));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, board.projectId, itemKey]);

  useEffect(() => {
    setItem(null);
    void load();
  }, [load]);

  /** Aplica a resposta: ficha e quadro. */
  const apply = (next: KanbanItem) => {
    setItem(next);
    const { description: _d, createdBy: _c, subtaskItems, commentList: _l, history: _h, canDelete: _x, attachments: _a, ...summary } = next;
    upsert(summary);
    for (const s of subtaskItems) upsert(s);
  };

  async function run(fn: () => Promise<void>) {
    setActionError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const patch = (p: KanbanItemPatch) => run(async () => apply(await api.updateKanbanItem(token, item!.id, p)));
  const moveTo = (statusId: string, id = item!.id) =>
    run(async () => {
      await api.moveKanbanItem(token, id, { statusId, beforeId: null });
      await load();
    });

  if (error) {
    return (
      <Stack>
        <Alert color="red" variant="light">
          {error}
        </Alert>
        <Anchor component={Link} to={base}>
          Voltar ao quadro
        </Anchor>
      </Stack>
    );
  }
  if (!item) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  const type = typeById(board.config, item.typeId);
  const level = type?.level ?? 'STANDARD';
  const parent = item.parentId ? board.items.find((i) => i.id === item.parentId) : null;
  const epics = board.items.filter((i) => typeById(board.config, i.typeId)?.level === 'EPIC');
  const doneStatus = board.config.statuses.find((s) => s.category === 'DONE')!;
  const todoStatus = board.config.statuses.find((s) => s.category === 'TODO') ?? board.config.statuses[0]!;
  const epicChildren = level === 'EPIC' ? board.items.filter((i) => i.epicId === item.id) : [];

  const fields = (
    <fieldset disabled={!canEdit || busy} className={canEdit ? classes.fieldset : `${classes.fieldset} read-only-set`}>
      <Stack gap="sm">
        <Select label="Status" data={board.config.statuses.map((s) => ({ value: s.id, label: s.name }))} value={item.statusId} onChange={(v) => v && v !== item.statusId && void moveTo(v)} allowDeselect={false} />
        <Select
          label="Tipo"
          data={board.config.types.filter((t) => t.level === level).map((t) => ({ value: t.id, label: t.name }))}
          value={item.typeId}
          onChange={(v) => v && v !== item.typeId && void patch({ typeId: v })}
          allowDeselect={false}
        />
        <Select
          label="Responsável"
          clearable
          searchable
          data={peopleList.map((p) => ({ value: p.email, label: p.name }))}
          value={item.assignee}
          onChange={(v) => void patch({ assignee: v })}
          leftSection={<PersonAvatar email={item.assignee} size={20} />}
        />
        <Select
          label="Prioridade"
          data={KANBAN_PRIORITIES.map((p) => ({ value: p.value, label: p.label }))}
          value={item.priority}
          onChange={(v) => v && void patch({ priority: v as KanbanItem['priority'] })}
          leftSection={<PriorityIcon priority={item.priority} />}
          allowDeselect={false}
        />
        {level === 'STANDARD' && (
          <Select label="Épico" clearable searchable data={epics.map((e) => ({ value: e.id, label: `${e.key} ${e.title}` }))} value={item.epicId} onChange={(v) => void patch({ epicId: v })} />
        )}
        {board.config.labels.length > 0 && (
          <MultiSelect label="Marcadores" data={board.config.labels.map((l) => ({ value: l.id, label: l.name }))} value={item.labels} onChange={(v) => void patch({ labels: v })} clearable />
        )}
        <NumberInput
          label="Pontos"
          min={0}
          max={KANBAN_LIMITS.points}
          value={item.points ?? ''}
          onBlur={(e) => {
            const raw = e.currentTarget.value.replace(',', '.');
            const next = raw === '' ? null : Number(raw);
            if (next !== item.points && (next === null || Number.isFinite(next))) void patch({ points: next });
          }}
        />
        <TextInput label="Prazo" type="date" value={item.dueDate ?? ''} onChange={(e) => void patch({ dueDate: e.currentTarget.value || null })} />
        <Text size="xs" c="dimmed">
          Criado por {nameOf(item.reporter)} em {when(item.createdAt)}
          <br />
          Atualizado em {when(item.updatedAt)}
        </Text>
      </Stack>
    </fieldset>
  );

  return (
    <Stack gap="md">
      <Breadcrumbs separator="/">
        <Anchor component={Link} to={base} size="sm">
          {board.projectName}
        </Anchor>
        {parent && (
          <Anchor component={Link} to={`${base}/itens/${parent.key}`} size="sm">
            {parent.key}
          </Anchor>
        )}
        <Group gap={4} wrap="nowrap">
          <TypeIcon type={type} />
          <Text size="sm" fw={600}>
            {item.key}
          </Text>
        </Group>
      </Breadcrumbs>

      {actionError && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      <div className={classes.itemLayout}>
        <Stack gap="lg" style={{ minWidth: 0 }}>
          {editingTitle !== null ? (
            <Group align="flex-start" wrap="nowrap">
              <TextInput style={{ flex: 1 }} value={editingTitle} onChange={(e) => setEditingTitle(e.currentTarget.value)} maxLength={KANBAN_LIMITS.title} aria-label="Título" autoFocus />
              <Button
                loading={busy}
                onClick={() =>
                  void run(async () => {
                    apply(await api.updateKanbanItem(token, item.id, { title: editingTitle }));
                    setEditingTitle(null);
                  })
                }
              >
                Salvar
              </Button>
              <Button variant="default" onClick={() => setEditingTitle(null)}>
                Cancelar
              </Button>
            </Group>
          ) : (
            <Group align="flex-start" wrap="nowrap" gap="xs">
              <Title order={2} size="h3" style={{ flex: 1, wordBreak: 'break-word' }}>
                {item.title}
              </Title>
              {canEdit && (
                <ActionIcon variant="subtle" color="gray" onClick={() => setEditingTitle(item.title)} aria-label="Editar título" className="touch-target">
                  <IconPencil size={18} />
                </ActionIcon>
              )}
              {item.canDelete && (
                <ActionIcon variant="subtle" color="red" onClick={() => setConfirmDelete(true)} aria-label="Excluir item" className="touch-target">
                  <IconTrash size={18} />
                </ActionIcon>
              )}
            </Group>
          )}

          <Stack gap={6}>
            <Text fw={600} size="sm">
              Descrição
            </Text>
            {description !== null ? (
              <>
                <Textarea autosize minRows={4} maxRows={24} value={description} onChange={(e) => setDescription(e.currentTarget.value)} maxLength={KANBAN_LIMITS.description} aria-label="Descrição" autoFocus />
                <Group gap="xs">
                  <Button
                    loading={busy}
                    onClick={() =>
                      void run(async () => {
                        apply(await api.updateKanbanItem(token, item.id, { description }));
                        setDescription(null);
                      })
                    }
                  >
                    Salvar
                  </Button>
                  <Button variant="default" onClick={() => setDescription(null)}>
                    Cancelar
                  </Button>
                </Group>
              </>
            ) : (
              <button type="button" className={classes.description} onClick={() => canEdit && setDescription(item.description)} disabled={!canEdit}>
                {item.description ? (
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {item.description}
                  </Text>
                ) : (
                  <Text size="sm" c="dimmed">
                    {canEdit ? 'Adicionar uma descrição…' : 'Sem descrição.'}
                  </Text>
                )}
              </button>
            )}
          </Stack>

          <div className={classes.fieldsMobile}>{fields}</div>

          {level === 'EPIC' && (
            <Stack gap={6}>
              <Text fw={600} size="sm">
                Itens do épico ({epicChildren.filter((i) => i.doneAt).length}/{epicChildren.length} concluídos)
              </Text>
              {epicChildren.map((child) => (
                <Group key={child.id} gap="xs" wrap="nowrap" className={classes.row}>
                  <TypeIcon type={typeById(board.config, child.typeId)} />
                  <Anchor component={Link} to={`${base}/itens/${child.key}`} size="sm" fw={600}>
                    {child.key}
                  </Anchor>
                  <Text size="sm" style={{ flex: 1 }} truncate td={child.doneAt ? 'line-through' : undefined}>
                    {child.title}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {board.config.statuses.find((s) => s.id === child.statusId)?.name}
                  </Text>
                </Group>
              ))}
              {canEdit && (
                <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setAddingSub(true)} w="fit-content">
                  Criar item no épico
                </Button>
              )}
            </Stack>
          )}

          {level === 'STANDARD' && (
            <Stack gap={6}>
              <Text fw={600} size="sm">
                Subtarefas {item.subtasks.total > 0 && `(${item.subtasks.done}/${item.subtasks.total})`}
              </Text>
              {item.subtaskItems.map((sub) => (
                <Group key={sub.id} gap="xs" wrap="nowrap" className={classes.row}>
                  <Checkbox
                    checked={!!sub.doneAt}
                    disabled={!canEdit || busy}
                    onChange={() => void moveTo(sub.doneAt ? todoStatus.id : doneStatus.id, sub.id)}
                    aria-label={sub.doneAt ? `Reabrir ${sub.key}` : `Concluir ${sub.key}`}
                  />
                  <Anchor component={Link} to={`${base}/itens/${sub.key}`} size="sm" fw={600}>
                    {sub.key}
                  </Anchor>
                  <Text size="sm" style={{ flex: 1 }} truncate td={sub.doneAt ? 'line-through' : undefined}>
                    {sub.title}
                  </Text>
                  <PersonAvatar email={sub.assignee} size={22} />
                </Group>
              ))}
              {canEdit && board.config.types.some((t) => t.level === 'SUBTASK') && (
                <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setAddingSub(true)} w="fit-content">
                  Criar subtarefa
                </Button>
              )}
            </Stack>
          )}

          <Tabs defaultValue="comentarios">
            <Tabs.List>
              <Tabs.Tab value="comentarios">Comentários ({item.commentList.length})</Tabs.Tab>
              <Tabs.Tab value="anexos">Anexos ({item.attachments.length})</Tabs.Tab>
              <Tabs.Tab value="historico">Histórico</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="comentarios" pt="md">
              <Stack gap="md">
                {canEdit && (
                  <Stack gap="xs">
                    <MentionTextarea
                      aria-label="Novo comentário"
                      placeholder="Escreva um comentário… Use @ para avisar alguém por e-mail."
                      autosize
                      minRows={2}
                      maxRows={10}
                      maxLength={KANBAN_LIMITS.comment}
                      people={peopleList}
                      value={comment}
                      onChange={setComment}
                    />
                    <Button
                      w="fit-content"
                      disabled={!comment.trim()}
                      loading={busy}
                      onClick={() =>
                        void run(async () => {
                          apply(await api.addKanbanComment(token, item.id, comment, mentionedEmails(comment, peopleList)));
                          setComment('');
                        })
                      }
                    >
                      Comentar
                    </Button>
                  </Stack>
                )}
                {item.commentList.length === 0 && (
                  <Text size="sm" c="dimmed">
                    Nenhum comentário ainda.
                  </Text>
                )}
                {[...item.commentList].reverse().map((c) => (
                  <Card key={c.id} withBorder radius="sm" padding="sm">
                    <Group justify="space-between" wrap="nowrap" mb={4}>
                      <Group gap={6} wrap="nowrap">
                        <PersonAvatar email={c.author} size={22} />
                        <Text size="sm" fw={600}>
                          {c.authorName}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {when(c.createdAt)}
                          {c.editedAt ? ' (editado)' : ''}
                        </Text>
                      </Group>
                      <Group gap={2} wrap="nowrap">
                        {c.author === me && canEdit && (
                          <ActionIcon variant="subtle" color="gray" size="sm" className="touch-target" onClick={() => setEditingComment({ id: c.id, text: c.text })} aria-label="Editar comentário">
                            <IconPencil size={14} />
                          </ActionIcon>
                        )}
                        {(c.author === me || canAdmin) && canEdit && (
                          <ActionIcon
                            variant="subtle"
                            color="red"
                            size="sm"
                            className="touch-target"
                            onClick={() => void run(async () => apply(await api.deleteKanbanComment(token, c.id)))}
                            aria-label="Excluir comentário"
                          >
                            <IconTrash size={14} />
                          </ActionIcon>
                        )}
                      </Group>
                    </Group>
                    {editingComment?.id === c.id ? (
                      <Stack gap="xs">
                        <Textarea autosize minRows={2} value={editingComment.text} onChange={(e) => setEditingComment({ id: c.id, text: e.currentTarget.value })} aria-label="Editar comentário" />
                        <Group gap="xs">
                          <Button
                            size="sm"
                            loading={busy}
                            onClick={() =>
                              void run(async () => {
                                apply(await api.updateKanbanComment(token, c.id, editingComment.text));
                                setEditingComment(null);
                              })
                            }
                          >
                            Salvar
                          </Button>
                          <Button size="sm" variant="default" onClick={() => setEditingComment(null)}>
                            Cancelar
                          </Button>
                        </Group>
                      </Stack>
                    ) : (
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {renderMentions(c.text, peopleList)}
                      </Text>
                    )}
                  </Card>
                ))}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="anexos" pt="md">
              <AttachmentsPanel owner="projetos" recordId={item.id} items={item.attachments} onChange={(attachments) => setItem({ ...item, attachments })} canManage={canAdmin} canEdit={canEdit} />
            </Tabs.Panel>

            <Tabs.Panel value="historico" pt="md">
              <Stack gap="xs">
                {item.history.map((h) => (
                  <Text key={h.id} size="sm">
                    <Text span c="dimmed" size="xs">
                      {when(h.createdAt)}
                    </Text>{' '}
                    <Text span fw={600}>
                      {h.authorName}
                    </Text>{' '}
                    {h.text}
                  </Text>
                ))}
              </Stack>
            </Tabs.Panel>
          </Tabs>
        </Stack>

        <aside className={classes.fieldsSide}>
          <Card withBorder radius="sm" padding="md">
            {fields}
          </Card>
        </aside>
      </div>

      {addingSub && (
        <CreateItemModal
          opened
          onClose={() => setAddingSub(false)}
          levels={level === 'EPIC' ? ['STANDARD'] : ['SUBTASK']}
          parentId={level === 'EPIC' ? null : item.id}
          epicId={level === 'EPIC' ? item.id : null}
          onCreated={() => void load()}
        />
      )}

      <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Excluir ${item.key}?`} radius="sm" centered>
        <Text size="sm" mb="md">
          O item, as subtarefas, os comentários, os anexos e o histórico somem de vez.{level === 'EPIC' ? ' Os itens do épico ficam, sem épico.' : ''}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirmDelete(false)}>
            Cancelar
          </Button>
          <Button
            color="red"
            loading={busy}
            onClick={() =>
              void run(async () => {
                await api.deleteKanbanItem(token, item.id);
                remove(item.id);
                navigate(parent ? `${base}/itens/${parent.key}` : base);
              })
            }
          >
            Excluir
          </Button>
        </Group>
      </Modal>
    </Stack>
  );
}
