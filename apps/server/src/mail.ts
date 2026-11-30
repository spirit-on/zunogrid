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
  brand: '#6a2bbd',
  ink: '#1c1530',
  text: '#3b3549',
  muted: '#77708a',
  page: '#f4f3f7',
  line: '#e6e3ed',
  codeBg: '#f7f6fa',
};

const FONT = "'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * Logo em PNG (Gmail e Outlook não mostram SVG), direto do repositório público. 532×160, exibido em 133×40
 * para ficar nítido em telas de alta densidade.
 */
const LOGO_URL = 'https://raw.githubusercontent.com/spirit-on/zunogrid/main/brand/zunogrid/logo.png';

interface EmailLayout {
  title: string;
  paragraphs: string[];
  /** Bloco de destaque (ex.: o código). Texto puro; é escapado. */
  highlight?: string;
  /** Texto menor depois do destaque. */
  note?: string;
  /** Botão com link. */
  action?: { label: string; url: string };
  /** Por que a pessoa recebeu o e-mail (rodapé). */
  footer?: string;
}

/**
 * Layout padrão dos e-mails do Zunogrid: sóbrio, logo no topo, cartão branco e rodapé discreto. Tabelas e estilos
 * inline porque é o que funciona em todos os clientes (Outlook ignora boa parte do CSS em <div>). Todo texto é
 * escapado.
 */
export function emailHtml({ title, paragraphs, highlight, note, action, footer }: EmailLayout): string {
  const c = COLORS;
  const preheader = escapeHtml(highlight ? `${title}: ${highlight}` : (paragraphs[0] ?? title));
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${c.text}">${escapeHtml(p)}</p>`)
    .join('');
  const highlightBlock = highlight
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>` +
      `<td align="center" style="background:${c.codeBg};border:1px solid ${c.line};border-radius:4px;padding:20px 16px;` +
      `font-family:'IBM Plex Mono','SFMono-Regular',Consolas,'Liberation Mono',monospace;font-size:30px;line-height:36px;` +
      `font-weight:600;letter-spacing:10px;color:${c.ink}">${escapeHtml(highlight)}</td></tr></table>`
    : '';
  const noteBlock = note
    ? `<p style="margin:0 0 16px;font-size:14px;line-height:22px;color:${c.muted}">${escapeHtml(note)}</p>`
    : '';
  const actionBlock = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>` +
      `<td style="background:${c.brand};border-radius:4px"><a href="${escapeHtml(action.url)}" ` +
      `style="display:inline-block;padding:12px 24px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;` +
      `color:#ffffff;text-decoration:none;border-radius:4px">${escapeHtml(action.label)}</a></td></tr></table>` +
      `<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${c.muted}">Se o botão não funcionar, copie este ` +
      `endereço no navegador:<br><a href="${escapeHtml(action.url)}" style="color:${c.brand};word-break:break-all">` +
      `${escapeHtml(action.url)}</a></p>`
    : '';
  const reason = footer ?? 'Você recebeu este e-mail porque alguém pediu um código de acesso ao Zunogrid com este endereço.';

  return (
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">` +
    `<title>${escapeHtml(title)}</title></head>` +
    `<body style="margin:0;padding:0;background:${c.page};font-family:${FONT};-webkit-text-size-adjust:100%">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preheader}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.page}"><tr>` +
    `<td align="center" style="padding:32px 16px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">` +
    `<tr><td style="padding:0 4px 20px"><img src="${LOGO_URL}" width="133" height="40" alt="Zunogrid" ` +
    `style="display:block;border:0;outline:none;text-decoration:none;height:40px;width:133px"></td></tr>` +
    `<tr><td style="background:#ffffff;border:1px solid ${c.line};border-radius:4px;padding:32px 28px 16px;font-family:${FONT}">` +
    `<h1 style="margin:0 0 20px;font-size:22px;line-height:30px;font-weight:600;color:${c.ink}">${escapeHtml(title)}</h1>` +
    body +
    highlightBlock +
    noteBlock +
    actionBlock +
    `</td></tr>` +
    `<tr><td style="padding:20px 4px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${c.muted}">` +
    `${escapeHtml(reason)} Dúvidas? Responda este e-mail.<br><br>` +
    `Zunogrid &middot; Empowered by <a href="https://www.spiriton.com.br" style="color:${c.muted};text-decoration:underline">Spiriton</a>` +
    `</td></tr></table></td></tr></table></body></html>`
  );
}

/**
 * E-mail de prospecção do Flow: parece escrito por uma pessoa (sem logo nem layout do Zunogrid, que ligam o alarme de
 * "marketing" nos filtros e tiram a marca do cliente). Parágrafos, a assinatura da marca e o descadastro bem pequeno.
 */
export function personalEmailHtml({ paragraphs, signature, unsubscribe }: { paragraphs: string[]; signature: string; unsubscribe: string }): string {
  const p = (text: string, style: string) => `<p style="${style}">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
  const body = paragraphs.map((t) => p(t, 'margin:0 0 14px;font-size:15px;line-height:23px;color:#222')).join('');
  const sign = signature ? p(signature, 'margin:20px 0 0;font-size:15px;line-height:23px;color:#222') : '';
  return (
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;padding:16px;background:#ffffff;font-family:Arial,Helvetica,sans-serif">` +
    `<div style="max-width:600px">${body}${sign}` +
    `<p style="margin:32px 0 0;font-size:11px;line-height:16px;color:#999">Não quer mais receber estes e-mails? ` +
    `<a href="${escapeHtml(unsubscribe)}" style="color:#999">Descadastre-se</a>.</p>` +
    `</div></body></html>`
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

interface OrgInviteEmail {
  to: string;
  name: string;
  orgName: string;
  invitedBy: string;
  /** Ainda não definiu a senha: o botão leva ao primeiro acesso. */
  firstAccess: boolean;
}

/** Aviso de que alguém pôs a pessoa numa organização (com o primeiro acesso, se ela ainda não tem senha). */
export async function sendOrgInviteEmail({ to, name, orgName, invitedBy, firstAccess }: OrgInviteEmail): Promise<void> {
  const greeting = name ? `Olá, ${name.split(' ')[0]}!` : 'Olá!';
  const body = `${invitedBy} adicionou você à organização ${orgName} no Zunogrid.`;
  const next = firstAccess
    ? 'Para entrar, crie sua senha: abra o link, confirme o e-mail e use o código que vamos mandar.'
    : 'Entre com o seu e-mail e senha de sempre.';
  const url = firstAccess ? `${appUrl()}/#/esqueci-senha?${new URLSearchParams({ 'primeiro-acesso': '1', email: to })}` : appUrl();
  await sendEmail({
    to,
    subject: `Você foi adicionado à ${orgName} no Zunogrid`,
    text: [greeting, '', body, '', next, '', url].join('\n'),
    html: emailHtml({
      title: `Você foi adicionado à ${orgName}`,
      paragraphs: [greeting, body, next],
      action: { label: firstAccess ? 'Criar minha senha' : 'Abrir o Zunogrid', url },
      footer: `Você recebeu este e-mail porque ${invitedBy} adicionou este endereço a uma organização no Zunogrid.`,
    }),
  });
}
