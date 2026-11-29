import { Outlet } from 'react-router';
import { AppGate } from '../AppGate';

/** Rotas #/o/:orgKey/reunioes/*. */
export function MeetLayout() {
  return (
    <AppGate app="reunioes">
      <Outlet />
    </AppGate>
  );
}
