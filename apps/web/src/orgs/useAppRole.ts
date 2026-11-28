import { atLeast, type AppId, type AppRole } from '@smarthub/shared';
import { useOrg } from './OrgLayout';

/**
 * Papel de quem está usando no app (padrão da org + exceção do app), para esconder botões. Quem decide é o servidor.
 * `can('EDITOR')`: cria e edita; `can('ADMIN')`: o que é de administrador do app.
 */
export function useAppRole(app: AppId): { role: AppRole; can: (min: AppRole) => boolean } {
  const { org } = useOrg();
  const role = org.appRoles?.[app] ?? 'VIEWER';
  return { role, can: (min) => atLeast(role, min) };
}
