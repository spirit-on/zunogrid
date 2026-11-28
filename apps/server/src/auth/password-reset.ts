import { randomBytes } from 'node:crypto';
import { RESET_CODE_LENGTH } from '@smarthub/shared';
import { findResetCode, findUserByEmail, isUserActive, replaceResetCode, saveCredential, updateResetCode, updateUser } from '../db';
import { hashPassword } from '../lib/password';
import { clearLock } from './login';
import { cacheGet, cacheIncrement, cachePut, cacheRemove } from '../lib/cache';
import { hmacHex, randomDigits, safeEqual, sha256Hex } from '../lib/crypto';
import { PublicError } from '../lib/errors';
import { withScriptLock } from '../lib/lock';
import { getAuthSecret } from '../lib/secret';
import { sendResetCodeEmail } from '../mail';
import { platform } from '../platform/context';
import { ensureBootstrapOwner } from './session';

export const RESET_CODE_MINUTES = 15;
/** Tentativas erradas por código antes de ele ser invalidado. */
const MAX_CODE_ATTEMPTS = 5;
/** Intervalo mínimo entre envios para o mesmo e-mail (igual ao do front). */
const RESEND_COOLDOWN_SECONDS = 30;
/** Teto de e-mails por endereço por hora. */
const MAX_EMAILS_PER_HOUR = 5;

export const INVALID_CODE = 'Código inválido ou expirado.';
export const EMAIL_FAILED = 'Não conseguimos enviar o e-mail agora. Tente de novo em instantes.';

const codeHash = async (email: string, code: string) => hmacHex(await getAuthSecret(), `${email}:${code}`);

/**
 * Envia um código se o e-mail for de um usuário ativo. Em todos os outros casos (não existe, inativo, cooldown, teto
 * por hora) retorna em silêncio: o front sempre mostra a mesma tela. O motivo vai para o log (e-mail mascarado).
 */
export async function requestReset(email: string): Promise<void> {
  const key = sha256Hex(email);
  const cooldownKey = `reset-cooldown:${key}`;
  const hourlyKey = `reset-hourly:${key}`;
  const ignore = (reason: string) => console.info(`[requestPasswordReset] ${maskEmail(email)} ignorado: ${reason}`);

  if (await cacheGet(cooldownKey)) return ignore('pedido repetido em menos de 30 s');
  if (Number((await cacheGet(hourlyKey)) ?? '0') >= MAX_EMAILS_PER_HOUR) return ignore('limite de e-mails por hora');

  await ensureBootstrapOwner(email);
  const user = await findUserByEmail(email);
  if (!user) return ignore('e-mail não cadastrado');
  if (!isUserActive(user)) return ignore(`usuário inativo (ativo = "${user.data.ativo}")`);

  const code = randomDigits(RESET_CODE_LENGTH);
  const now = Date.now();
  const hash = await codeHash(email, code);
  await withScriptLock(async () => {
    await replaceResetCode({
      email,
      codigo_hash: hash,
      criado_em: new Date(now).toISOString(),
      expira_em: new Date(now + RESET_CODE_MINUTES * 60_000).toISOString(),
      tentativas: '0',
      usado_em: '',
    });
    await cachePut(cooldownKey, '1', RESEND_COOLDOWN_SECONDS);
    await cacheIncrement(hourlyKey, 3600);
  }, `reset.${key}`);

  try {
    await sendResetCodeEmail({ to: email, name: user.data.nome, code, minutes: RESET_CODE_MINUTES, firstAccess: user.data.senha_definida !== 'SIM' });
  } catch (error) {
    // Falha operacional (provedor fora, chave inválida): libera o reenvio e avisa o usuário.
    console.error(`[requestPasswordReset] falha ao enviar para ${maskEmail(email)}`, error);
    await cacheRemove(cooldownKey);
    throw new PublicError(EMAIL_FAILED);
  }
  console.info(`[requestPasswordReset] código enviado para ${maskEmail(email)}`);
}

/** "fulano@exemplo.com" → "fu***@exemplo.com" (para logs). */
function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

/**
 * Troca a senha (no Firebase Auth) se o código for válido; cria a conta no primeiro acesso. Derruba as sessões
 * abertas em outros aparelhos.
 */
export async function resetWithCode(email: string, code: string, newPassword: string): Promise<void> {
  const hash = await codeHash(email, code);
  await withScriptLock(async () => {
    const record = await findResetCode(email);
    const usable = record && !record.data.usado_em && Date.parse(record.data.expira_em) > Date.now() && Number(record.data.tentativas || '0') < MAX_CODE_ATTEMPTS;
    if (!record || !usable) throw new PublicError(INVALID_CODE);

    if (!safeEqual(hash, record.data.codigo_hash)) {
      await updateResetCode(record, { tentativas: String(Number(record.data.tentativas || '0') + 1) });
      throw new PublicError(INVALID_CODE);
    }

    const user = await findUserByEmail(email);
    if (!user || !isUserActive(user)) throw new PublicError(INVALID_CODE);

    const { auth } = platform();
    const account = (await auth.getUserByEmail(email)) ?? (await auth.createUser(email, user.data.nome));
    await saveCredential(email, await hashPassword(newPassword));
    // No Firebase Auth fica uma senha aleatória: nenhuma senha antiga continua valendo por lá. O sufixo cumpre a
    // política de senha do projeto (maiúscula, minúscula, número e símbolo).
    await auth.setPassword(account.uid, `${randomBytes(32).toString('hex')}Zg9!`);
    if (account.disabled) await auth.setDisabled(account.uid, false);
    await auth.revokeSessions(account.uid);
    await updateUser(user, { senha_definida: 'SIM', sessoes_validas_apos: new Date().toISOString() });
    await updateResetCode(record, { usado_em: new Date().toISOString() });
  }, `reset.${sha256Hex(email)}`);
  await clearLock(email);
}
