import { DOCS_LIMITS, type DocItemInput, type DocItemPatch, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as docs from '../docs/service';
import * as sync from '../docs/sync';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown, what = 'Página') => requireString(value, `${what} não encontrada.`, 100);
const optionalId = (value: unknown) => (value === null || value === undefined || value === '' ? null : id(value));
const text = (value: unknown, max: number) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > max * 4) throw new PublicError('Requisição inválida.');
  return value;
};

function parseInput(value: unknown): DocItemInput {
  const data = requireObject(value);
  return {
    parentId: optionalId(data.parentId),
    private: data.private === true,
    title: text(data.title, DOCS_LIMITS.title),
    icon: text(data.icon, DOCS_LIMITS.icon),
  };
}

function parsePatch(value: unknown): DocItemPatch {
  const data = requireObject(value);
  return { title: text(data.title, DOCS_LIMITS.title), icon: text(data.icon, DOCS_LIMITS.icon) };
}

const seq = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < -1) throw new PublicError('Requisição inválida.');
  return value;
};

type DocsApi = Pick<
  ServerImpl,
  'listDocItems' | 'createDocItem' | 'updateDocItem' | 'moveDocItem' | 'deleteDocItem' | 'openDocPage' | 'pushDocUpdate' | 'pullDocUpdates' | 'setDocCursor'
>;

export const docsApi: DocsApi = {
  listDocItems: expose('listDocItems', async (token, orgId) => docs.listDocItems(await requireSession(token), id(orgId, 'Organização'))),
  createDocItem: expose('createDocItem', async (token, orgId, input) =>
    docs.createDocItem(await requireSession(token), id(orgId, 'Organização'), parseInput(input)),
  ),
  updateDocItem: expose('updateDocItem', async (token, itemId, patch) => docs.updateDocItem(await requireSession(token), id(itemId), parsePatch(patch))),
  moveDocItem: expose('moveDocItem', async (token, itemId, parentId, beforeId, isPrivate) =>
    docs.moveDocItem(await requireSession(token), id(itemId), optionalId(parentId), optionalId(beforeId), isPrivate === true),
  ),
  deleteDocItem: expose('deleteDocItem', async (token, itemId) => docs.deleteDocItem(await requireSession(token), id(itemId))),
  openDocPage: expose('openDocPage', async (token, itemId) => sync.openDocPage(await requireSession(token), id(itemId))),
  pushDocUpdate: expose('pushDocUpdate', async (token, itemId, data, since) => {
    if (typeof data !== 'string') throw new PublicError('Edição inválida.');
    return sync.pushDocUpdate(await requireSession(token), id(itemId), data, seq(since));
  }),
  pullDocUpdates: expose('pullDocUpdates', async (token, itemId, since) => sync.pullDocUpdates(await requireSession(token), id(itemId), seq(since))),
  setDocCursor: expose('setDocCursor', async (token, itemId, cursor) => {
    if (cursor !== null && typeof cursor !== 'string') throw new PublicError('Requisição inválida.');
    return sync.setDocCursor(await requireSession(token), id(itemId), cursor);
  }),
};
