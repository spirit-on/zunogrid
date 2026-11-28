import { Outlet } from 'react-router';
import { AppGate } from '../AppGate';

/** Rotas #/o/:orgKey/quiz/*. */
export function QuizLayout() {
  return (
    <AppGate app="quiz">
      <Outlet />
    </AppGate>
  );
}
