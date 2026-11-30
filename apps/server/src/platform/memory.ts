import type { AuthAdmin, AuthUserRecord, Email, FileStore, HttpClient, Mailer, MeetGrant, MeetServer, Platform, Pusher, Store, StoredDoc, ConfigKey } from './types';

/** Plataforma em memória, para os testes (o mesmo papel dos fakes do Apps Script de antes). */
/**
 * Como o merge do Firestore: mapas se mesclam; null *dentro de um mapa* apaga o campo (FieldValue.delete); null no
 * primeiro nível fica null.
 */
function mergeDoc(target: Record<string, unknown>, patch: Record<string, unknown>, nested: boolean, keepNulls = false): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) {
      if (nested && !keepNulls) delete out[k];
      else out[k] = null;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const current = out[k];
      out[k] = mergeDoc(current && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, unknown>) : {}, v as Record<string, unknown>, true, keepNulls);
    } else out[k] = structuredClone(v);
  }
  return out;
}

export function memoryPlatform(config: Partial<Record<ConfigKey, string>> = {}) {
  const collections = new Map<string, Map<string, Record<string, string>>>();
  const locks = new Map<string, { holder: string; until: number }>();
  const live = new Map<string, Record<string, unknown>>();
  const pub = new Map<string, Record<string, unknown>>();
  const coll = (name: string) => {
    let c = collections.get(name);
    if (!c) collections.set(name, (c = new Map()));
    return c;
  };
  const copy = (id: string, data: Record<string, string>): StoredDoc => ({ id, data: { ...data } });

  const store: Store = {
    async all(name) {
      return [...coll(name)].map(([id, data]) => copy(id, data));
    },
    async where(name, filters, limit) {
      const entries = Object.entries(filters);
      const found = [...coll(name)].filter(([, d]) => entries.every(([field, value]) => d[field] === value)).map(([id, data]) => copy(id, data));
      return limit ? found.slice(0, limit) : found;
    },
    async count(name, filters) {
      const entries = Object.entries(filters);
      return [...coll(name)].filter(([, d]) => entries.every(([field, value]) => d[field] === value)).length;
    },
    async get(name, id) {
      const d = coll(name).get(id);
      return d ? copy(id, d) : null;
    },
    async create(name, id, data) {
      if (coll(name).has(id)) return false;
      coll(name).set(id, { ...data });
      return true;
    },
    async set(name, id, data) {
      coll(name).set(id, { ...data });
    },
    async update(name, id, patch) {
      const d = coll(name).get(id);
      if (!d) throw new Error(`Documento ${name}/${id} não existe.`);
      coll(name).set(id, { ...d, ...patch });
    },
    async remove(name, ids) {
      for (const id of ids) coll(name).delete(id);
    },
    async tryLock(key, holder, ttlMs) {
      const now = Date.now();
      const current = locks.get(key);
      if (current && current.holder !== holder && current.until > now) return false;
      locks.set(key, { holder, until: now + ttlMs });
      return true;
    },
    async unlock(key, holder) {
      if (locks.get(key)?.holder === holder) locks.delete(key);
    },
    async mergeLive(key, data) {
      live.set(key, mergeDoc(live.get(key) ?? {}, data, false));
    },
    async getLive(key) {
      const d = live.get(key);
      return d ? structuredClone(d) : null;
    },
    async removeLive(keys) {
      for (const key of keys) live.delete(key);
    },
    async mergePublic(id, data) {
      pub.set(id, mergeDoc(pub.get(id) ?? {}, data, false, true));
    },
    async replacePublic(id, data) {
      pub.set(id, structuredClone(data));
    },
    async getPublic(id) {
      const d = pub.get(id);
      return d ? structuredClone(d) : null;
    },
  };

  const users = new Map<string, AuthUserRecord & { displayName: string; revoked: number; password: string }>();
  const auth: AuthAdmin = {
    async getUserByEmail(email) {
      const u = users.get(email.toLowerCase());
      return u ? { uid: u.uid, email: u.email, disabled: u.disabled } : null;
    },
    async createUser(email, displayName) {
      const record = { uid: `uid-${users.size + 1}`, email: email.toLowerCase(), disabled: false, displayName, revoked: 0, password: '' };
      users.set(record.email, record);
      return { uid: record.uid, email: record.email, disabled: false };
    },
    async setDisabled(uid, disabled) {
      for (const u of users.values()) if (u.uid === uid) u.disabled = disabled;
    },
    async setDisplayName(uid, displayName) {
      for (const u of users.values()) if (u.uid === uid) u.displayName = displayName;
    },
    async setPassword(uid, password) {
      for (const u of users.values()) if (u.uid === uid) u.password = password;
    },
    async revokeSessions(uid) {
      for (const u of users.values()) if (u.uid === uid) u.revoked++;
    },
    async createCustomToken(uid) {
      return `custom:${uid}`;
    },
  };

  const outbox: Email[] = [];
  const mailer: Mailer = {
    async send(email) {
      outbox.push(email);
    },
  };

  const blobs = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const files: FileStore = {
    async save(path, bytes, contentType) {
      blobs.set(path, { bytes, contentType });
    },
    async read(path) {
      const blob = blobs.get(path);
      if (!blob) throw new Error(`Arquivo ${path} não existe.`);
      return blob.bytes;
    },
    async remove(path) {
      blobs.delete(path);
    },
    async removePrefix(prefix) {
      if (!prefix.endsWith('/') || prefix.split('/').filter(Boolean).length < 3) throw new Error(`Prefixo amplo demais: ${prefix}`);
      for (const path of [...blobs.keys()]) if (path.startsWith(prefix)) blobs.delete(path);
    },
    async signUpload(path, contentType, ttlMs) {
      return `mem://put/${path}?type=${encodeURIComponent(contentType)}&ttl=${ttlMs}`;
    },
    async signRead(path, ttlMs, downloadName) {
      return `mem://get/${path}?ttl=${ttlMs}${downloadName ? `&download=${encodeURIComponent(downloadName)}` : ''}`;
    },
    async stat(path) {
      const blob = blobs.get(path);
      return blob ? { size: blob.bytes.length, contentType: blob.contentType } : null;
    },
  };

  /** Push enviados; endpoints em `gonePush` respondem que a inscrição acabou. */
  const pushes: { endpoint: string; payload: string }[] = [];
  const gonePush = new Set<string>();
  const push: Pusher = {
    async send(target, payload) {
      if (gonePush.has(target.endpoint)) return 'gone';
      pushes.push({ endpoint: target.endpoint, payload });
      return 'ok';
    },
  };

  /** LiveKit de mentira: salas (nome → identidades dentro), tokens emitidos e quem foi removido. */
  const meetState = {
    configured: true,
    /** Nome de quem está numa sala (os testes põem; sem nome, a identidade). */
    names: new Map<string, string>(),
    rooms: new Map<string, { max: number; people: Set<string>; startedAt: number }>(),
    tokens: [] as MeetGrant[],
    removed: [] as { room: string; identity: string }[],
    deleted: [] as string[],
  };
  const meet: MeetServer = {
    url: () => (meetState.configured ? (config.LIVEKIT_URL ?? 'wss://livekit.test') : null),
    async token(grant) {
      meetState.tokens.push(grant);
      return `mem-token:${JSON.stringify(grant)}`;
    },
    async ensureRoom(room, maxParticipants) {
      if (!meetState.rooms.has(room)) meetState.rooms.set(room, { max: maxParticipants, people: new Set(), startedAt: Date.now() });
      return { startedAt: meetState.rooms.get(room)!.startedAt };
    },
    async countParticipants(rooms) {
      const out: Record<string, number> = {};
      for (const name of rooms) {
        const room = meetState.rooms.get(name);
        if (room) out[name] = room.people.size;
      }
      return out;
    },
    async listParticipants(room) {
      return [...(meetState.rooms.get(room)?.people ?? [])].map((identity) => ({ identity, name: meetState.names.get(identity) ?? identity }));
    },
    async removeParticipant(room, identity) {
      meetState.removed.push({ room, identity });
      meetState.rooms.get(room)?.people.delete(identity);
    },
    async deleteRoom(room) {
      meetState.deleted.push(room);
      meetState.rooms.delete(room);
    },
  };

  // HTTP de fora: os testes trocam `httpState.handler` (padrão: 404) e leem `requests`.
  const httpState = {
    requests: [] as { url: string; method: string; headers: Record<string, string>; body: unknown }[],
    handler: (_req: { url: string; method: string; body: unknown }): { status: number; body: unknown } => ({ status: 404, body: { error: 'not found' } }),
  };
  const http: HttpClient = {
    async request(url, init) {
      await Promise.resolve();
      const body = init.body ? JSON.parse(init.body) : null;
      httpState.requests.push({ url, method: init.method, headers: init.headers ?? {}, body });
      const res = httpState.handler({ url, method: init.method, body });
      return { status: res.status, body: typeof res.body === 'string' ? res.body : JSON.stringify(res.body) };
    },
  };

  const platform: Platform = { store, http, auth, mailer, files, push, meet, config: (key) => config[key] ?? null };
  return { platform, collections, users, outbox, blobs, live, pub, pushes, gonePush, meetState, httpState };
}
