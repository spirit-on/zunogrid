import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../api';

export type LoadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

/**
 * Carrega uma lista do servidor e oferece `upsert` para refletir criações/edições sem recarregar.
 * Recarrega quando `deps` mudam (ex.: token, id da organização).
 */
export function useList<T extends { id: string; name: string }>(load: () => Promise<T[]>, deps: unknown[]) {
  const [state, setState] = useState<LoadState<T[]>>({ status: 'loading' });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    load()
      .then((data) => active && setState({ status: 'ready', data }))
      .catch((error: unknown) => active && setState({ status: 'error', message: errorMessage(error) }));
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
