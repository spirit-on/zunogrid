import { useSyncExternalStore } from 'react';
import { api } from '../api';
import { readSnapshot, writeSnapshot } from './snapshot';

/**
 * Fotos de perfil (e-mail → data URL), carregadas por org (`getOrgAvatars`) quando a org abre e guardadas na última
 * resposta (`lib/snapshot`). Qualquer avatar de pessoa lê daqui com `useAvatar(email)`.
 */
let photos: Record<string, string> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const loaded = new Set<string>();

export function loadOrgAvatars(token: string, orgId: string, force = false) {
  if (loaded.has(orgId) && !force) return;
  loaded.add(orgId);
  const cached = readSnapshot<Record<string, string>>(`avatars.${orgId}`);
  if (cached) {
    photos = { ...photos, ...cached };
    emit();
  }
  api.getOrgAvatars(token, orgId).then(
    (map) => {
      writeSnapshot(`avatars.${orgId}`, map);
      photos = { ...photos, ...map };
      emit();
    },
    () => loaded.delete(orgId),
  );
}

/** Troca a foto de alguém na hora (ex.: depois de salvar o próprio perfil). */
export function setAvatar(email: string, photo: string | null) {
  const next = { ...photos };
  if (photo) next[email.toLowerCase()] = photo;
  else delete next[email.toLowerCase()];
  photos = next;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useAvatar(email: string | null | undefined): string | null {
  return useSyncExternalStore(subscribe, () => (email ? (photos[email.toLowerCase()] ?? null) : null));
}
