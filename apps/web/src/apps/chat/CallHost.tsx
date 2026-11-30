import { memo, useEffect } from 'react';
import { useCall, type CallEnd } from '../meet/useCall';
import { callStore, type ActiveCall } from './activeCall';

/** A conexão da chamada ativa (montado pelo ActiveCallProvider; desmontar desconecta). Não desenha nada. */
export const CallHost = memo(function CallHost({ call, onEnd }: { call: ActiveCall; onEnd(reason: CallEnd): void }) {
  const controls = useCall(call.join, call.media);
  // Publica os controles a cada render (o store avisa a tela da chamada e o painel).
  useEffect(() => callStore.set(controls));
  useEffect(() => () => callStore.set(null), []);
  useEffect(() => {
    if (controls.ended) onEnd(controls.ended);
  }, [controls.ended, onEnd]);
  return null;
});
