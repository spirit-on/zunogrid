import { platform } from '../platform/context';

/**
 * WhatsApp pela uazapi (API não oficial; https://docs.uazapi.com). Cada canal é uma instância: endereço do servidor
 * (`https://<sub>.uazapi.com`) e o token da instância (header `token`). Outros provedores implementam a mesma
 * `WhatsAppProvider`.
 */
export interface WhatsAppProvider {
  status(): Promise<{ connected: boolean; phone: string; profileName: string }>;
  /** Números no WhatsApp: devolve o número como o WhatsApp conhece (`wa`, só dígitos) ou null se não tem. */
  check(phone: string): Promise<string | null>;
  sendText(to: string, text: string): Promise<void>;
  setWebhook(url: string): Promise<void>;
}

/** Erro do provedor. `retry`: tente de novo mais tarde (fora do ar, limite); `disconnected`: o número caiu. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
    readonly disconnected = false,
    /** Problema só desta pessoa (ex.: número sem WhatsApp): não conta para a pausa por falhas seguidas. */
    readonly personal = false,
  ) {
    super(message);
  }
}

/** Só https e nada de endereço interno (quem configura escolhe o servidor). */
export function cleanServerUrl(raw: string): string | null {
  try {
    const url = new URL(String(raw ?? '').trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^[\d.]+$/.test(host) || host.includes(':') || host === 'metadata.google.internal') return null;
    return `https://${url.host}`;
  } catch {
    return null;
  }
}

export function uazapi(serverUrl: string, token: string): WhatsAppProvider {
  async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    let res: { status: number; body: string };
    try {
      res = await platform().http.request(`${serverUrl}${path}`, {
        method,
        headers: { token, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        timeoutMs: 25_000,
      });
    } catch (error) {
      throw new ProviderError(`Não conseguimos falar com ${serverUrl}: confira o endereço do servidor (é o mesmo que aparece no painel da uazapi).`, true);
    }
    let data: unknown = null;
    try {
      data = res.body ? JSON.parse(res.body) : null;
    } catch {
      data = null;
    }
    if (res.status >= 200 && res.status < 300) return data;
    const said = (data as { error?: unknown; message?: unknown } | null)?.error ?? (data as { message?: unknown } | null)?.message;
    const message = String(said ?? `HTTP ${res.status}`).slice(0, 300);
    const detail = said ? ` (a uazapi disse: "${message}")` : '';
    if (res.status === 401)
      throw new ProviderError(
        `A uazapi recusou o token${detail}. Confira: 1) é o token da instância (abra a instância no painel e copie o "token" dela), não o admintoken do servidor; 2) o endereço do servidor é o da sua conta, o mesmo do painel (ex.: https://suaempresa.uazapi.com); 3) a instância não foi excluída nem trocou de token.`,
        false,
        true,
      );
    if (res.status === 404) throw new ProviderError(`Endereço não encontrado na uazapi${detail}: use só o endereço do servidor (ex.: https://suaempresa.uazapi.com), sem caminho depois.`, false, true);
    if (res.status === 429 || res.status >= 500) {
      const disconnected = /not connected|no active session|disconnected/i.test(message);
      throw new ProviderError(`uazapi: ${message}`, !disconnected, disconnected);
    }
    throw new ProviderError(`uazapi: ${message}`, false);
  }

  return {
    async status() {
      const data = (await call('GET', '/instance/status')) as {
        instance?: { status?: string; profileName?: string; owner?: string };
        status?: { connected?: boolean; loggedIn?: boolean; jid?: { user?: string } | string | null };
      } | null;
      const jid = data?.status?.jid;
      const phone = (typeof jid === 'string' ? jid.split('@')[0]!.split(':')[0]! : (jid?.user ?? '')) || data?.instance?.owner || '';
      const connected = data?.instance?.status === 'connected' || (!!data?.status?.connected && !!data?.status?.loggedIn);
      return { connected, phone: String(phone).replace(/\D/g, ''), profileName: String(data?.instance?.profileName ?? '') };
    },
    async check(phone) {
      const data = (await call('POST', '/chat/check', { numbers: [phone] })) as { isInWhatsapp?: boolean; jid?: string }[] | null;
      const item = Array.isArray(data) ? data[0] : null;
      if (!item?.isInWhatsapp) return null;
      return String(item.jid ?? phone).split('@')[0]!.split(':')[0]!.replace(/\D/g, '') || phone;
    },
    async sendText(to, text) {
      // `delay`: mostra "digitando..." antes de mandar (parece gente).
      await call('POST', '/send/text', { number: to, text, delay: 1500 + Math.floor(Math.random() * 2500), linkPreview: true });
    },
    async setWebhook(url) {
      await call('POST', '/webhook', { enabled: true, url, events: ['messages'], excludeMessages: ['wasSentByApi', 'isGroupYes'] });
    },
  };
}
