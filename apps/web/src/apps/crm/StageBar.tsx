import { UnstyledButton } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { CrmStage } from '@smarthub/shared';
import classes from './crm.module.css';

/**
 * Etapas em setas (como a barra de status do Odoo). Ganho e Perdido não entram: viram os botões e a faixa da ficha.
 * No celular a barra rola de lado dentro dela mesma, centrada na etapa atual.
 */
export function StageBar({
  stages,
  current,
  onSelect,
  disabled,
  count,
}: {
  stages: CrmStage[];
  current: string | null;
  onSelect(stage: CrmStage): void;
  disabled?: boolean;
  /** Mostra a quantidade ao lado do nome (quadro no celular). */
  count?(stage: CrmStage): number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = ref.current;
    const active = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (bar && active) bar.scrollLeft = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
  }, [current]);

  return (
    <div ref={ref} className={classes.stageSteps} role="group" aria-label="Etapa">
      {stages.map((stage) => (
        <UnstyledButton
          key={stage.id}
          className={classes.step}
          aria-current={stage.id === current ? 'step' : undefined}
          aria-pressed={stage.id === current}
          disabled={disabled}
          onClick={() => stage.id !== current && onSelect(stage)}
        >
          {stage.name}
          {count && <span className={classes.stepCount}>{count(stage)}</span>}
        </UnstyledButton>
      ))}
    </div>
  );
}
