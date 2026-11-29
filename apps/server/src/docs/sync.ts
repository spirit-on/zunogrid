import { DOC_TOO_BIG_MESSAGE, DOCS_LIMITS, type AuthSession, type DocOpen, type DocSync } from '@smarthub/shared';
import * as Y from 'yjs';
import { docContents, docItems, docUpdates, userNames, type DocContentRow, type DocItemRow, type DocUpdateRow } from '../db';
import { PublicError } from '../lib/errors';
import { withScriptLock } from '../lib/lock';
import { platform } from '../platform/context';
import { canEditItem, channelFields, docLiveKey, docsLock, requireDocItem, toDocItem, type Access } from './service';
import { requireAppRole } from '../orgs/access';

/**
 * Conteúdo das páginas (Yjs). O servidor não entende o documento: numera as atualizações (`seq`, sob a trava
 * `docs.<item>`), guarda, avisa pelo canal `live/docs.<item>` (versão = último `seq`) e, quando as soltas passam do
 * limite, junta tudo no `estado`. Juntar atualizações Yjs é seguro em qualquer ordem e repetido.
 */

const CURSOR_TTL_MS = 25_000;
const CURSOR_MIN_GAP_MS = 1_000;
const pageLock = (itemId: string) => `docs.${itemId}`;
const seqId = (itemId: string, seq: number) => `${itemId}_${String(seq).padStart(9, '0')}`;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const decode = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** O que a tela precisa para alcançar o servidor depois de `since` (ver o comentário de DocSync). */
async function syncSince(itemId: string, orgId: string, since: number): Promise<DocSync> {
  // Soltas antes do conteúdo: se uma compactação correr no meio, o `seq` do conteúdo já mostra e vai o estado inteiro.
  const loose = (await docUpdates.listWhere(orgId, { item_id: itemId })).map((r) => ({ seq: Number(r.data.seq), data: r.data.dados }));
  const content = await docContents.byId(itemId);
  const compacted = content ? Number(content.data.seq) || 0 : 0;
  const withState = since < compacted;
  const from = withState ? compacted : since;
  const updates = loose.filter((u) => u.seq > from).sort((a, b) => a.seq - b.seq);
  const seq = Math.max(from, ...updates.map((u) => u.seq));
  return { seq, state: withState && content?.data.estado ? content.data.estado : null, updates };
}

export async function openDocPage(session: AuthSession, itemId: string): Promise<DocOpen> {
  const { row, who } = await requireDocItem(session, itemId);
  await ensureChannelOwner(row);
  return { item: toDocItem(row, who, await userNames()), sync: await syncSince(itemId, row.data.org_id, -1) };
}

/**
 * A regra do Firestore só deixa ler `live/docs.*` com o campo `dono` presente (canal sem ele fica fechado). Canal de
 * antes desta regra, ou cuja gravação ao criar falhou, ganha o dono aqui, sob a trava da árvore (relendo a página,
 * para não correr com mover).
 */
async function ensureChannelOwner(row: DocItemRow): Promise<void> {
  const live = await platform().store.getLive(docLiveKey(row.data.id));
  if (live && typeof live.dono === 'string') return;
  await withScriptLock(async () => {
    const fresh = await docItems.byId(row.data.id);
    if (fresh) await platform().store.mergeLive(docLiveKey(fresh.data.id), channelFields(fresh));
  }, docsLock(row.data.org_id));
}

export async function pullDocUpdates(session: AuthSession, itemId: string, since: number): Promise<DocSync> {
  const { row } = await requireDocItem(session, itemId);
  return syncSince(itemId, row.data.org_id, since);
}

function checkUpdate(data: string): void {
  if (!data || data.length > DOCS_LIMITS.update) throw new PublicError('Edição grande demais. Cole o conteúdo em partes.');
  if (!BASE64.test(data)) throw new PublicError('Edição inválida.');
  try {
    Y.decodeUpdate(decode(data));
  } catch {
    throw new PublicError('Edição inválida.');
  }
}

/** Junta estado + soltas (+ a nova). null se o Yjs não conseguir (não grava estado ruim). */
function merge(state: string, updates: string[]): string | null {
  try {
    return encode(Y.mergeUpdates([state, ...updates].filter(Boolean).map(decode)));
  } catch (error) {
    console.error('[docs] não deu para juntar as atualizações', error);
    return null;
  }
}

async function bumpChannel(row: DocItemRow, seq: number): Promise<void> {
  // Sem `dono`: ele só é gravado ao criar e ao mover (sob a trava da árvore), para uma edição não regravar o antigo.
  await platform().store.mergeLive(docLiveKey(row.data.id), { org: row.data.org_id, versao: String(seq) });
}

export async function pushDocUpdate(session: AuthSession, itemId: string, data: string, since: number): Promise<DocSync> {
  const { row, who } = await requireDocItem(session, itemId);
  requireAppRole(who, 'EDITOR');
  if (!canEditItem(row, who)) throw new PublicError('Página não encontrada.');
  checkUpdate(data);
  const orgId = row.data.org_id;
  await withScriptLock(async () => {
    const content = await docContents.byId(itemId);
    const loose = await docUpdates.listWhere(orgId, { item_id: itemId });
    const last = content ? Number(content.data.ultimo) || 0 : 0;
    const seq = last + 1;
    const state = content?.data.estado ?? '';
    const size = state.length + loose.reduce((n, r) => n + r.data.dados.length, 0) + data.length;
    if (loose.length + 1 > DOCS_LIMITS.compactAfter || size > DOCS_LIMITS.state) {
      const merged = merge(state, [...loose.sort(bySeq).map((r) => r.data.dados), data]);
      if (merged !== null) {
        if (merged.length > DOCS_LIMITS.state) throw new PublicError(DOC_TOO_BIG_MESSAGE);
        await saveContent(content, orgId, itemId, { estado: merged, seq: String(seq), ultimo: String(seq) });
        await docUpdates.remove(loose);
        await bumpChannel(row, seq);
        return;
      }
      if (size > DOCS_LIMITS.state) throw new PublicError(DOC_TOO_BIG_MESSAGE);
    }
    await docUpdates.insert({
      id: seqId(itemId, seq),
      org_id: orgId,
      item_id: itemId,
      seq: String(seq),
      dados: data,
      autor: who.email,
      criado_em: new Date().toISOString(),
    });
    await saveContent(content, orgId, itemId, { ultimo: String(seq) });
    await bumpChannel(row, seq);
  }, pageLock(itemId));
  return syncSince(itemId, orgId, since);
}

const bySeq = (a: DocUpdateRow, b: DocUpdateRow) => Number(a.data.seq) - Number(b.data.seq);

async function saveContent(content: DocContentRow | null, orgId: string, itemId: string, patch: Partial<Record<'estado' | 'seq' | 'ultimo', string>>) {
  if (content) await docContents.update(content, patch);
  else await docContents.insert({ id: itemId, org_id: orgId, estado: '', seq: '0', ultimo: '0', ...patch });
}

interface CursorMark {
  n: string;
  c: string;
  t: number;
}

/** Chave de mapa no Firestore não pode ter "." nem "/": usa o e-mail codificado. */
const personKey = (email: string) => Buffer.from(email).toString('base64url');

export async function setDocCursor(session: AuthSession, itemId: string, cursor: string | null): Promise<void> {
  const { row, who } = await requireDocItem(session, itemId);
  await writeCursor(row, who, session.user.name || who.email.split('@')[0]!, cursor);
}

async function writeCursor(row: DocItemRow, who: Access, name: string, cursor: string | null): Promise<void> {
  if (cursor !== null && cursor.length > DOCS_LIMITS.cursor) throw new PublicError('Requisição inválida.');
  const key = docLiveKey(row.data.id);
  const at = Date.now();
  const doc = await platform().store.getLive(key);
  const seen = (doc?.cursores as Record<string, CursorMark> | undefined) ?? {};
  const me = personKey(who.email);
  const mine = seen[me];
  const stale = Object.keys(seen).filter((k) => k !== me && at - seen[k]!.t >= CURSOR_TTL_MS);
  if (cursor !== null && mine && mine.c === cursor && mine.n === name && at - mine.t < CURSOR_MIN_GAP_MS && !stale.length) return;
  const cursores: Record<string, CursorMark | null> = { [me]: cursor === null ? null : { n: name, c: cursor, t: at } };
  for (const k of stale) cursores[k] = null; // null = apagar o campo
  await platform().store.mergeLive(key, { org: row.data.org_id, cursores });
}
