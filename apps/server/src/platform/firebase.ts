import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import type { AuthAdmin, ConfigKey, FileStore, Mailer, Platform, Store, StoredDoc } from './types';

/**
 * Plataforma de produção: Firestore, Firebase Auth, Cloud Storage e Resend. ÚNICO arquivo do servidor que conhece o
 * Firebase Admin SDK. As credenciais vêm do ambiente das Functions (não há chave de conta de serviço no código).
 */
const LIVE = 'live';
const LOCKS = '_travas';

/** Tudo é texto (como nas abas da planilha); o que vier diferente vira texto. */
const asStrings = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v == null ? '' : String(v)]));

export function firebasePlatform(env: () => Partial<Record<ConfigKey, string>>): Platform {
  // Confere o app *padrão* pelo nome: o firebase-functions cria um app próprio ("__FIREBASE_FUNCTIONS_SDK__") ao
  // conferir o token, e "já existe algum app" faria pular o initializeApp() (erro app/no-app no getFirestore).
  if (!getApps().some((app) => app.name === '[DEFAULT]')) initializeApp();
  const db = getFirestore();
  const doc = (snap: FirebaseFirestore.DocumentSnapshot): StoredDoc => ({ id: snap.id, data: asStrings(snap.data() ?? {}) });

  const store: Store = {
    async all(collection) {
      return (await db.collection(collection).get()).docs.map(doc);
    },
    async where(collection, field, value) {
      return (await db.collection(collection).where(field, '==', value).get()).docs.map(doc);
    },
    async get(collection, id) {
      const snap = await db.collection(collection).doc(id).get();
      return snap.exists ? doc(snap) : null;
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
      // null dentro de um mapa = apagar o campo (FieldValue.delete), como na versão em memória.
      const convert = (value: unknown, nested: boolean): unknown => {
        if (value === null) return nested ? FieldValue.delete() : null;
        if (value && typeof value === 'object' && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, convert(v, true)]));
        return value;
      };
      const payload = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, convert(v, false)]));
      await db.collection(LIVE).doc(key).set({ ...payload, atualizado: FieldValue.serverTimestamp() }, { merge: true });
    },
    async getLive(key) {
      const snap = await db.collection(LIVE).doc(key).get();
      return snap.exists ? (snap.data() ?? null) : null;
    },
  };

  const adminAuth = getAuth();
  const auth: AuthAdmin = {
    async getUserByEmail(email) {
      try {
        const u = await adminAuth.getUserByEmail(email);
        return { uid: u.uid, email: (u.email ?? email).toLowerCase(), disabled: u.disabled };
      } catch (error) {
        if ((error as { code?: string }).code === 'auth/user-not-found') return null;
        throw error;
      }
    },
    async createUser(email, displayName) {
      const u = await adminAuth.createUser({ email, displayName, emailVerified: true });
      return { uid: u.uid, email: (u.email ?? email).toLowerCase(), disabled: u.disabled };
    },
    async setDisabled(uid, disabled) {
      await adminAuth.updateUser(uid, { disabled });
    },
    async setDisplayName(uid, displayName) {
      await adminAuth.updateUser(uid, { displayName });
    },
    async setPassword(uid, password) {
      // Quem chega aqui provou ser dono do e-mail (código por e-mail).
      await adminAuth.updateUser(uid, { password, emailVerified: true });
    },
    async revokeSessions(uid) {
      await adminAuth.revokeRefreshTokens(uid);
    },
  };

  const bucket = () => getStorage().bucket();
  const files: FileStore = {
    async save(path, bytes, contentType) {
      await bucket().file(path).save(Buffer.from(bytes), { contentType, resumable: false });
    },
    async read(path) {
      const [bytes] = await bucket().file(path).download();
      return new Uint8Array(bytes);
    },
    async remove(path) {
      await bucket().file(path).delete({ ignoreNotFound: true });
    },
  };

  const config = (key: ConfigKey) => {
    const value = env()[key];
    return value && value.trim() ? value.trim() : null;
  };

  const mailer: Mailer = {
    async send({ to, subject, text, html }) {
      const apiKey = config('RESEND_API_KEY');
      if (!apiKey) throw new Error('RESEND_API_KEY não configurada: e-mail não enviado.');
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          from: config('MAIL_FROM') ?? 'Zunogrid <no-reply@notifications.spiriton.com.br>',
          to: [to],
          reply_to: config('MAIL_REPLY_TO') ?? 'atendimento@spiriton.com.br',
          subject,
          text,
          html,
        }),
      });
      // O corpo do erro do Resend explica o motivo (ex.: domínio não verificado); vai para o log.
      if (!response.ok) throw new Error(`Resend respondeu ${response.status}: ${(await response.text()).slice(0, 300)}`);
    },
  };

  return { store, auth, mailer, files, config };
}
