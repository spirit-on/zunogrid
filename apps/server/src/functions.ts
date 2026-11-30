/**
 * Cloud Functions (entrada do deploy). Três Functions:
 * - `api` (callable): o front manda { name, args } (ver apps/web/src/api/index.ts) e a identidade vem do token do
 *   Firebase Auth que o SDK anexa à chamada.
 * - `purgeApps` (agendada, de hora em hora): apaga os dados dos apps desinstalados há mais de 30 dias
 *   (orgs/purge.ts). Não é chamável de fora.
 * - `chatTasks` (agendada, a cada 10 min): e-mail de resumo das Conversas não lidas e limpeza dos envios de mídia
 *   vencidos (chat/notify.ts). Não é chamável de fora.
 * - `meetLink` (HTTP, só leitura): página do link `/r/<código>` das Reuniões, com as tags `og:*` da prévia
 *   (WhatsApp etc.); o Hosting reescreve `/r/**` para ela (meet/link.ts).
 * - `flowTick` (agendada, a cada minuto): uma rodada de cada fluxo do app Flow rodando (flow/service.ts).
 * - `flowHook` (HTTP): webhook da uazapi e descadastro dos e-mails do Flow; o Hosting reescreve `/hook/**` (flow/hook.ts).
 */
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { callStats, handleFlowHook, handlers, identityOf, PublicError, renderMeetLink, runCall, runChatTasks, runFlowTick, runPurge } from './index';
import { firebasePlatform } from './platform/firebase';
import type { Platform } from './platform/types';

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const LIVEKIT_API_KEY = defineSecret('LIVEKIT_API_KEY');
const LIVEKIT_API_SECRET = defineSecret('LIVEKIT_API_SECRET');
const LIVEKIT_URL = defineString('LIVEKIT_URL', { default: '' });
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
    LIVEKIT_URL: LIVEKIT_URL.value(),
    // Segredos só existem nas Functions que os declaram (a `api`); nas outras, ficam vazios.
    LIVEKIT_API_KEY: safeSecret(LIVEKIT_API_KEY),
    LIVEKIT_API_SECRET: safeSecret(LIVEKIT_API_SECRET),
  })));

function safeSecret(secret: ReturnType<typeof defineSecret>): string {
  try {
    return secret.value();
  } catch {
    return '';
  }
}

export const api = onCall(
  { region: 'southamerica-east1', secrets: [RESEND_API_KEY, LIVEKIT_API_KEY, LIVEKIT_API_SECRET], memory: '512MiB', cpu: 1, timeoutSeconds: 60, maxInstances: 20, concurrency: 40 },
  async (request) => {
    const data = request.data as { name?: unknown; args?: unknown } | null;
    const name = typeof data?.name === 'string' ? data.name : '';
    const fn = Object.prototype.hasOwnProperty.call(handlers, name) ? (handlers as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name] : undefined;
    if (!fn) throw new HttpsError('not-found', 'Função desconhecida. Recarregue a página.');
    const args = Array.isArray(data?.args) ? data.args : [];
    // Só o nosso login (custom token) com e-mail verificado identifica alguém (ver auth/token.ts).
    const token = request.auth?.token;
    const email = identityOf(token);
    try {
      const authTime = typeof token?.auth_time === 'number' ? token.auth_time : undefined;
      // IP de quem chamou: o último do X-Forwarded-For, acrescentado pelo balanceador do Google (os anteriores vêm do
      // próprio cliente e podem ser inventados).
      const forwarded = request.rawRequest?.headers['x-forwarded-for'];
      const ip = (typeof forwarded === 'string' ? forwarded.split(',').pop()!.trim() : '') || request.rawRequest?.ip || undefined;
      const started = Date.now();
      let stats: ReturnType<typeof callStats> = null;
      try {
        return await runCall(
          getPlatform(),
          email,
          async () => {
            try {
              return await fn(...args);
            } finally {
              stats = callStats();
            }
          },
          authTime,
          ip,
        );
      } finally {
        const ms = Date.now() - started;
        if (ms > 1000) {
          // Para achar onde a tela espera: quantas operações no banco, quanto tempo nelas e a mais lenta.
          const s = stats as ReturnType<typeof callStats>;
          console.warn(`[api:${name}] lenta: ${ms} ms${s ? ` (banco: ${s.ops} ops, ${s.ms} ms, maior ${s.slowest} ms)` : ''}`);
        }
      }
    } catch (error) {
      if (error instanceof PublicError) throw new HttpsError('failed-precondition', error.message);
      console.error(`[api:${name}]`, error);
      throw new HttpsError('internal', 'Algo deu errado no servidor. Tente novamente em instantes.');
    }
  },
);

export const purgeApps = onSchedule(
  { schedule: 'every 60 minutes', timeZone: 'America/Sao_Paulo', region: 'southamerica-east1', memory: '512MiB', timeoutSeconds: 540, maxInstances: 1, retryCount: 0 },
  async () => {
    // Sem segredos: a limpeza não manda e-mail. O orçamento de 420 s deixa folga para os 540 s da Function.
    const result = await runCall(getPlatform(), null, () => runPurge({ budgetMs: 420_000 }));
    if (!result.done) console.log('[purgeApps] rodada cheia; continua na próxima');
  },
);

export const chatTasks = onSchedule(
  { schedule: 'every 10 minutes', timeZone: 'America/Sao_Paulo', region: 'southamerica-east1', secrets: [RESEND_API_KEY], memory: '256MiB', timeoutSeconds: 300, maxInstances: 1, retryCount: 0 },
  async () => {
    await runCall(getPlatform(), null, () => runChatTasks());
  },
);

export const meetLink = onRequest(
  { region: 'southamerica-east1', memory: '256MiB', timeoutSeconds: 15, maxInstances: 5, concurrency: 40 },
  async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.status(405).send('');
      return;
    }
    const code = String(request.path ?? '').split('/').filter(Boolean)[1] ?? '';
    try {
      const html = await runCall(getPlatform(), null, () => renderMeetLink(code));
      response.set('Cache-Control', 'public, max-age=60, s-maxage=300');
      response.set('Content-Type', 'text/html; charset=utf-8');
      response.status(200).send(html);
    } catch (error) {
      console.error('[meetLink]', error);
      response.redirect(302, `/#/r/${encodeURIComponent(code)}`);
    }
  },
);

export const flowTick = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'America/Sao_Paulo', region: 'southamerica-east1', secrets: [RESEND_API_KEY], memory: '256MiB', timeoutSeconds: 240, maxInstances: 1, retryCount: 0 },
  async () => {
    await runCall(getPlatform(), null, () => runFlowTick());
  },
);

export const flowHook = onRequest(
  { region: 'southamerica-east1', memory: '256MiB', timeoutSeconds: 30, maxInstances: 10, concurrency: 40 },
  async (request, response) => {
    try {
      const result = await runCall(getPlatform(), null, () => handleFlowHook(request.method, String(request.path ?? ''), request.body));
      response.set('Cache-Control', result.cache ?? 'no-store');
      response.set('Content-Type', result.type);
      response.status(result.status).send(result.body);
    } catch (error) {
      console.error('[flowHook]', error);
      // 200 para a uazapi não desligar o webhook por um erro nosso; o log mostra o motivo.
      response.status(200).send('{"ok":false}');
    }
  },
);
