import { Badge } from '@mantine/core';
import { Navigate, useNavigate } from 'react-router';
import { isGlobalManager } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { EntityGrid } from '../../entities/EntityGrid';
import { ORG_LABELS } from '../../entities/labels';
import { useOrganizations } from '../../orgs/OrganizationsProvider';

/**
 * Tela inicial depois do login (#/organizacoes). Quem participa de uma única organização (e não é
 * OWNER/ADMIN global) vai direto para ela.
 */
export function OrganizationsPage() {
  const navigate = useNavigate();
  const { token, user } = useSession();
  const { state, reload, upsert } = useOrganizations();
  const global = isGlobalManager(user.role);

  if (state.status === 'ready' && state.data.length === 1 && !global) {
    return <Navigate to={`/o/${state.data[0]!.key}`} replace />;
  }

  return (
    <GridPage left={<HeaderTitle icon={<Logo height={24} />} />}>
      <EntityGrid
        labels={ORG_LABELS}
        state={state}
        reload={reload}
        canManage={global}
        onOpen={(org) => navigate(`/o/${org.key}`)}
        create={(input) => api.createOrganization(token, input)}
        update={(org, input) => api.updateOrganization(token, org.id, input)}
        onSaved={upsert}
        renderBadges={(org) =>
          org.myRole && (
            <Badge variant="light" radius="sm">
              {org.myRole === 'ADMIN' ? 'Admin' : 'Membro'}
            </Badge>
          )
        }
      />
    </GridPage>
  );
}
