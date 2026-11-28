import { createContext, useContext, type ReactNode } from 'react';
import type { Organization } from '@smarthub/shared';
import { api } from '../api';
import { useSession } from '../auth/useAuth';
import { useList } from '../entities/useList';

type OrgsValue = ReturnType<typeof useList<Organization>>;
const OrgsContext = createContext<OrgsValue | null>(null);

/** Carrega as organizações visíveis uma vez por sessão e as compartilha entre as telas. */
export function OrganizationsProvider({ children }: { children: ReactNode }) {
  const { token } = useSession();
  const value = useList(() => api.listOrganizations(token), [token], 'orgs');
  return <OrgsContext.Provider value={value}>{children}</OrgsContext.Provider>;
}

export function useOrganizations(): OrgsValue {
  const ctx = useContext(OrgsContext);
  if (!ctx) throw new Error('useOrganizations precisa estar dentro de <OrganizationsProvider>.');
  return ctx;
}
