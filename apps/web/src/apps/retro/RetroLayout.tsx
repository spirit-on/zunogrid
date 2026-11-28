import { Outlet } from 'react-router';
import { AppGate } from '../AppGate';

/** Rotas #/o/:orgKey/retro/*. */
export function RetroLayout() {
  return (
    <AppGate app="retro">
      <Outlet />
    </AppGate>
  );
}
