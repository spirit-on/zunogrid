import { escapeHtml } from '../mail';
import { flowEmailImage, handleFlowUnsubscribe, handleFlowWebhook } from './service';

/**
 * Function HTTP `flowHook` (o Hosting reescreve `/hook/**` para ela):
 * - `POST /hook/flow/<canal>/<segredo>`: webhook da uazapi (mensagens recebidas);
 * - `GET|POST /hook/sair/<pessoa>/<assinatura>`: descadastro do e-mail (link e List-Unsubscribe de um clique);
 * - `GET /hook/logo|assinatura/<canal>/<versão>`: logo e imagem da assinatura do e-mail do canal (os e-mails apontam para cá).
 */
export async function handleFlowHook(method: string, path: string, body: unknown): Promise<{ status: number; type: string; body: string | Buffer; cache?: string }> {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'hook') parts.shift();
  if ((parts[0] === 'logo' || parts[0] === 'assinatura') && parts.length === 3 && method === 'GET') {
    const logo = await flowEmailImage(parts[1]!, parts[0]);
    // A versão no endereço muda com o logo: pode guardar por muito tempo.
    if (logo) return { status: 200, type: logo.type, body: logo.data, cache: 'public, max-age=31536000, immutable' };
  }
  if (parts[0] === 'flow' && parts.length === 3 && method === 'POST') {
    const status = await handleFlowWebhook(parts[1]!, parts[2]!, body);
    return { status, type: 'application/json', body: JSON.stringify({ ok: status === 200 }) };
  }
  if (parts[0] === 'sair' && parts.length === 3 && (method === 'GET' || method === 'POST')) {
    const ok = await handleFlowUnsubscribe(parts[1]!, parts[2]!);
    const text = ok ? 'Pronto: você não vai mais receber estes e-mails.' : 'Link inválido ou vencido.';
    return {
      status: ok ? 200 : 404,
      type: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Descadastro</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;background:#f5f5f7;color:#1c1530"><p style="font-size:18px;padding:24px;text-align:center">${escapeHtml(text)}</p></body></html>`,
    };
  }
  return { status: 404, type: 'application/json', body: '{"ok":false}' };
}
