/**
 * E-mails do sistema, enviados pelo Resend (segredo RESEND_API_KEY das Functions; ver platform/types.ts).
 * São e-mails transacionais (códigos de acesso, avisos): não levam List-Unsubscribe nem opção de descadastro.
 */
import { platform } from './platform/context';
import type { Email } from './platform/types';

export async function sendEmail(email: Email): Promise<void> {
  await platform().mailer.send(email);
}

/** Endereço do app (sem barra no fim), para links nos e-mails e dos formulários públicos. */
export function appUrl(): string {
  return (platform().config('APP_URL') ?? 'https://zunogrid.web.app').replace(/\/+$/, '');
}

export const escapeHtml = (text: unknown) =>
  String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const COLORS = {
  brand: '#5b1fa6',
  brandDeep: '#2f0f5c',
  gold: '#ffd000',
  ink: '#1c1530',
  muted: '#5d5670',
  paper: '#f7f6fa',
  line: '#e4e0ec',
};

interface EmailLayout {
  title: string;
  paragraphs: string[];
  /** Bloco de destaque (ex.: o código). Texto puro; é escapado. */
  highlight?: string;
  /** Texto menor depois do destaque. */
  note?: string;
  /** Botão com link. */
  action?: { label: string; url: string };
  footer?: string;
}

/**
 * Layout padrão dos e-mails do Zunogrid. Tabelas e estilos inline porque é o que funciona em todos os
 * clientes (Outlook ignora boa parte do CSS em <div>). Todo texto é escapado.
 */
export function emailHtml({ title, paragraphs, highlight, note, action, footer }: EmailLayout): string {
  const c = COLORS;
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:${c.ink}">${escapeHtml(p)}</p>`)
    .join('');
  const highlightBlock = highlight
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr>` +
      `<td style="background:${c.paper};border:1px solid ${c.line};border-radius:14px;padding:16px 24px;` +
      `font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;font-size:32px;font-weight:700;` +
      `letter-spacing:8px;color:${c.brand}">${escapeHtml(highlight)}</td></tr></table>`
    : '';
  const noteBlock = note
    ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${c.muted}">${escapeHtml(note)}</p>`
    : '';
  const actionBlock = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr>` +
      `<td style="background:${c.brand};border-radius:12px"><a href="${escapeHtml(action.url)}" ` +
      `style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none">` +
      `${escapeHtml(action.label)}</a></td></tr></table>`
    : '';

  return (
    `<!doctype html><html lang="pt-BR"><body style="margin:0;background:${c.paper};font-family:Inter,Arial,sans-serif">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.paper};padding:24px 12px"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${c.line}">` +
    `<tr><td style="background:${c.brand};background-image:linear-gradient(135deg,#6a2bbd,${c.brandDeep});padding:22px 28px;color:#ffffff;font-weight:800;font-size:18px;letter-spacing:.02em">` +
    `Zunogrid <span style="color:${c.gold}">&#9679;</span></td></tr>` +
    `<tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${c.ink}">${escapeHtml(title)}</h1>` +
    body +
    highlightBlock +
    noteBlock +
    actionBlock +
    `<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:${c.muted}">Ficou com alguma dúvida? É só responder este e-mail.</p></td></tr>` +
    `<tr><td style="padding:18px 28px;background:${c.paper};font-size:12px;line-height:1.6;color:${c.muted}">` +
    `${escapeHtml(footer ?? 'Você recebeu este e-mail porque alguém pediu um código de acesso ao Zunogrid com este endereço.')} ` +
    `Zunogrid é um produto SpiritOn.</td></tr></table></td></tr></table></body></html>`
  );
}

interface ResetCodeEmail {
  to: string;
  name: string;
  code: string;
  minutes: number;
  firstAccess: boolean;
}

export async function sendResetCodeEmail({ to, name, code, minutes, firstAccess }: ResetCodeEmail): Promise<void> {
  const greeting = name ? `Olá, ${name.split(' ')[0]}!` : 'Olá!';
  const purpose = firstAccess ? 'criar sua senha no Zunogrid' : 'redefinir sua senha no Zunogrid';

  const text = [
    greeting,
    '',
    `Use o código abaixo para ${purpose}:`,
    '',
    `    ${code}`,
    '',
    `Ele vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`,
  ].join('\n');

  const html = emailHtml({
    title: firstAccess ? 'Crie sua senha' : 'Redefina sua senha',
    paragraphs: [greeting, `Use o código abaixo para ${purpose}:`],
    highlight: code,
    note: `Ele vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`,
  });

  await sendEmail({ to, subject: `${code} é o seu código do Zunogrid`, text, html });
}
