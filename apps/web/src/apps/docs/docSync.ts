import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import type { DocCursor, DocItem, DocSync } from '@smarthub/shared';
import { api, errorMessage, watchDocChannel } from '../../api';

/**
 * Provedor Yjs do Documentos: liga o `Y.Doc` do editor ao servidor pela `api` (sem WebSocket).
 * - Envia: junta as mudanças locais a cada ~400 ms numa atualização só; uma chamada por vez; se falhar, guarda e tenta
 *   de novo (1 s, 2 s, 5 s, 10 s, 30 s).
 * - Recebe: escuta o canal `live/docs.<id>`; versão maior que a conhecida → `pullDocUpdates`. Reserva a cada 12 s com a
 *   aba visível.
 * - Cursores: o estado local do `awareness` (usuário + seleção) vai por `setDocCursor` no máximo 1×/s; os dos outros
 *   chegam pelo canal e viram estados remotos do `awareness` (é o que o BlockNote desenha).
 */

const PUSH_DELAY_MS = 400;
const CURSOR_EVERY_MS = 1_000;
const BACKUP_PULL_MS = 12_000;
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export type SyncStatus = { kind: 'saved' } | { kind: 'saving' } | { kind: 'offline' } | { kind: 'error'; message: string };

export interface Person {
  key: string;
  name: string;
  color: string;
}

const COLORS = ['#7048e8', '#1c7ed6', '#0ca678', '#f08c00', '#e64980', '#ae3ec9', '#d6336c', '#1098ad'];

export function colorFor(key: string): string {
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length]!;
}

/** Id de cliente do awareness para a pessoa remota (estável pela chave). */
function clientIdFor(key: string): number {
  let hash = 7;
  for (const ch of key) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
  return (hash % 2_000_000_000) + 1;
}

/** Mesma chave que o servidor dá ao e-mail (base64url). */
function personKey(email: string): string {
  const bytes = new TextEncoder().encode(email);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class DocSyncProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  status: SyncStatus = { kind: 'saved' };
  people: Person[] = [];

  private seq = 0;
  private pending: Uint8Array[] = [];
  private inflight = false;
  private pulling = false;
  private pullAgain = false;
  private failures = 0;
  private canEdit = false;
  private destroyed = false;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCursorAt = 0;
  private lastCursor: string | null = null;
  private backup: ReturnType<typeof setInterval> | null = null;
  private stopChannel: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private remoteIds = new Map<string, number>();
  private readonly myKeys: Set<string>;

  constructor(
    private readonly itemId: string,
    private readonly token: string,
    me: { email: string; name: string },
  ) {
    this.myKeys = new Set([personKey(me.email.toLowerCase()), me.email.toLowerCase()]);
    this.awareness.setLocalStateField('user', { name: me.name, color: colorFor(personKey(me.email.toLowerCase())) });
  }

  /** Busca a página e o conteúdo; aplica antes de o editor montar (evita parágrafos vazios duplicados). */
  async start(): Promise<DocItem> {
    const opened = await api.openDocPage(this.token, this.itemId);
    this.canEdit = opened.item.canEdit;
    this.apply(opened.sync);
    this.doc.on('update', this.onLocalUpdate);
    this.awareness.on('update', this.onAwareness);
    this.stopChannel = watchDocChannel(this.itemId, this.onChannel, () => this.setStatus({ kind: 'offline' }));
    this.backup = setInterval(() => {
      if (document.visibilityState === 'visible') void this.pull();
    }, BACKUP_PULL_MS);
    window.addEventListener('beforeunload', this.onUnload);
    return opened.item;
  }

  /** Há edição local que ainda não chegou ao servidor. */
  get dirty(): boolean {
    return this.pending.length > 0 || this.inflight;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  destroy(): void {
    if (this.destroyed) return;
    // Último envio (sem esperar) e tira o cursor.
    if (this.pending.length) void this.flush();
    void api.setDocCursor(this.token, this.itemId, null).catch(() => undefined);
    this.destroyed = true;
    this.doc.off('update', this.onLocalUpdate);
    this.awareness.off('update', this.onAwareness);
    this.stopChannel?.();
    if (this.backup) clearInterval(this.backup);
    if (this.pushTimer) clearTimeout(this.pushTimer);
    if (this.cursorTimer) clearTimeout(this.cursorTimer);
    window.removeEventListener('beforeunload', this.onUnload);
    this.awareness.destroy();
    this.listeners.clear();
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private setStatus(status: SyncStatus) {
    this.status = status;
    this.emit();
  }

  private apply(sync: DocSync) {
    Y.transact(
      this.doc,
      () => {
        if (sync.state) Y.applyUpdate(this.doc, fromBase64(sync.state), this);
        for (const update of sync.updates) Y.applyUpdate(this.doc, fromBase64(update.data), this);
      },
      this,
    );
    this.seq = Math.max(this.seq, sync.seq);
  }

  private onLocalUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || !this.canEdit || this.destroyed) return;
    this.pending.push(update);
    if (this.status.kind === 'saved') this.setStatus({ kind: 'saving' });
    if (!this.pushTimer) this.pushTimer = setTimeout(() => void this.flush(), PUSH_DELAY_MS);
  };

  private async flush(): Promise<void> {
    this.pushTimer = null;
    if (this.inflight || !this.pending.length) return;
    const batch = this.pending.length === 1 ? this.pending[0]! : Y.mergeUpdates(this.pending);
    this.pending = [];
    this.inflight = true;
    try {
      const sync = await api.pushDocUpdate(this.token, this.itemId, toBase64(batch), this.seq);
      this.failures = 0;
      if (!this.destroyed) this.apply(sync);
    } catch (err) {
      this.pending.unshift(batch);
      if (this.destroyed) return;
      const message = errorMessage(err);
      const network = /rede|conex|network|fetch|internal|unavailable|deadline/i.test(message);
      this.setStatus(network ? { kind: 'offline' } : { kind: 'error', message });
      const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]!;
      this.pushTimer = setTimeout(() => void this.flush(), wait);
      return;
    } finally {
      this.inflight = false;
    }
    if (this.destroyed) return;
    if (this.pending.length) {
      if (!this.pushTimer) this.pushTimer = setTimeout(() => void this.flush(), PUSH_DELAY_MS);
    } else {
      this.setStatus({ kind: 'saved' });
    }
  }

  private async pull(): Promise<void> {
    if (this.pulling) {
      this.pullAgain = true;
      return;
    }
    this.pulling = true;
    try {
      const sync = await api.pullDocUpdates(this.token, this.itemId, this.seq);
      if (!this.destroyed) this.apply(sync);
      if (this.status.kind === 'offline' && !this.dirty) this.setStatus({ kind: 'saved' });
    } catch {
      // a reserva tenta de novo
    } finally {
      this.pulling = false;
    }
    if (this.pullAgain && !this.destroyed) {
      this.pullAgain = false;
      void this.pull();
    }
  }

  private onChannel = (data: { version: string; cursors: DocCursor[] }) => {
    if (this.destroyed) return;
    if (Number(data.version) > this.seq) void this.pull();
    this.applyCursors(data.cursors.filter((c) => !this.myKeys.has(c.key)));
  };

  private applyCursors(cursors: DocCursor[]) {
    const added: number[] = [];
    const updated: number[] = [];
    const removed: number[] = [];
    const seen = new Set<string>();
    const now = Date.now();
    const people: Person[] = [];
    for (const c of cursors) {
      let state: Record<string, unknown> | null = null;
      try {
        state = JSON.parse(c.cursor) as Record<string, unknown>;
      } catch {
        state = null;
      }
      const color = colorFor(c.key);
      people.push({ key: c.key, name: c.name, color });
      seen.add(c.key);
      const id = this.remoteIds.get(c.key) ?? clientIdFor(c.key);
      const fresh = !this.remoteIds.has(c.key);
      this.remoteIds.set(c.key, id);
      const prev = this.awareness.meta.get(id);
      this.awareness.states.set(id, { user: { name: c.name, color }, ...(state && typeof state.cursor === 'object' ? { cursor: state.cursor } : {}) });
      this.awareness.meta.set(id, { clock: (prev?.clock ?? 0) + 1, lastUpdated: now });
      (fresh ? added : updated).push(id);
    }
    for (const [key, id] of this.remoteIds) {
      if (seen.has(key)) continue;
      this.remoteIds.delete(key);
      this.awareness.states.delete(id);
      this.awareness.meta.delete(id);
      removed.push(id);
    }
    if (added.length || updated.length || removed.length) {
      this.awareness.emit('change', [{ added, updated, removed }, 'remote']);
      this.awareness.emit('update', [{ added, updated, removed }, 'remote']);
    }
    this.people = people.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    this.emit();
  }

  private onAwareness = (_changes: unknown, origin: unknown) => {
    if (origin !== 'local' || this.destroyed) return;
    const local = this.awareness.getLocalState();
    const cursor = JSON.stringify({ cursor: local?.cursor ?? null });
    if (cursor === this.lastCursor) return;
    this.lastCursor = cursor;
    if (this.cursorTimer) return;
    const wait = Math.max(0, CURSOR_EVERY_MS - (Date.now() - this.lastCursorAt));
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      this.lastCursorAt = Date.now();
      if (!this.destroyed && this.lastCursor) void api.setDocCursor(this.token, this.itemId, this.lastCursor).catch(() => undefined);
    }, wait);
  };

  private onUnload = (event: BeforeUnloadEvent) => {
    if (!this.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  };
}
