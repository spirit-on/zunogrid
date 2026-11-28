import type { GuestCredential } from '@smarthub/shared';

/**
 * Credencial de convidado (apps ao vivo) guardada no navegador, por convite: voltar ao link (ou recarregar) mantém a
 * pessoa dentro com o mesmo apelido. Falhar (modo anônimo) só obriga a entrar de novo.
 */
const PREFIX = 'smarthub.live.guest.';

export function readGuest(invite: string): GuestCredential | null {
  try {
    const raw = localStorage.getItem(PREFIX + invite);
    return raw ? (JSON.parse(raw) as GuestCredential) : null;
  } catch {
    return null;
  }
}

export function saveGuest(credential: GuestCredential) {
  try {
    localStorage.setItem(PREFIX + credential.invite, JSON.stringify(credential));
  } catch {
    // segue sem guardar
  }
}

export function forgetGuest(invite: string) {
  try {
    localStorage.removeItem(PREFIX + invite);
  } catch {
    // ignora
  }
}

/** Endereço do link de convite (mesmo site em que está aberto). */
export const inviteUrl = (token: string) => `${window.location.origin}${window.location.pathname}#/ao-vivo/${token}`;
export const pinUrl = () => `${window.location.origin}${window.location.pathname}#/entrar`;
