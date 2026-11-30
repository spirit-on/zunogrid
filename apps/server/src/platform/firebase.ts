import { initializeApp, getApps } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import type { AuthAdmin, ConfigKey, FileStore, HttpClient, Mailer, Platform, Pusher, Store, StoredDoc } from './types';
import { liveKitServer } from './livekit';
import { recordStoreOp } from './context';

/**
 * Plataforma de produção: Firestore, Firebase Auth, Cloud Storage e Resend. ÚNICO arquivo do servidor que conhece o
 * Firebase Admin SDK. As credenciais vêm do ambiente das Functions (não há chave de conta de serviço no código).
 */
const LIVE = 'live';
const LOCKS = '_travas';
const LIVE_PUBLIC = 'live_pub';

/** Merge do Firestore: null dentro de um mapa = apagar o campo (FieldValue.delete), como na versão em memória. */
function mergePayload(data: Record<string, unknown>): Record<string, unknown> {
  const convert = (value: unknown, nested: boolean): unknown => {
    if (value === null) return nested ? FieldValue.delete() : null;
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, convert(v, true)]));
    return value;
  };
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, convert(v, false)]));
}

/** Tudo é texto (como nas abas da planilha); o que vier diferente vira texto. */
const asStrings = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v == null ? '' : String(v)]));

/** Troca o nome do remetente mantendo o endereço (o domínio verificado no Resend). */
function fromWithName(from: string, name?: string): string {
  const clean = (name ?? '').replace(/["<>\r\n]/g, '').trim();
  if (!clean) return from;
  const address = from.match(/<([^>]+)>/)?.[1] ?? from.trim();
  return `"${clean}" <${address}>`;
}

export function firebasePlatform(env: () => Partial<Record<ConfigKey, string>>): Platform {
  // Confere o app *padrão* pelo nome: o firebase-functions cria um app próprio ("__FIREBASE_FUNCTIONS_SDK__") ao
  // conferir o token, e "já existe algum app" faria pular o initializeApp() (erro app/no-app no getFirestore).
  if (!getApps().some((app) => app.name === '[DEFAULT]')) initializeApp();
  const db = getFirestore();
  // gRPC (o padrão): um canal HTTP/2 aberto e reaproveitado por todas as chamadas da instância. Com `preferRest`, cada
  // operação levava ~350 ms em produção (log das chamadas lentas), e uma chamada faz de 5 a 20 delas.

  const doc = (snap: FirebaseFirestore.DocumentSnapshot): StoredDoc => ({ id: snap.id, data: asStrings(snap.data() ?? {}) });

  const store: Store = {
    async all(collection) {
      return (await db.collection(collection).get()).docs.map(doc);
    },
    async where(collection, filters, limit) {
      let query: FirebaseFirestore.Query = db.collection(collection);
      for (const [field, value] of Object.entries(filters)) query = query.where(field, '==', value);
      if (limit) query = query.limit(limit);
      return (await query.get()).docs.map(doc);
    },
    async count(collection, filters) {
      let query: FirebaseFirestore.Query = db.collection(collection);
      for (const [field, value] of Object.entries(filters)) query = query.where(field, '==', value);
      return (await query.count().get()).data().count;
    },
    async get(collection, id) {
      const snap = await db.collection(collection).doc(id).get();
      return snap.exists ? doc(snap) : null;
    },
    async create(collection, id, data) {
      try {
        await db.collection(collection).doc(id).create(data);
        return true;
      } catch (error) {
        if ((error as { code?: number }).code === 6) return false; // ALREADY_EXISTS
        throw error;
      }
    },
    async set(collection, id, data) {
      await db.collection(collection).doc(id).set(data);
    },
    async update(collection, id, patch) {
      await db.collection(collection).doc(id).update(patch);
    },
    async remove(collection, ids) {
      // Lotes de até 500 operações.
      for (let i = 0; i < ids.length; i += 450) {
        const batch = db.batch();
        for (const id of ids.slice(i, i + 450)) batch.delete(db.collection(collection).doc(id));
        await batch.commit();
      }
    },
    async tryLock(key, holder, ttlMs) {
      const ref = db.collection(LOCKS).doc(key);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.data() as { holder?: string; until?: number } | undefined;
        if (current?.holder && current.holder !== holder && (current.until ?? 0) > Date.now()) return false;
        tx.set(ref, { holder, until: Date.now() + ttlMs });
        return true;
      });
    },
    async unlock(key, holder) {
      const ref = db.collection(LOCKS).doc(key);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.data()?.holder === holder) tx.delete(ref);
      });
    },
    async mergeLive(key, data) {
      await db.collection(LIVE).doc(key).set({ ...mergePayload(data), atualizado: FieldValue.serverTimestamp() }, { merge: true });
    },
    async mergePublic(id, data) {
      await db.collection(LIVE_PUBLIC).doc(id).set(data, { merge: true });
    },
    async replacePublic(id, data) {
      await db.collection(LIVE_PUBLIC).doc(id).set(data);
    },
    async getPublic(id) {
      const snap = await db.collection(LIVE_PUBLIC).doc(id).get();
      return snap.exists ? (snap.data() ?? null) : null;
    },
    async getLive(key) {
      const snap = await db.collection(LIVE).doc(key).get();
      return snap.exists ? (snap.data() ?? null) : null;
    },
    async removeLive(keys) {
      for (let i = 0; i < keys.length; i += 450) {
        const batch = db.batch();
        for (const key of keys.slice(i, i + 450)) batch.delete(db.collection(LIVE).doc(key));
        await batch.commit();
      }
    },
  };

  // Auth e Storage carregam só quando usados (pesam na subida e a maioria das chamadas não precisa deles).
  let authModule: Promise<import('firebase-admin/auth').Auth> | null = null;
  const adminAuthP = () => (authModule ??= import('firebase-admin/auth').then((m) => m.getAuth()));
  const auth: AuthAdmin = {
    async getUserByEmail(email) {
      try {
        const u = await (await adminAuthP()).getUserByEmail(email);
        return { uid: u.uid, email: (u.email ?? email).toLowerCase(), disabled: u.disabled };
      } catch (error) {
        if ((error as { code?: string }).code === 'auth/user-not-found') return null;
        throw error;
      }
    },
    async createUser(email, displayName) {
      const u = await (await adminAuthP()).createUser({ email, displayName, emailVerified: true });
      return { uid: u.uid, email: (u.email ?? email).toLowerCase(), disabled: u.disabled };
    },
    async setDisabled(uid, disabled) {
      await (await adminAuthP()).updateUser(uid, { disabled });
    },
    async setDisplayName(uid, displayName) {
      await (await adminAuthP()).updateUser(uid, { displayName });
    },
    async setPassword(uid, password) {
      // Quem chega aqui provou ser dono do e-mail (código por e-mail).
      await (await adminAuthP()).updateUser(uid, { password, emailVerified: true });
    },
    async revokeSessions(uid) {
      await (await adminAuthP()).revokeRefreshTokens(uid);
    },
    async createCustomToken(uid) {
      // Assina pela API do IAM (signBlob): a conta de serviço da Function precisa do papel "Service Account Token
      // Creator" sobre ela mesma.
      return await (await adminAuthP()).createCustomToken(uid);
    },
  };

  let storageModule: Promise<ReturnType<import('firebase-admin/storage').Storage['bucket']>> | null = null;
  const bucketP = () => (storageModule ??= import('firebase-admin/storage').then((m) => m.getStorage().bucket()));
  const files: FileStore = {
    async save(path, bytes, contentType) {
      await (await bucketP()).file(path).save(Buffer.from(bytes), { contentType, resumable: false });
    },
    async read(path) {
      const [bytes] = await (await bucketP()).file(path).download();
      return new Uint8Array(bytes);
    },
    async remove(path) {
      await (await bucketP()).file(path).delete({ ignoreNotFound: true });
    },
    async removePrefix(prefix) {
      if (!prefix.endsWith('/') || prefix.split('/').filter(Boolean).length < 3) throw new Error(`Prefixo amplo demais: ${prefix}`);
      await (await bucketP()).deleteFiles({ prefix, force: true });
    },
    async signUpload(path, contentType, ttlMs) {
      await ensureCors();
      const [url] = await (await bucketP()).file(path).getSignedUrl({ version: 'v4', action: 'write', expires: Date.now() + ttlMs, contentType });
      return url;
    },
    async signRead(path, ttlMs, downloadName) {
      const [url] = await (await bucketP())
        .file(path)
        .getSignedUrl({
          version: 'v4',
          action: 'read',
          expires: Date.now() + ttlMs,
          ...(downloadName ? { responseDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}` } : {}),
        });
      return url;
    },
    async stat(path) {
      try {
        const [meta] = await (await bucketP()).file(path).getMetadata();
        return { size: Number(meta.size) || 0, contentType: String(meta.contentType ?? '') };
      } catch (error) {
        if ((error as { code?: number }).code === 404) return null;
        throw error;
      }
    },
  };

  /**
   * O navegador envia e lê direto do bucket (links assinados): o bucket precisa de CORS para o site. Confere uma vez por
   * instância e grava se faltar (sem passo manual no console).
   */
  let corsChecked: Promise<void> | null = null;
  const ensureCors = () =>
    (corsChecked ??= (async () => {
      const bucket = await bucketP();
      const origins = [config('APP_URL') ?? 'https://zunogrid.web.app', 'https://zunogrid.firebaseapp.com', 'http://localhost:5173'];
      const [meta] = await bucket.getMetadata();
      const current = (meta.cors ?? []) as { origin?: string[]; method?: string[] }[];
      const ok = current.some((rule) => origins.every((o) => rule.origin?.includes(o)) && ['PUT', 'GET'].every((m) => rule.method?.includes(m)));
      if (ok) return;
      await bucket.setCorsConfiguration([
        { origin: origins, method: ['PUT', 'GET', 'HEAD'], responseHeader: ['Content-Type', 'Content-Range', 'Accept-Ranges', 'Content-Length'], maxAgeSeconds: 3600 },
      ]);
    })().catch((error) => {
      corsChecked = null;
      throw error;
    }));

  let webPushModule: Promise<typeof import('web-push')> | null = null;
  const webPushP = () => (webPushModule ??= import('web-push').then((m) => ((m as { default?: typeof import('web-push') }).default ?? m) as typeof import('web-push')));
  const push: Pusher = {
    async send(target, payload, keys, subject) {
      const webPush = await webPushP();
      try {
        await webPush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 3600,
          timeout: 5000,
        });
        return 'ok';
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return 'gone';
        throw error;
      }
    },
  };

  const config = (key: ConfigKey) => {
    const value = env()[key];
    return value && value.trim() ? value.trim() : null;
  };

  const mailer: Mailer = {
    async send({ to, subject, text, html, attachments, replyTo, headers, fromName }) {
      const apiKey = config('RESEND_API_KEY');
      if (!apiKey) throw new Error('RESEND_API_KEY não configurada: e-mail não enviado.');
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          from: fromWithName(config('MAIL_FROM') ?? 'Zunogrid <no-reply@notifications.spiriton.com.br>', fromName),
          to: [to],
          reply_to: replyTo || (config('MAIL_REPLY_TO') ?? 'atendimento@spiriton.com.br'),
          ...(headers ? { headers } : {}),
          subject,
          text,
          html,
          ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.content, content_type: a.contentType })) } : {}),
        }),
      });
      // O corpo do erro do Resend explica o motivo (ex.: domínio não verificado); vai para o log.
      if (!response.ok) throw new Error(`Resend respondeu ${response.status}: ${(await response.text()).slice(0, 300)}`);
    },
  };

  const meet = liveKitServer(() => ({ url: config('LIVEKIT_URL'), apiKey: config('LIVEKIT_API_KEY'), apiSecret: config('LIVEKIT_API_SECRET') }));

  // Mede cada operação no banco (o log das chamadas lentas diz quantas e quanto tempo foi do banco).
  const timed = Object.fromEntries(
    Object.entries(store).map(([name, fn]) => [
      name,
      async (...args: unknown[]) => {
        const started = Date.now();
        try {
          return await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
        } finally {
          recordStoreOp(Date.now() - started);
        }
      },
    ]),
  ) as unknown as Store;
  const http: HttpClient = {
    async request(url, init) {
      const response = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: AbortSignal.timeout(init.timeoutMs ?? 20_000) });
      return { status: response.status, body: await response.text() };
    },
  };
  return { store: timed, http, auth, mailer, files, push, meet, config };
}
