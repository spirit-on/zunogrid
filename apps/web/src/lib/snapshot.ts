/**
 * Última resposta conhecida de algumas consultas (sessão, organizações, projetos, contatos, quadro do CRM), guardada
 * no navegador para a tela aparecer na hora ao abrir; a resposta nova do servidor substitui logo em seguida.
 *
 * - Só para mostrar: quem decide o acesso continua sendo o servidor, a cada chamada.
 * - Separado por pessoa (e-mail) e apagado ao sair (`clearSnapshots`), para não sobrar nada num computador
 *   compartilhado.
 * - Falhar (modo anônimo, armazenamento cheio) só desliga o atalho.
 */
const PREFIX = 'smarthub.cache.';
/** Maior resposta guardada (o localStorage tem uns 5 MB por site). */
const MAX_CHARS = 1_500_000;

let owner: string | null = null;

/** Quem está usando (as chaves levam o e-mail). null = ninguém: nada é lido nem gravado. */
export function setSnapshotOwner(email: string | null) {
  owner = email ? email.toLowerCase() : null;
}

const fullKey = (key: string) => (owner ? `${PREFIX}${owner}.${key}` : null);

export function readSnapshot<T>(key: string): T | null {
  const k = fullKey(key);
  if (!k) return null;
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeSnapshot(key: string, value: unknown) {
  const k = fullKey(key);
  if (!k) return;
  try {
    const raw = JSON.stringify(value);
    if (raw.length > MAX_CHARS) localStorage.removeItem(k);
    else localStorage.setItem(k, raw);
  } catch {
    // Sem espaço ou sem acesso: segue sem atalho.
  }
}

/** Apaga tudo (ao sair ou quando a sessão cai). */
export function clearSnapshots() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {
    // ignora
  }
}
