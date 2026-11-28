/**
 * Firebase no navegador: Auth (login), a Function `api` (todas as chamadas ao servidor) e o Firestore (só para escutar
 * os documentos "ao vivo"). A configuração abaixo é pública por natureza (vai para qualquer navegador); quem protege
 * os dados são as regras do Firestore/Storage e o servidor.
 *
 * Só `src/api` usa este arquivo.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, initializeAuth, type Auth } from 'firebase/auth';
import { doc, getFirestore, onSnapshot, type Firestore } from 'firebase/firestore';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';

const config = {
  apiKey: 'AIzaSyCnlx5H9rx7IIsdpo86SIsqFgcOPWwpXo0',
  authDomain: 'zunogrid.firebaseapp.com',
  projectId: 'zunogrid',
  storageBucket: 'zunogrid.firebasestorage.app',
  messagingSenderId: '1044902836796',
  appId: '1:1044902836796:web:e9a92dd871d8c6021fe139',
};

export const REGION = 'southamerica-east1';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let functions: Functions | null = null;
let firestore: Firestore | null = null;

function firebaseApp(): FirebaseApp {
  return (app ??= initializeApp(config));
}

export function firebaseAuth(): Auth {
  if (auth) return auth;
  try {
    // Sessão guardada no navegador (continua logado ao reabrir), sem popup/redirect (não usamos login social).
    auth = initializeAuth(firebaseApp(), { persistence: browserLocalPersistence });
  } catch {
    auth = getAuth(firebaseApp());
  }
  return auth;
}

/** Chama a Function `api` com o nome da função do servidor e os argumentos. */
export async function callFunction(name: string, args: unknown[]): Promise<unknown> {
  functions ??= getFunctions(firebaseApp(), REGION);
  const result = await httpsCallable<{ name: string; args: unknown[] }, unknown>(functions, 'api', { timeout: 70_000 })({ name, args });
  return result.data;
}

/** Escuta um documento "ao vivo" (live/{key}); devolve a função que para de escutar. */
export function watchLive(key: string, onChange: (data: Record<string, unknown> | null) => void, onError: () => void): () => void {
  firestore ??= getFirestore(firebaseApp());
  return onSnapshot(
    doc(firestore, 'live', key),
    (snap) => onChange(snap.exists() ? (snap.data() as Record<string, unknown>) : null),
    () => onError(),
  );
}
