/**
 * E-mail do Flow: o mesmo HTML no servidor (envio) e na tela (prévia do canal). Puro: só strings.
 *
 * Formatação dos textos das etapas (só no e-mail):
 * - `**negrito**`;
 * - `[texto](https://link)` = link;
 * - `[botão: Texto](https://link)` = botão na cor da marca;
 * - endereço solto (`https://…`) vira link.
 * Parágrafos separados por linha em branco.
 */

export type FlowEmailLayout = 'SIMPLE' | 'BRAND';

export const FLOW_EMAIL_LAYOUTS: { value: FlowEmailLayout; label: string; description: string }[] = [
  { value: 'SIMPLE', label: 'Simples', description: 'Como escrito por uma pessoa: só o texto e a assinatura. É o que mais chega na caixa principal (bom para o 1º contato).' },
  { value: 'BRAND', label: 'Com marca', description: 'Logo e cor da marca no topo, botões coloridos e rodapé com os contatos. Bom para quem já conhece vocês.' },
];

export const FLOW_EMAIL_DEFAULT_COLOR = '#6a2bbd';
export const FLOW_EMAIL_COLORS = ['#6a2bbd', '#1c7ed6', '#0ca678', '#2b8a3e', '#e8590c', '#e03131', '#c2255c', '#1c1530'];
/** Logo do e-mail: PNG/JPEG em data URL (o servidor publica num endereço próprio; Gmail não mostra data URL). */
export const FLOW_EMAIL_LOGO_MAX_CHARS = 60_000;
export const FLOW_EMAIL_FOOTER_MAX = 600;
/** Imagem da assinatura (cartão de visita): reduzida no navegador para até 1200 px de largura (nítida em tela retina). */
export const FLOW_EMAIL_SIGNATURE_IMAGE_MAX_CHARS = 300_000;

export interface FlowEmailDesign {
  layout: FlowEmailLayout;
  /** `#rrggbb`. */
  color: string;
  /** Endereço da imagem do logo (no envio, o do servidor; na prévia, o data URL). Vazio = o nome da marca em texto. */
  logoUrl: string;
  brandName: string;
  signature: string;
  /** Rodapé (com marca): contatos, endereço, redes. */
  footer: string;
  /** Imagem da assinatura (endereço; vazio = sem). Vai logo abaixo da assinatura em texto. */
  signatureImageUrl?: string;
}

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const TOKEN_RE = /\[botão:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/gi;

export const isSafeColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/** Uma linha de texto com a formatação em HTML (botão fica de fora: é bloco). */
function inline(text: string, color: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    out += esc(text.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[1] && m[2]) out += `<a href="${esc(m[2])}" style="color:${color};font-weight:600">${esc(m[1].trim())}</a>`;
    else if (m[3] && m[4]) out += `<a href="${esc(m[4])}" style="color:${color}">${esc(m[3])}</a>`;
    else if (m[5]) out += `<strong>${esc(m[5])}</strong>`;
    else if (m[6]) out += `<a href="${esc(m[6])}" style="color:${color}">${esc(m[6])}</a>`;
  }
  return out + esc(text.slice(last));
}

const BUTTON_LINE = /^\s*\[botão:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)\s*$/i;

function paragraphsHtml(body: string, color: string, brand: boolean): string {
  return body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const button = p.match(BUTTON_LINE);
      if (button) {
        const bg = brand ? color : '#222222';
        return (
          `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr>` +
          `<td style="background:${bg};border-radius:4px"><a href="${esc(button[2]!)}" style="display:inline-block;padding:12px 22px;` +
          `font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${esc(button[1]!.trim())}</a></td></tr></table>`
        );
      }
      return `<p style="margin:0 0 14px;font-size:15px;line-height:23px;color:#222222">${p.split('\n').map((l) => inline(l, color)).join('<br>')}</p>`;
    })
    .join('');
}

/** Versão em texto puro (vai junto no e-mail): links como "texto: endereço", sem os asteriscos. */
export function flowEmailText(body: string, signature: string, footer: string, unsubscribeUrl: string): string {
  const plain = body
    .replace(/\[botão:\s*([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1: $2')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1');
  return [plain.trim(), signature.trim(), footer.trim(), `—\nNão quer mais receber? ${unsubscribeUrl}`].filter(Boolean).join('\n\n');
}

/** HTML do e-mail (tabelas e estilos inline: é o que funciona no Gmail e no Outlook). */
export function flowEmailHtml(design: FlowEmailDesign, body: string, unsubscribeUrl: string): string {
  const color = isSafeColor(design.color) ? design.color : FLOW_EMAIL_DEFAULT_COLOR;
  const brand = design.layout === 'BRAND';
  const content = paragraphsHtml(body, color, brand);
  const signText = design.signature.trim()
    ? `<p style="margin:20px 0 0;font-size:15px;line-height:23px;color:#222222">${design.signature.trim().split('\n').map((l) => inline(l, color)).join('<br>')}</p>`
    : '';
  const signImage = design.signatureImageUrl
    ? `<img src="${esc(design.signatureImageUrl)}" alt="${esc(design.signature.trim().split('\n')[0] || design.brandName)}" width="480" ` +
      `style="display:block;width:100%;max-width:480px;height:auto;border:0;margin:${signText ? 12 : 20}px 0 0">`
    : '';
  const sign = signText + signImage;
  const leave = `Não quer mais receber estes e-mails? <a href="${esc(unsubscribeUrl)}" style="color:#999999">Descadastre-se</a>.`;
  const head = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>`;

  if (!brand) {
    return (
      `${head}<body style="margin:0;padding:16px;background:#ffffff;font-family:Arial,Helvetica,sans-serif">` +
      `<div style="max-width:600px">${content}${sign}` +
      `<p style="margin:32px 0 0;font-size:11px;line-height:16px;color:#999999">${leave}</p></div></body></html>`
    );
  }

  const logo = design.logoUrl
    ? `<img src="${esc(design.logoUrl)}" alt="${esc(design.brandName)}" style="display:block;border:0;max-height:48px;max-width:240px;height:auto">`
    : `<span style="font-size:20px;line-height:28px;font-weight:700;color:${color}">${esc(design.brandName)}</span>`;
  const footer = design.footer.trim()
    ? `<p style="margin:0 0 10px">${design.footer.trim().split('\n').map((l) => inline(l, '#777777')).join('<br>')}</p>`
    : '';
  return (
    `${head}<body style="margin:0;padding:0;background:#f4f4f6;font-family:Arial,Helvetica,sans-serif">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:4px;border-top:4px solid ${color}">` +
    `<tr><td style="padding:22px 28px 6px">${logo}</td></tr>` +
    `<tr><td style="padding:16px 28px 24px">${content}${sign}</td></tr>` +
    `</table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr>` +
    `<td style="padding:16px 28px;font-size:12px;line-height:18px;color:#777777">${footer}<p style="margin:0;color:#999999">${leave}</p></td>` +
    `</tr></table></td></tr></table></body></html>`
  );
}
