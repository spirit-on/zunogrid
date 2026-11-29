import { Alert, Badge, Center, Loader, Tabs } from '@mantine/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import type { HrOverview, HrPerson } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { HrContext, todayIso, type HrValue } from './bits';

/** App RH (#/o/:orgKey/rh/*): abas por rota; a ficha da pessoa e o formulário são páginas inteiras. */
export function HrLayout() {
  return (
    <AppGate app="rh">
      <HrArea />
    </AppGate>
  );
}

const TABS = [
  { value: 'pessoas', label: 'Pessoas', path: '' },
  { value: 'organograma', label: 'Organograma', path: 'organograma' },
  { value: 'projetos', label: 'Projetos', path: 'projetos' },
  { value: 'ausencias', label: 'Ausências', path: 'ausencias' },
  { value: 'estrutura', label: 'Estrutura', path: 'estrutura' },
] as const;

function HrArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const today = todayIso();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [data, setData] = useState<HrOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/o/${org.key}/rh`;

  const reload = useCallback(async () => {
    try {
      setData(await api.getHr(token, org.id, year));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, org.id, year]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo<HrValue | null>(() => {
    if (!data) return null;
    const byId = new Map(data.people.map((p) => [p.id, p] as const));
    const catalogById = new Map(data.catalog.map((c) => [c.id, c] as const));
    return {
      data,
      reload,
      year,
      setYear,
      today,
      base,
      byId,
      catalogById,
      departmentOf: (p: HrPerson) => (p.departmentId ? (catalogById.get(p.departmentId)?.name ?? '') : p.department),
      branchOf: (p: HrPerson) => (p.branchId ? (catalogById.get(p.branchId)?.name ?? '') : p.location),
    };
  }, [data, reload, year, today, base]);

  const rest = location.pathname.slice(location.pathname.indexOf('/rh') + 3).replace(/^\//, '');
  const section = rest.split('/')[0] ?? '';
  // Ficha e formulário ficam sem as abas (página inteira).
  const inPerson = section === 'pessoas';
  const tab = TABS.find((t) => t.path === section)?.value ?? 'pessoas';
  const toDecide = data?.absences.filter((a) => a.canDecide).length ?? 0;
  const tabs = TABS.filter((t) => t.value !== 'estrutura' || data?.canManage);

  return (
    <GridPage left={<HeaderTitle back={{ to: inPerson ? base : `/o/${org.key}`, label: inPerson ? 'RH' : `Apps de ${org.name}` }} icon={<AppIcon app="rh" size={28} />} title="RH" />}>
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !value ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : (
        <HrContext.Provider value={value}>
          {!inPerson && (
            <Tabs value={tab} onChange={(v) => navigate(`${base}/${TABS.find((t) => t.value === v)?.path ?? ''}`)} mb="md">
              <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }} className="soft-scroll">
                {tabs.map((t) => (
                  <Tabs.Tab key={t.value} value={t.value}>
                    {t.label}
                    {t.value === 'ausencias' && toDecide > 0 && (
                      <Badge size="xs" color="red" ml={6} circle>
                        {toDecide}
                      </Badge>
                    )}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs>
          )}
          <Outlet />
        </HrContext.Provider>
      )}
    </GridPage>
  );
}
