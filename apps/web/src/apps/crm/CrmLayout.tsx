import { Button, Center, Loader, Stack, Text } from '@mantine/core';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router';
import type { ContactSummary, CrmBoard, DealSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { readSnapshot, writeSnapshot } from '../../lib/snapshot';
import { AppGate } from '../AppGate';
import { canUseApp } from '../../orgs/useAppRole';

interface CrmValue {
  board: CrmBoard;
  reload(): void;
  setBoard(update: (board: CrmBoard) => CrmBoard): void;
  upsertDeal(deal: DealSummary): void;
  removeDeal(id: string): void;
  /** Contatos da org para ligar às oportunidades; null se o app Contatos não estiver disponível. */
  contacts: ContactSummary[] | null;
  reloadContacts(): Promise<void>;
}
const CrmContext = createContext<CrmValue | null>(null);

export function useCrm(): CrmValue {
  const ctx = useContext(CrmContext);
  if (!ctx) throw new Error('useCrm precisa estar dentro de <CrmLayout>.');
  return ctx;
}

/** Rotas #/o/:orgKey/crm/*: carrega o quadro (etapas, oportunidades, marcadores, pessoas) uma vez. */
export function CrmLayout() {
  return (
    <AppGate app="crm">
      <CrmData />
    </AppGate>
  );
}

type State = { status: 'loading' } | { status: 'ready'; board: CrmBoard } | { status: 'error'; message: string };

function CrmData() {
  const { token } = useSession();
  const { org } = useOrg();
  // O último quadro desta org (lib/snapshot) aparece na hora; o do servidor substitui quando chega.
  const cacheKey = `crm.${org.id}`;
  const cached = (): State => {
    const board = readSnapshot<CrmBoard>(cacheKey);
    return board ? { status: 'ready', board } : { status: 'loading' };
  };
  const [state, setState] = useState<State>(cached);
  const [version, setVersion] = useState(0);
  const [contacts, setContacts] = useState<ContactSummary[] | null>(null);
  const stateKey = useRef(cacheKey);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (state.status === 'ready') writeSnapshot(stateKey.current, state.board);
  }, [state]);

  useEffect(() => {
    let active = true;
    if (loadedFor.current !== cacheKey) {
      loadedFor.current = cacheKey;
      stateKey.current = cacheKey;
      setState(cached());
    }
    api
      .getCrmBoard(token, org.id)
      .then((board) => active && setState({ status: 'ready', board }))
      .catch((err: unknown) => {
        // Com quadro guardado na tela, fica ele (a próxima ação ou recarga tenta de novo).
        if (active) setState((s) => (s.status === 'ready' ? s : { status: 'error', message: errorMessage(err) }));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, org.id, version]);

  const reloadContacts = useCallback(async () => {
    if (!canUseApp(org, 'contatos')) return setContacts(null);
    try {
      setContacts(await api.listContacts(token, org.id));
    } catch {
      setContacts(null);
    }
  }, [token, org.id, org.apps]);
  useEffect(() => {
    void reloadContacts();
  }, [reloadContacts]);

  const setBoard = useCallback(
    (update: (board: CrmBoard) => CrmBoard) => setState((s) => (s.status === 'ready' ? { status: 'ready', board: update(s.board) } : s)),
    [],
  );
  const upsertDeal = useCallback(
    (deal: DealSummary) => setBoard((b) => ({ ...b, deals: [deal, ...b.deals.filter((d) => d.id !== deal.id)] })),
    [setBoard],
  );
  const removeDeal = useCallback((id: string) => setBoard((b) => ({ ...b, deals: b.deals.filter((d) => d.id !== id) })), [setBoard]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  if (state.status === 'loading') {
    return (
      <Center h="100dvh">
        <Loader />
      </Center>
    );
  }
  if (state.status === 'error') {
    return (
      <Center h="100dvh" p="md">
        <Stack align="center" gap="sm">
          <Text c="red" ta="center">
            {state.message}
          </Text>
          <Button onClick={() => (setState({ status: 'loading' }), reload())}>Tentar de novo</Button>
        </Stack>
      </Center>
    );
  }
  return (
    <CrmContext.Provider value={{ board: state.board, reload, setBoard, upsertDeal, removeDeal, contacts, reloadContacts }}>
      <Outlet />
    </CrmContext.Provider>
  );
}
