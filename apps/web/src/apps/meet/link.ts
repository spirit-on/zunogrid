/**
 * Link de convidados. Em produção é o caminho real `/r/<código>` (a Function `meetLink` devolve a prévia og para
 * WhatsApp etc. e leva para `#/r/<código>`); no `pnpm dev` não há Function, então vai direto ao fragmento.
 */
export function meetingLink(code: string): string {
  const origin = window.location.origin;
  return import.meta.env.DEV ? `${origin}${window.location.pathname}#/r/${code}` : `${origin}/r/${code}`;
}

/** Copia; devolve false se o navegador não deixar (a tela mostra o link para copiar à mão). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
