import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api';
import { readSnapshot, writeSnapshot } from '../lib/snapshot';

export type LoadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

/**
 * Carrega uma lista do servidor e oferece `upsert` para refletir criações/edições sem recarregar.
 * Recarrega quando `deps` mudam (ex.: token, id da organização).
 *
 * Com `cacheKey`, mostra na hora a última lista guardada no navegador (lib/snapshot) e troca pela do servidor quando
 * ela chega (sem "carregando"). Erro com lista guardada: fica a guardada.
 */
export function useList<T extends { id: string; name: string }>(load: () => Promise<T[]>, deps: unknown[], cacheKey?: string) {
  const cachedState = (): LoadState<T[]> => {
    const cached = cacheKey ? readSnapshot<T[]>(cacheKey) : null;
    return cached ? { status: 'ready', data: cached } : { status: 'loading' };
  };
  const [state, setState] = useState<LoadState<T[]>>(cachedState);
  const [version, setVersion] = useState(0);
  // De qual chave/deps é a lista em `state` (trocar de org não pode gravar a lista antiga na chave nova).
  const stateKey = useRef(cacheKey);
  const loadedDeps = useRef<string | null>(null);

  useEffect(() => {
    if (stateKey.current && state.status === 'ready') writeSnapshot(stateKey.current, state.data);
  }, [state]);

  useEffect(() => {
    let active = true;
    const depsKey = JSON.stringify(deps);
    if (loadedDeps.current !== depsKey) {
      loadedDeps.current = depsKey;
      stateKey.current = cacheKey;
      setState(cachedState());
    } else if (!cacheKey) {
      // Recarregar (`reload`): a lista atual fica na tela até a nova chegar (sem piscar "vazio").
      setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    }
    load()
      .then((data) => active && setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (active) setState((current) => (current.status === 'ready' ? current : { status: 'error', message: errorMessage(error) }));
      });
    return () => {
      active = false;
    };
    // `load` muda a cada render; quem decide quando recarregar são as deps.
  }, [...deps, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const upsert = useCallback((item: T) => {
    setState((current) =>
      current.status === 'ready'
        ? { status: 'ready', data: [...current.data.filter((i) => i.id !== item.id), item].sort(byName) }
        : current,
    );
  }, []);
  const remove = useCallback((id: string) => {
    setState((current) =>
      current.status === 'ready' ? { status: 'ready', data: current.data.filter((i) => i.id !== id) } : current,
    );
  }, []);

  return { state, reload, upsert, remove };
}
