import { Outlet } from 'react-router';
import { AppGate } from '../AppGate';

/** Rotas #/o/:orgKey/poker/*. */
export function PokerLayout() {
  return (
    <AppGate app="poker">
      <Outlet />
    </AppGate>
  );
}
