import { meetingPreview } from './service';
import { platform } from '../platform/context';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Página do link `/r/<código>` (Function `meetLink`, pelo rewrite do Hosting). WhatsApp, Slack e afins não rodam
 * JavaScript nem leem o `#`: leem as tags `og:*` desta página. Quem abre no navegador é levado para a tela de entrar
 * (`/#/r/<código>`). Link que não vale dá a mesma página genérica (não revela quais salas existem).
 */
export async function renderMeetLink(rawCode: string): Promise<string> {
  const code = /^[a-z]{1,20}$/.test(rawCode) ? rawCode : '';
  const preview = code ? await meetingPreview(code) : null;
  const base = (platform().config('APP_URL') ?? 'https://zunogrid.web.app').replace(/\/+$/, '');
  const title = preview ? `${preview.meetingName} · ${preview.orgName}` : 'Reunião no Zunogrid';
  const description = preview ? `Reunião de vídeo da ${preview.orgName} no Zunogrid. Toque para entrar.` : 'Reunião de vídeo no Zunogrid. Toque para entrar.';
  const url = `${base}/r/${code}`;
  const target = `/#/r/${code}`;
  const t = escape(title);
  const d = escape(description);
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Zunogrid">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${escape(url)}">
<meta property="og:image" content="${escape(base)}/og/reuniao.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Zunogrid · Reunião">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${escape(base)}/og/reuniao.png">
<meta name="theme-color" content="#2f0f5c">
<link rel="icon" href="/icons/icon.svg">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:system-ui,sans-serif;background:#f6f7f9;color:#222;display:grid;place-items:center;min-height:100dvh;margin:0">
<p><a href="${escape(target)}">Entrar na reunião</a></p>
</body>
</html>`;
}
