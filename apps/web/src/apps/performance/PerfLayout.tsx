import { Alert, Badge, Center, Loader, Tabs } from '@mantine/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import type { PerfHome } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { PerfContext } from './bits';

/** App Desempenho (#/o/:orgKey/desempenho/*). */
export function PerfLayout() {
  return (
    <AppGate app="desempenho">
      <PerfArea />
    </AppGate>
  );
}

const TABS = [
  { value: '', label: 'Início' },
  { value: 'ciclos', label: 'Ciclos de avaliação' },
  { value: 'feedbacks', label: 'Feedbacks' },
];

function PerfArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [home, setHome] = useState<PerfHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/o/${org.key}/desempenho`;
  const reload = useCallback(async () => {
    try {
      setHome(await api.getPerformance(token, org.id));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [token, org.id]);
  useEffect(() => {
    void reload();
  }, [reload, location.pathname]);
  const value = useMemo(() => (home ? { home, reload, base } : null), [home, reload, base]);
  const section = location.pathname.slice(location.pathname.indexOf('/desempenho') + 11).replace(/^\//, '').split('/');
  const deep = section.length > 1 || section[0] === 'avaliacoes';
  const tab = section[0] === 'avaliacoes' ? 'ciclos' : section[0] || 'inicio';
  const pending = home ? home.requestsToMe.length : 0;

  return (
    <GridPage left={<HeaderTitle back={{ to: deep ? base : `/o/${org.key}`, label: deep ? 'Desempenho' : `Apps de ${org.name}` }} icon={<AppIcon app="desempenho" size={28} />} title="Desempenho" />}>
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !value ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : !value.home.hasHr ? (
        <Alert color="yellow" variant="light" title="Falta o app RH">
          O Desempenho usa as pessoas e os gestores do RH. {org.canManage ? <Link to={`/o/${org.key}/aplicativos`}>Instale o RH na loja.</Link> : 'Peça a quem gerencia a organização para instalar o RH.'}
        </Alert>
      ) : (
        <PerfContext.Provider value={value}>
          <Tabs value={tab} onChange={(v) => navigate(v && v !== 'inicio' ? `${base}/${v}` : base)} mb="md">
            <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }} className="soft-scroll">
              {TABS.map((t) => (
                <Tabs.Tab key={t.value || 'inicio'} value={t.value || 'inicio'}>
                  {t.label}
                  {t.value === '' && pending > 0 && (
                    <Badge size="xs" color="red" ml={6} circle>
                      {pending}
                    </Badge>
                  )}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          <Outlet />
        </PerfContext.Provider>
      )}
    </GridPage>
  );
}
