import type { ReactNode } from 'react';
import { APPS, type AppId } from '@smarthub/shared';
import { NotFound, useOrg } from '../orgs/OrgLayout';

/** Só mostra o conteúdo se o app existir e estiver ligado na organização. */
export function AppGate({ app, children }: { app: string; children: ReactNode }) {
  const { org } = useOrg();
  const definition = APPS.find((a) => a.id === app);
  if (!definition) {
    return <NotFound title="Página não encontrada" message="Este endereço não existe." to={`/o/${org.key}`} action="Ver apps" />;
  }
  if (!org.apps.includes(definition.id as AppId)) {
    return (
      <NotFound
        title={`${definition.name} não está instalado`}
        message={`Este app não está instalado em ${org.name}.${org.canManage ? ' Instale em Aplicativos.' : ''}`}
        to={`/o/${org.key}/aplicativos`}
        action="Ver aplicativos"
      />
    );
  }
  if ((org.blockedApps ?? []).includes(definition.id as AppId)) {
    return (
      <NotFound
        title={`Sem acesso ao ${definition.name}`}
        message={`O seu perfil de acesso em ${org.name} não inclui este app. Se precisar, peça a quem gerencia a organização.`}
        to={`/o/${org.key}`}
        action="Ver os meus apps"
      />
    );
  }
  return <>{children}</>;
}
