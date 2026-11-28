import { useNavigate } from 'react-router';
import { api } from '../../api';
import { AppGate } from '../../apps/AppGate';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { EntityGrid } from '../../entities/EntityGrid';
import { PROJECT_LABELS } from '../../entities/labels';
import { useOrg } from '../../orgs/OrgLayout';

/** App Projetos da organização (#/o/:orgKey/projetos). */
export function OrgProjectsPage() {
  const navigate = useNavigate();
  const { token } = useSession();
  const { org, projects } = useOrg();

  return (
    <AppGate app="projetos">
    <GridPage
      left={
        <HeaderTitle
          back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }}
          icon={<EntityAvatar entity={org} size={28} />}
          title={org.name}
        />
      }
    >
      <EntityGrid
        labels={PROJECT_LABELS}
        state={projects.state}
        reload={projects.reload}
        canManage={org.canManage}
        onOpen={(project) => navigate(`/o/${org.key}/projetos/${project.key}`)}
        create={(input) => api.createProject(token, org.id, input)}
        update={(project, input) => api.updateProject(token, project.id, input)}
        onSaved={projects.upsert}
      />
    </GridPage>
    </AppGate>
  );
}
