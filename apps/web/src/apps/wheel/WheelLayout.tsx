import { Outlet } from 'react-router';
import { AppGate } from '../AppGate';

/** Rotas #/o/:orgKey/roleta/*. */
export function WheelLayout() {
  return (
    <AppGate app="roleta">
      <Outlet />
    </AppGate>
  );
}
