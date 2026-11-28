import { Center, Loader } from '@mantine/core';
import { Navigate, Outlet } from 'react-router';
import { useAuth } from './useAuth';

function FullPageLoader() {
  return (
    <Center h="100dvh">
      <Loader />
    </Center>
  );
}

/** Só usuários logados. Os demais vão para o login. */
export function RequireAuth() {
  const { state } = useAuth();
  if (state.status === 'loading') return <FullPageLoader />;
  if (state.status === 'anonymous') return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** Só visitantes (telas de login). Quem já está logado vai para as organizações. */
export function GuestOnly() {
  const { state } = useAuth();
  if (state.status === 'loading') return <FullPageLoader />;
  if (state.status === 'authenticated') return <Navigate to="/organizacoes" replace />;
  return <Outlet />;
}
