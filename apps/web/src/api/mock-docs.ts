import {
  ATTACHMENT_MAX_BASE64,
  attachmentExtension,
  DOCS_LIMITS,
  isAllowedAttachment,
  type AttachmentDownload,
  type AttachmentInfo,
  type AttachmentUpload,
  type AuthSession,
  type DocCursor,
  type DocItem,
  type DocSync,
  type Organization,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/**
 * App Documentos no servidor falso do `pnpm dev`. Tudo no `localStorage` (vale entre abas do mesmo navegador) e um
 * `BroadcastChannel` avisa as outras abas: abra a mesma página em duas abas para ver a edição simultânea. Sem
 * compactação: devolve todas as atualizações.
 */
const KEYS = { items: 'smarthub.mock.docs.items', updates: 'smarthub.mock.docs.updates', cursors: 'smarthub.mock.docs.cursors' };
const CURSOR_TTL_MS = 25_000;

interface StoredItem {
  id: string;
  orgId: string;
  parentId: string | null;
  order: string;
  title: string;
  icon: string;
  private: boolean;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
type StoredUpdates = Record<string, string[]>;
type StoredCursors = Record<string, Record<string, { name: string; cursor: string; at: number }>>;
interface StoredImage {
  id: string;
  itemId: string;
  name: string;
  mimeType: string;
}

type Listener = (data: { version: string; cursors: DocCursor[] }) => void;
const listeners = new Map<string, Set<Listener>>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('smarthub-mock-docs');
/** Conteúdo das imagens só em memória (como os anexos do CRM no mock). */
const images = new Map<string, string>();

type DocsMock = Pick<
  ServerApi,
  'listDocItems' | 'createDocItem' | 'updateDocItem' | 'moveDocItem' | 'deleteDocItem' | 'openDocPage' | 'pushDocUpdate' | 'pullDocUpdates' | 'setDocCursor'
> & {
  watch(itemId: string, onData: Listener): () => void;
  ownsAttachment(id: string): boolean;
  uploadImage(token: string, input: AttachmentUpload): AttachmentInfo;
  downloadImage(token: string, id: string): AttachmentDownload;
};

export function createDocsMock(ctx: MockContext): DocsMock {
  const items = () => ctx.load<StoredItem[]>(KEYS.items, []);
  const updates = () => ctx.load<StoredUpdates>(KEYS.updates, {});
  const cursors = () => ctx.load<StoredCursors>(KEYS.cursors, {});
  const storedImages = () => ctx.load<StoredImage[]>('smarthub.mock.docs.images', []);
  const now = () => new Date().toISOString();

  function snapshot(itemId: string) {
    const at = Date.now();
    const marks = cursors()[itemId] ?? {};
    return {
      version: String((updates()[itemId] ?? []).length),
      cursors: Object.entries(marks)
        .filter(([, m]) => at - m.at < CURSOR_TTL_MS)
        .map(([key, m]) => ({ key, name: m.name, cursor: m.cursor })),
    };
  }
  function notify(itemId: string) {
    const data = snapshot(itemId);
    for (const fn of listeners.get(itemId) ?? []) fn(data);
    channel?.postMessage(itemId);
  }
  channel?.addEventListener('message', (event: MessageEvent<string>) => {
    const data = snapshot(event.data);
    for (const fn of listeners.get(event.data) ?? []) fn(data);
  });

  function access(token: string, orgId: string): { session: AuthSession; org: Organization; email: string } {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('documentos')) throw new Error('O app Documentos não está instalado nesta organização.');
    return { session, org, email: session.user.email.toLowerCase() };
  }
  const role = (org: Organization) => org.appRoles.documentos;
  const visible = (item: StoredItem, email: string) => !item.private || item.createdBy === email;
  const canEdit = (item: StoredItem, email: string, org: Organization) => visible(item, email) && role(org) !== 'VIEWER';
  const canDelete = (item: StoredItem, email: string, org: Organization) =>
    visible(item, email) && (role(org) === 'ADMIN' || (role(org) === 'EDITOR' && item.createdBy === email));
  function requireEditor(org: Organization) {
    if (role(org) === 'VIEWER') throw new Error('Você não tem permissão para fazer isso.');
  }

  function find(token: string, itemId: string) {
    const item = items().find((i) => i.id === itemId);
    if (!item) throw new Error('Página não encontrada.');
    const who = access(token, item.orgId);
    if (!visible(item, who.email)) throw new Error('Página não encontrada.');
    return { item, ...who };
  }

  function toDocItem(item: StoredItem, email: string, org: Organization): DocItem {
    return {
      id: item.id,
      organizationId: item.orgId,
      type: 'DOC',
      parentId: item.parentId,
      order: item.order,
      title: item.title,
      icon: item.icon,
      private: item.private,
      createdBy: item.createdBy,
      createdByName: ctx.nameFromEmail(item.createdBy),
      updatedAt: item.updatedAt,
      updatedByName: ctx.nameFromEmail(item.updatedBy),
      canEdit: canEdit(item, email, org),
      canDelete: canDelete(item, email, org),
    };
  }

  const orderAt = (index: number) => String((index + 1) * 10).padStart(9, '0');
  const clean = (title: string | undefined) => (title ?? '').replace(/\s+/g, ' ').trim().slice(0, DOCS_LIMITS.title);

  function subtree(all: StoredItem[], rootId: string): StoredItem[] {
    const out: StoredItem[] = [];
    const walk = (id: string) => {
      const item = all.find((i) => i.id === id);
      if (!item || out.includes(item)) return;
      out.push(item);
      for (const child of all.filter((i) => i.parentId === id)) walk(child.id);
    };
    walk(rootId);
    return out;
  }

  function list(orgId: string, email: string, org: Organization) {
    return items()
      .filter((i) => i.orgId === orgId && visible(i, email))
      .map((i) => toDocItem(i, email, org));
  }

  function sync(itemId: string, since: number): DocSync {
    const all = updates()[itemId] ?? [];
    const from = Math.max(0, since);
    return { seq: all.length, state: null, updates: all.slice(from).map((data, i) => ({ seq: from + i + 1, data })) };
  }

  return {
    listDocItems(token, orgId) {
      const { email, org } = access(token, orgId);
      return list(orgId, email, org);
    },
    createDocItem(token, orgId, input) {
      const { email, org } = access(token, orgId);
      requireEditor(org);
      const all = items();
      const parent = input.parentId ? all.find((i) => i.id === input.parentId && i.orgId === orgId && visible(i, email)) : null;
      if (input.parentId && !parent) throw new Error('Página não encontrada.');
      const isPrivate = parent ? parent.private : input.private;
      const siblings = all.filter((i) => i.orgId === orgId && i.parentId === (parent?.id ?? null) && i.private === isPrivate);
      const item: StoredItem = {
        id: crypto.randomUUID(),
        orgId,
        parentId: parent?.id ?? null,
        order: orderAt(siblings.length + 1),
        title: clean(input.title),
        icon: (input.icon ?? '').slice(0, DOCS_LIMITS.icon),
        private: isPrivate,
        createdBy: email,
        updatedAt: now(),
        updatedBy: email,
      };
      ctx.save(KEYS.items, [...all, item]);
      return toDocItem(item, email, org);
    },
    updateDocItem(token, itemId, patch) {
      const { item, email, org } = find(token, itemId);
      if (!canEdit(item, email, org)) throw new Error('Você não tem permissão para fazer isso.');
      const next: StoredItem = {
        ...item,
        ...(patch.title !== undefined ? { title: clean(patch.title) } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon.slice(0, DOCS_LIMITS.icon) } : {}),
        updatedAt: now(),
        updatedBy: email,
      };
      ctx.save(KEYS.items, items().map((i) => (i.id === itemId ? next : i)));
      return toDocItem(next, email, org);
    },
    moveDocItem(token, itemId, parentId, beforeId, isPrivate) {
      const { item, email, org } = find(token, itemId);
      if (!canEdit(item, email, org)) throw new Error('Você não tem permissão para fazer isso.');
      const all = items();
      const branch = subtree(all, itemId);
      if (parentId && branch.some((i) => i.id === parentId)) throw new Error('Não dá para mover a página para dentro dela mesma.');
      const parent = parentId ? all.find((i) => i.id === parentId && visible(i, email)) : null;
      if (parentId && !parent) throw new Error('Página não encontrada.');
      if (parent && parent.private !== isPrivate) throw new Error('A página precisa ficar na mesma seção da página de cima.');
      if (isPrivate && !item.private && !branch.every((i) => i.createdBy === email)) {
        throw new Error('Só dá para levar ao Privado páginas que você criou (incluindo as subpáginas).');
      }
      const branchIds = new Set(branch.map((i) => i.id));
      const moved = all.map((i) => (branchIds.has(i.id) ? { ...i, private: isPrivate } : i));
      const self = { ...moved.find((i) => i.id === itemId)!, parentId: parent?.id ?? null };
      const siblings = moved
        .filter((i) => i.id !== itemId && i.orgId === item.orgId && i.parentId === self.parentId && i.private === isPrivate)
        .sort((a, b) => a.order.localeCompare(b.order));
      const at = beforeId ? siblings.findIndex((i) => i.id === beforeId) : -1;
      siblings.splice(at === -1 ? siblings.length : at, 0, self);
      const orders = new Map(siblings.map((s, index) => [s.id, orderAt(index)]));
      ctx.save(
        KEYS.items,
        moved.map((i) => (i.id === itemId ? { ...self, order: orders.get(i.id)! } : orders.has(i.id) ? { ...i, order: orders.get(i.id)! } : i)),
      );
      return list(item.orgId, email, org);
    },
    deleteDocItem(token, itemId) {
      const { item, email, org } = find(token, itemId);
      if (!canDelete(item, email, org)) throw new Error('Você não tem permissão para fazer isso.');
      const branch = subtree(items(), itemId);
      if (role(org) !== 'ADMIN' && !branch.every((i) => i.createdBy === email)) {
        throw new Error('Esta página tem subpáginas de outras pessoas. Mova-as antes, ou peça ao Administrador do app.');
      }
      const ids = new Set(branch.map((i) => i.id));
      ctx.save(KEYS.items, items().filter((i) => !ids.has(i.id)));
      const stored = updates();
      for (const id of ids) delete stored[id];
      ctx.save(KEYS.updates, stored);
      ctx.save('smarthub.mock.docs.images', storedImages().filter((img) => !ids.has(img.itemId)));
      return [...ids];
    },
    openDocPage(token, itemId) {
      const { item, email, org } = find(token, itemId);
      return { item: toDocItem(item, email, org), sync: sync(itemId, 0) };
    },
    pushDocUpdate(token, itemId, data, since) {
      const { item, email, org } = find(token, itemId);
      if (!canEdit(item, email, org)) throw new Error('Você não tem permissão para fazer isso.');
      if (!data || data.length > DOCS_LIMITS.update) throw new Error('Edição grande demais. Cole o conteúdo em partes.');
      const stored = updates();
      stored[itemId] = [...(stored[itemId] ?? []), data];
      ctx.save(KEYS.updates, stored);
      notify(itemId);
      return sync(itemId, since);
    },
    pullDocUpdates(token, itemId, since) {
      find(token, itemId);
      return sync(itemId, since);
    },
    setDocCursor(token, itemId, cursor) {
      const { session, email } = find(token, itemId);
      const all = cursors();
      const marks = { ...(all[itemId] ?? {}) };
      if (cursor === null) delete marks[email];
      else marks[email] = { name: session.user.name || ctx.nameFromEmail(email), cursor, at: Date.now() };
      ctx.save(KEYS.cursors, { ...all, [itemId]: marks });
      notify(itemId);
    },
    watch(itemId, onData) {
      const set = listeners.get(itemId) ?? new Set<Listener>();
      set.add(onData);
      listeners.set(itemId, set);
      queueMicrotask(() => onData(snapshot(itemId)));
      return () => {
        set.delete(onData);
      };
    },
    ownsAttachment: (id) => storedImages().some((img) => img.id === id),
    uploadImage(token, input) {
      const { session, item, email, org } = find(token, input.recordId);
      if (!canEdit(item, email, org)) throw new Error('Você não tem permissão para fazer isso.');
      if (!isAllowedAttachment(input.name) || !/^image\/(png|jpeg|webp|gif)$/.test(input.mimeType)) {
        throw new Error(`Só imagens: PNG, JPG, WebP ou GIF (.${attachmentExtension(input.name)}).`);
      }
      if (input.data.length > ATTACHMENT_MAX_BASE64) throw new Error('O arquivo passa de 10 MB.');
      const image: StoredImage = { id: crypto.randomUUID(), itemId: item.id, name: input.name, mimeType: input.mimeType };
      images.set(image.id, input.data);
      ctx.save('smarthub.mock.docs.images', [...storedImages(), image]);
      return {
        id: image.id,
        name: image.name,
        mimeType: image.mimeType,
        size: Math.floor((input.data.length * 3) / 4),
        uploadedBy: session.user.email,
        uploadedByName: ctx.nameFromEmail(session.user.email),
        uploadedAt: now(),
      };
    },
    downloadImage(token, id) {
      const image = storedImages().find((img) => img.id === id);
      if (!image) throw new Error('Anexo não encontrado.');
      find(token, image.itemId);
      const data = images.get(id);
      if (!data) throw new Error('No modo de desenvolvimento, a imagem some ao recarregar a página.');
      return { name: image.name, mimeType: image.mimeType, data };
    },
  };
}
