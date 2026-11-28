/**
 * Cloud Functions (entrada do deploy). Uma Function só, `api`: o front manda { name, args } (ver
 * apps/web/src/api/index.ts) e a identidade vem do token do Firebase Auth que o SDK anexa à chamada.
 */
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { handlers, PublicError, runCall } from './index';
import { firebasePlatform } from './platform/firebase';
import type { Platform } from './platform/types';

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const APP_URL = defineString('APP_URL', { default: 'https://zunogrid.web.app' });
const OWNER_EMAILS = defineString('OWNER_EMAILS', { default: '' });
const MAIL_FROM = defineString('MAIL_FROM', { default: '' });
const MAIL_REPLY_TO = defineString('MAIL_REPLY_TO', { default: '' });

let platform: Platform | null = null;
const getPlatform = () =>
  (platform ??= firebasePlatform(() => ({
    RESEND_API_KEY: RESEND_API_KEY.value(),
    APP_URL: APP_URL.value(),
    OWNER_EMAILS: OWNER_EMAILS.value(),
    MAIL_FROM: MAIL_FROM.value(),
    MAIL_REPLY_TO: MAIL_REPLY_TO.value(),
  })));

export const api = onCall(
  { region: 'southamerica-east1', secrets: [RESEND_API_KEY], memory: '512MiB', cpu: 1, timeoutSeconds: 60, maxInstances: 20, concurrency: 40 },
  async (request) => {
    const data = request.data as { name?: unknown; args?: unknown } | null;
    const name = typeof data?.name === 'string' ? data.name : '';
    const fn = Object.prototype.hasOwnProperty.call(handlers, name) ? (handlers as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name] : undefined;
    if (!fn) throw new HttpsError('not-found', 'Função desconhecida. Recarregue a página.');
    const args = Array.isArray(data?.args) ? data.args : [];
    // Só e-mail verificado identifica alguém (contas criadas fora do "primeiro acesso" não valem).
    const token = request.auth?.token;
    const email = token?.email && token.email_verified ? token.email : null;
    try {
      const authTime = typeof token?.auth_time === 'number' ? token.auth_time : undefined;
      // IP de quem chamou: o último do X-Forwarded-For, acrescentado pelo balanceador do Google (os anteriores vêm do
      // próprio cliente e podem ser inventados).
      const forwarded = request.rawRequest?.headers['x-forwarded-for'];
      const ip = (typeof forwarded === 'string' ? forwarded.split(',').pop()!.trim() : '') || request.rawRequest?.ip || undefined;
      return await runCall(getPlatform(), email, () => fn(...args), authTime, ip);
    } catch (error) {
      if (error instanceof PublicError) throw new HttpsError('failed-precondition', error.message);
      console.error(`[api:${name}]`, error);
      throw new HttpsError('internal', 'Algo deu errado no servidor. Tente novamente em instantes.');
    }
  },
);
