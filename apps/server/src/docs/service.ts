import { DOCS_LIMITS, type AuthSession, type DocItem, type DocItemInput, type DocItemPatch } from '@smarthub/shared';
import { attachmentsTable, docContents, docItems, docUpdates, removeLiveDocs, userNames, type DocItemRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';
import { platform } from '../platform/context';
import { trashFile } from '../storage/files';

/**
 * App Documentos: a árvore de páginas. Página privada é só de quem criou (nem Administrador do app nem OWNER global
 * a veem: "não é sua" = "não existe"). Subpágina fica na seção do pai. Mudanças na árvore correm sob `docs.arvore.<org>`.
 */

const NOT_FOUND = 'Página não encontrada.';
const now = () => new Date().toISOString();

export type Access = AppAccess & { email: string };

export const docsLock = (orgId: string) => `docs.arvore.${orgId}`;
export const docLiveKey = (itemId: string) => `docs.${itemId}`;

/**
 * Campos fixos do canal `live/docs.<id>`: a org e, se a página for privada, o dono (e-mail). A regra do Firestore só
 * deixa o dono ler o canal de uma privada (quem viu a página antes de ela ir para o Privado sabe o id). Gravados só ao
 * criar e ao mover, sob a trava da árvore; edições e cursores não mexem no `dono`.
 */
export const channelFields = (row: DocItemRow) => ({ org: row.data.org_id, dono: row.data.privado === 'SIM' ? row.data.criado_por.toLowerCase() : '' });

export async function docsAccess(session: AuthSession, orgId: string): Promise<Access> {
  return { ...(await requireOrgApp(session, orgId, 'documentos')), email: session.user.email.toLowerCase() };
}

const isPrivate = (row: DocItemRow) => row.data.privado === 'SIM';
const isMine = (row: DocItemRow, who: Access) => row.data.criado_por.toLowerCase() === who.email;
/** Quem vê: página da org, ou privada de quem pede. */
const visible = (row: DocItemRow, who: Access) => !isPrivate(row) || isMine(row, who);

/** Editor edita qualquer página da org; a privada, só quem criou. */
export const canEditItem = (row: DocItemRow, who: Access) => visible(row, who) && (who.appRole === 'ADMIN' || who.appRole === 'EDITOR');
/** Quem criou (sendo pelo menos Editor) ou o Administrador do app (nunca a privada de outro). */
export const canDeleteItem = (row: DocItemRow, who: Access) =>
  visible(row, who) && (who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && isMine(row, who)));

/** Acha a página e confere o acesso ("não é sua" = "não existe"). */
export async function requireDocItem(session: AuthSession, itemId: string): Promise<{ row: DocItemRow; who: Access }> {
  const row = await docItems.byId(itemId);
  if (!row) throw new PublicError(NOT_FOUND);
  let who: Access;
  try {
    who = await docsAccess(session, row.data.org_id);
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
  if (!visible(row, who)) throw new PublicError(NOT_FOUND);
  return { row, who };
}

const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

export function toDocItem(row: DocItemRow, who: Access, names: Map<string, string>): DocItem {
  const d = row.data;
  return {
    id: d.id,
    organizationId: d.org_id,
    type: 'DOC',
    parentId: d.pai_id || null,
    order: d.ordem,
    title: d.titulo,
    icon: d.icone,
    private: isPrivate(row),
    createdBy: d.criado_por,
    createdByName: nameOf(names, d.criado_por),
    updatedAt: d.editado_em,
    updatedByName: d.editado_por ? nameOf(names, d.editado_por) : '',
    canEdit: canEditItem(row, who),
    canDelete: canDeleteItem(row, who),
  };
}

/** Título de uma linha, aparado e cortado no limite. */
const cleanTitle = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, DOCS_LIMITS.title);
const cleanIcon = (value: string | undefined) => (value ?? '').trim().slice(0, DOCS_LIMITS.icon);

/** Ordem por posição (texto com zeros: compara igual a número). */
const orderAt = (index: number) => String((index + 1) * 10).padStart(9, '0');

async function visibleRows(orgId: string, who: Access): Promise<DocItemRow[]> {
  return (await docItems.list(orgId)).filter((row) => visible(row, who));
}

async function tree(orgId: string, who: Access): Promise<DocItem[]> {
  const names = await userNames();
  return (await visibleRows(orgId, who)).map((row) => toDocItem(row, who, names));
}

/** A página e todas as descendentes (que a pessoa vê; a seção é a mesma, então são todas). */
function subtree(rows: DocItemRow[], rootId: string): DocItemRow[] {
  const children = new Map<string, DocItemRow[]>();
  for (const row of rows) {
    const parent = row.data.pai_id;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const out: DocItemRow[] = [];
  const walk = (id: string) => {
    const row = rows.find((r) => r.data.id === id);
    if (!row || out.includes(row)) return;
    out.push(row);
    for (const child of children.get(id) ?? []) walk(child.data.id);
  };
  walk(rootId);
  return out;
}

/** Pai precisa existir, ser da org e visível; devolve a seção dele. */
function parentOf(rows: DocItemRow[], parentId: string | null): DocItemRow | null {
  if (!parentId) return null;
  const parent = rows.find((r) => r.data.id === parentId);
  if (!parent) throw new PublicError(NOT_FOUND);
  return parent;
}

export async function listDocItems(session: AuthSession, orgId: string): Promise<DocItem[]> {
  const who = await docsAccess(session, orgId);
  return tree(orgId, who);
}

export async function createDocItem(session: AuthSession, orgId: string, input: DocItemInput): Promise<DocItem> {
  const who = await docsAccess(session, orgId);
  requireAppRole(who, 'EDITOR');
  return withScriptLock(async () => {
    const rows = await visibleRows(orgId, who);
    const parent = parentOf(rows, input.parentId);
    if (parent && !canEditItem(parent, who)) throw new PublicError(NOT_FOUND);
    if ((await docItems.countWhere(orgId, {})) >= DOCS_LIMITS.items) {
      throw new PublicError(`A organização chegou ao limite de ${DOCS_LIMITS.items} páginas.`);
    }
    const priv = parent ? isPrivate(parent) : input.private;
    const siblings = rows.filter((r) => (r.data.pai_id || null) === (parent?.data.id ?? null) && isPrivate(r) === priv);
    const last = siblings.map((r) => r.data.ordem).sort().pop();
    const id = uuid();
    const at = now();
    await docItems.insert({
      id,
      org_id: orgId,
      tipo: 'DOC',
      pai_id: parent?.data.id ?? '',
      ordem: last ? String(Number(last) + 10).padStart(9, '0') : orderAt(0),
      titulo: cleanTitle(input.title),
      icone: cleanIcon(input.icon),
      privado: priv ? 'SIM' : '',
      criado_por: who.email,
      criado_em: at,
      editado_por: who.email,
      editado_em: at,
    });
    const created = (await docItems.byId(id))!;
    // O canal já nasce com o dono (página privada): a regra do Firestore só deixa ele ler.
    await platform().store.mergeLive(docLiveKey(id), channelFields(created));
    return toDocItem(created, who, await userNames());
  }, docsLock(orgId));
}

export async function updateDocItem(session: AuthSession, itemId: string, patch: DocItemPatch): Promise<DocItem> {
  const { row, who } = await requireDocItem(session, itemId);
  requireAppRole(who, 'EDITOR');
  if (!canEditItem(row, who)) throw new PublicError(NOT_FOUND);
  const changes: Partial<Record<'titulo' | 'icone', string>> = {};
  if (patch.title !== undefined) changes.titulo = cleanTitle(patch.title);
  if (patch.icon !== undefined) changes.icone = cleanIcon(patch.icon);
  await docItems.update(row, { ...changes, editado_por: who.email, editado_em: now() });
  return toDocItem((await docItems.byId(itemId))!, who, await userNames());
}

export async function moveDocItem(
  session: AuthSession,
  itemId: string,
  parentId: string | null,
  beforeId: string | null,
  toPrivate: boolean,
): Promise<DocItem[]> {
  const { row, who } = await requireDocItem(session, itemId);
  requireAppRole(who, 'EDITOR');
  if (!canEditItem(row, who)) throw new PublicError(NOT_FOUND);
  const orgId = row.data.org_id;
  await withScriptLock(async () => {
    const rows = await visibleRows(orgId, who);
    const self = rows.find((r) => r.data.id === itemId);
    if (!self) throw new PublicError(NOT_FOUND);
    const branch = subtree(rows, itemId);
    if (parentId && branch.some((r) => r.data.id === parentId)) throw new PublicError('Não dá para mover a página para dentro dela mesma.');
    const parent = parentOf(rows, parentId);
    if (parent && !canEditItem(parent, who)) throw new PublicError(NOT_FOUND);
    if (parent && isPrivate(parent) !== toPrivate) throw new PublicError('A página precisa ficar na mesma seção da página de cima.');
    const wasPrivate = isPrivate(self);
    if (toPrivate && !wasPrivate && !branch.every((r) => isMine(r, who))) {
      throw new PublicError('Só dá para levar ao Privado páginas que você criou (incluindo as subpáginas).');
    }
    if (!toPrivate && wasPrivate && !isMine(self, who)) throw new PublicError(NOT_FOUND);

    const newParent = parent?.data.id ?? '';
    const siblings = rows
      .filter((r) => r.data.id !== itemId && (r.data.pai_id || '') === newParent && isPrivate(r) === toPrivate)
      .sort((a, b) => a.data.ordem.localeCompare(b.data.ordem));
    const at = beforeId ? siblings.findIndex((r) => r.data.id === beforeId) : -1;
    const ordered = [...siblings];
    ordered.splice(at === -1 ? ordered.length : at, 0, self);
    for (const [index, sibling] of ordered.entries()) {
      const patch: Partial<Record<'ordem' | 'pai_id', string>> = {};
      if (sibling.data.ordem !== orderAt(index)) patch.ordem = orderAt(index);
      if (sibling === self && (self.data.pai_id || '') !== newParent) patch.pai_id = newParent;
      if (Object.keys(patch).length) await docItems.update(sibling, patch);
    }
    if (wasPrivate !== toPrivate) {
      for (const r of branch) {
        await docItems.update(r, { privado: toPrivate ? 'SIM' : '' });
        const moved = (await docItems.byId(r.data.id))!;
        await platform().store.mergeLive(docLiveKey(r.data.id), channelFields(moved));
      }
    }
  }, docsLock(orgId));
  return tree(orgId, who);
}

/** Apaga páginas com tudo que pendura nelas: anexos (e arquivos), conteúdo, atualizações e o canal ao vivo. */
export async function removeDocRows(orgId: string, rows: DocItemRow[]): Promise<void> {
  for (const row of rows) {
    const id = row.data.id;
    const files = await attachmentsTable.listWhere(orgId, { dono: 'documentos', registro_id: id });
    for (const file of files) await trashFile(file.data.arquivo);
    await attachmentsTable.remove(files);
    await docUpdates.remove(await docUpdates.listWhere(orgId, { item_id: id }));
    const content = await docContents.byId(id);
    if (content) await docContents.remove([content]);
    await removeLiveDocs([docLiveKey(id)]);
  }
  await docItems.remove(rows);
}

export async function deleteDocItem(session: AuthSession, itemId: string): Promise<string[]> {
  const { row, who } = await requireDocItem(session, itemId);
  if (!canDeleteItem(row, who)) throw new PublicError('Você não tem permissão para fazer isso.');
  const orgId = row.data.org_id;
  return withScriptLock(async () => {
    // A subárvore inteira, inclusive o que a pessoa não veria (na mesma seção, então nada de privado alheio).
    const rows = subtree(await docItems.list(orgId), itemId);
    // Senão bastaria pendurar a página de alguém sob uma sua e excluir a de cima.
    if (who.appRole !== 'ADMIN' && !rows.every((r) => isMine(r, who))) {
      throw new PublicError('Esta página tem subpáginas de outras pessoas. Mova-as antes, ou peça ao Administrador do app.');
    }
    await removeDocRows(orgId, rows);
    return rows.map((r) => r.data.id);
  }, docsLock(orgId));
}
