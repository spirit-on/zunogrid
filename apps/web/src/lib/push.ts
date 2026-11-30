import { api, useMocks } from '../api';
import { isDesktopApp } from './desktop';

/**
 * Notificações push (Web Push padrão). O service worker (`public/sw.js`) mostra a notificação; a inscrição vai para o
 * servidor (`savePushSubscription`), que manda as mensagens das Conversas. No iPhone/iPad só funciona com o Zunogrid
 * adicionado à tela de início (app instalado).
 */

export type PushSupport = 'ok' | 'ios-install' | 'desktop' | 'unsupported';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  // App de desktop (Electron): não há Web Push; os avisos vêm pelo canal da pessoa enquanto o app está aberto.
  if (isDesktopApp()) return 'desktop';
  if (useMocks) return 'unsupported';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIos() && !standalone()) return 'ios-install';
  return supported ? 'ok' : 'unsupported';
}

export function pushPermission(): NotificationPermission | 'unsupported' {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

let registration: Promise<ServiceWorkerRegistration> | null = null;
function serviceWorker(): Promise<ServiceWorkerRegistration> {
  return (registration ??= navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready));
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function subscribe(token: string, publicKey: string): Promise<void> {
  const reg = await serviceWorker();
  let sub = await reg.pushManager.getSubscription();
  // Chave do servidor mudou: inscreve de novo.
  const current = sub?.options.applicationServerKey;
  if (sub && current && new Uint8Array(current).join(',') !== keyBytes(publicKey).join(',')) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('O navegador não entregou a inscrição.');
  await api.savePushSubscription(token, { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
}

/** Pede a permissão (precisa vir de um toque) e inscreve este aparelho. */
export async function enablePush(token: string, publicKey: string): Promise<void> {
  if (pushSupport() !== 'ok' || !publicKey) throw new Error('Este navegador não recebe notificações.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('As notificações foram bloqueadas. Libere nas configurações do navegador.');
  await subscribe(token, publicKey);
}

/** Com a permissão já dada, confere a inscrição (o navegador pode trocá-la) sem perguntar nada. */
export async function refreshPush(token: string, publicKey: string): Promise<void> {
  if (pushSupport() !== 'ok' || !publicKey || pushPermission() !== 'granted') return;
  await subscribe(token, publicKey).catch(() => undefined);
}

export async function disablePush(token: string): Promise<void> {
  if (pushSupport() !== 'ok') return;
  const sub = await (await serviceWorker()).pushManager.getSubscription();
  if (!sub) return;
  await api.removePushSubscription(token, sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}
