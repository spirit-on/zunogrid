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
  /** `extraTypingMs`: soma ao "digitando…" (ex.: a pausa de quem acabou de salvar o contato). */
  sendText(to: string, text: string, extraTypingMs?: number): Promise<void>;
  setWebhook(url: string): Promise<void>;
  /** Salva na agenda do número (como quem anota o contato antes de chamar). */
  addContact(phone: string, name: string): Promise<void>;
  /** Etiquetas do WhatsApp Business no chat, pelo nome (cria a que não existir). Número comum: lança erro. */
  labelChat(phone: string, add: string, remove?: string): Promise<void>;
}

/**
 * Tempo de "digitando…": ~6 caracteres por segundo com variação, entre 4 e 15 s. O teto fica abaixo do aluguel da
 * trava do fluxo (30 s) somando o resto do envio.
 */
export function typingMs(text: string, extra = 0): number {
  const base = text.length * (150 + Math.random() * 70);
  return Math.round(Math.min(15_000, Math.max(4_000, base)) + Math.max(0, Math.min(5_000, extra)));
}

/** Ids das etiquetas por instância e nome (evita ler /labels a cada envio). Número sem etiquetas: lembrado por 1 h. */
const labelIds = new Map<string, string>();
const noLabels = new Map<string, number>();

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
  async function call(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 25_000): Promise<unknown> {
    let res: { status: number; body: string };
    try {
      res = await platform().http.request(`${serverUrl}${path}`, {
        method,
        headers: { token, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        timeoutMs,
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
    async sendText(to, text, extraTypingMs = 0) {
      // `delay`: a uazapi mostra "digitando…" por esse tempo antes de mandar (e só responde depois).
      const delay = typingMs(text, extraTypingMs);
      await call('POST', '/send/text', { number: to, text, delay, linkPreview: true }, delay + 20_000);
    },
    async addContact(phone, name) {
      await call('POST', '/contact/add', { number: phone, name });
    },
    async labelChat(phone, add, remove) {
      const key = `${serverUrl}|${token}`;
      if ((noLabels.get(key) ?? 0) > Date.now()) throw new ProviderError('Este número não tem etiquetas (não é WhatsApp Business).', false);
      const idOf = async (name: string, create: boolean): Promise<string | null> => {
        const cached = labelIds.get(`${key}|${name}`);
        if (cached) return cached;
        const find = async () => {
          const list = (await call('GET', '/labels')) as { id?: string; labelid?: string; name?: string }[] | null;
          const hit = (Array.isArray(list) ? list : []).find((l) => String(l.name ?? '').trim().toLowerCase() === name.toLowerCase());
          return hit ? String(hit.labelid || hit.id || '') || null : null;
        };
        let id = await find();
        if (!id && create) {
          try {
            await call('POST', '/label/edit', { labelid: 'new', name, color: name === add ? 5 : 1, delete: false });
          } catch (error) {
            noLabels.set(key, Date.now() + 3_600_000);
            throw error;
          }
          id = await find();
        }
        if (id) labelIds.set(`${key}|${name}`, id);
        return id;
      };
      try {
        if (remove) {
          const old = await idOf(remove, false);
          if (old) await call('POST', '/chat/labels', { number: phone, remove_labelid: old }).catch(() => undefined);
        }
        const id = await idOf(add, true);
        if (!id) throw new ProviderError(`Não conseguimos criar a etiqueta "${add}".`, false);
        await call('POST', '/chat/labels', { number: phone, add_labelid: id });
      } catch (error) {
        // Etiqueta apagada no celular: esquece os ids guardados (a próxima vez lê de novo).
        labelIds.delete(`${key}|${add}`);
        if (remove) labelIds.delete(`${key}|${remove}`);
        throw error;
      }
    },
    async setWebhook(url) {
      await call('POST', '/webhook', { enabled: true, url, events: ['messages'], excludeMessages: ['wasSentByApi', 'isGroupYes'] });
    },
  };
}
