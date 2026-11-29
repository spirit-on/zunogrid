import { Button, Group, Modal, NumberInput, SegmentedControl, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconClock, IconHourglass, IconPlayerPause, IconPlayerPlay, IconRotate, IconTrash } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MEET_TIMER_MAX_MS, type MeetingJoin } from '@smarthub/shared';
import { playSound } from './sounds';
import { finishedOf, formatClock, pauseTimer, resumeTimer, shownOf, startTimer, type CallTimer } from './timer';
import classes from './meet.module.css';

/** Relógio que anda enquanto o cronômetro roda (4 vezes por segundo: o segundo vira na hora certa). */
function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [running]);
  return now;
}

const label = (t: CallTimer, ms: number) => formatClock(ms, t.mode === 'down');

/** Selo do cronômetro no topo da chamada, para todos. Quem é membro toca nele para controlar. */
export function TimerPill({ timer, onOpen }: { timer: CallTimer; onOpen?: () => void }) {
  const now = useNow(timer.running);
  const finished = finishedOf(timer, now);
  // Toca uma vez quando o regressivo chega a zero com a tela aberta (quem entra depois, já esgotado, não ouve).
  const wasFinished = useRef(finished);
  useEffect(() => {
    wasFinished.current = finishedOf(timer);
  }, [timer]);
  useEffect(() => {
    if (finished && !wasFinished.current) playSound('timer');
    wasFinished.current = finished;
  }, [finished]);

  const ms = shownOf(timer, now);
  const urgent = timer.mode === 'down' && timer.running && !finished && ms <= 10_000;
  const state = finished ? 'done' : urgent ? 'urgent' : timer.running ? 'running' : 'paused';
  const text = finished ? 'Tempo esgotado' : label(timer, ms);
  const content = (
    <>
      {timer.mode === 'down' ? <IconHourglass size={16} /> : <IconClock size={16} />}
      <span className={classes.timerClock}>{text}</span>
      {!timer.running && !finished && <span className={classes.timerPaused}>pausado</span>}
    </>
  );
  const aria = `${timer.mode === 'down' ? 'Temporizador' : 'Cronômetro'}: ${text}${!timer.running && !finished ? ', pausado' : ''}`;
  return onOpen ? (
    <UnstyledButton className={`${classes.timerPill} touch-target`} data-state={state} onClick={onOpen} aria-label={`${aria}. Controlar`}>
      {content}
    </UnstyledButton>
  ) : (
    <div className={classes.timerPill} data-state={state} role="timer" aria-label={aria}>
      {content}
    </div>
  );
}

/**
 * Tempo decorrido da chamada: fixo no topo, para todos, desde que a sala começou (o LiveKit informa pelo servidor).
 * O relógio do aparelho é corrigido pela hora do servidor; sem o início, vale a entrada mais antiga entre os presentes.
 */
export function CallElapsed({ join, earliestJoin }: { join: MeetingJoin; earliestJoin: number | null }) {
  const [offset] = useState(() => {
    const server = Date.parse(join.serverNow);
    return Number.isFinite(server) ? server - Date.now() : 0;
  });
  const started = useMemo(() => {
    const at = join.startedAt ? Date.parse(join.startedAt) : NaN;
    return Number.isFinite(at) ? at : earliestJoin;
  }, [join.startedAt, earliestJoin]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (started === null) return null;
  const text = formatClock(Math.max(0, now + offset - started));
  return (
    <div className={classes.elapsed} role="timer" aria-label={`Duração da chamada: ${text}`} title="Duração da chamada">
      <span className={classes.liveDot} aria-hidden />
      {text}
    </div>
  );
}

const PRESETS = [1, 2, 3, 5, 10, 15, 30];

/** Janela de controle (só membros): pausar, continuar, recomeçar, tirar ou começar outro. */
export function TimerModal({ opened, onClose, timer, myName, onChange }: { opened: boolean; onClose(): void; timer: CallTimer | null; myName: string; onChange(next: CallTimer | null): Promise<void> }) {
  const now = useNow(opened && !!timer?.running);
  const [mode, setMode] = useState<'up' | 'down'>(timer?.mode ?? 'down');
  const [minutes, setMinutes] = useState<number | string>(timer?.mode === 'down' ? Math.round(timer.durationMs / 60_000) || 5 : 5);
  const maxMinutes = MEET_TIMER_MAX_MS / 60_000;
  const mins = typeof minutes === 'number' ? minutes : Number(minutes);
  const validMinutes = Number.isInteger(mins) && mins >= 1 && mins <= maxMinutes;

  const change = (next: CallTimer | null, close = false) => {
    void onChange(next);
    if (close) onClose();
  };
  const finished = timer ? finishedOf(timer, now) : false;

  return (
    <Modal opened={opened} onClose={onClose} title="Cronômetro da chamada" radius="sm" zIndex={320} centered>
      <Stack gap="lg">
        {timer && (
          <Stack gap="xs">
            <Text ta="center" className={classes.timerBig} data-done={finished || undefined}>
              {finished ? 'Tempo esgotado' : label(timer, shownOf(timer, now))}
            </Text>
            <Text ta="center" size="sm" c="dimmed">
              {timer.mode === 'down' ? `Temporizador de ${formatClock(timer.durationMs)}` : 'Contando o tempo'}
              {timer.running ? '' : finished ? '' : ' · pausado'}
              {timer.by ? ` · por ${timer.by}` : ''}
            </Text>
            <Group grow gap="xs">
              {!finished &&
                (timer.running ? (
                  <Button variant="default" leftSection={<IconPlayerPause size={18} />} onClick={() => change(pauseTimer(timer, myName))}>
                    Pausar
                  </Button>
                ) : (
                  <Button leftSection={<IconPlayerPlay size={18} />} onClick={() => change(resumeTimer(timer, myName))}>
                    Continuar
                  </Button>
                ))}
              <Button variant="default" leftSection={<IconRotate size={18} />} onClick={() => change(startTimer(timer.mode, timer.durationMs, myName))}>
                Recomeçar
              </Button>
            </Group>
            <Button variant="subtle" color="red" leftSection={<IconTrash size={18} />} onClick={() => change(null, true)}>
              Tirar da tela de todos
            </Button>
          </Stack>
        )}

        <Stack gap="sm">
          {timer && (
            <Text fw={600} size="sm">
              Começar outro
            </Text>
          )}
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={(v) => setMode(v as 'up' | 'down')}
            data={[
              { value: 'down', label: 'Temporizador' },
              { value: 'up', label: 'Contar o tempo' },
            ]}
          />
          {mode === 'down' ? (
            <>
              <div className={classes.timerPresets}>
                {PRESETS.map((m) => (
                  <Button key={m} variant={mins === m ? 'filled' : 'default'} onClick={() => setMinutes(m)} aria-pressed={mins === m}>
                    {m} min
                  </Button>
                ))}
              </div>
              <NumberInput label="Minutos" min={1} max={maxMinutes} step={1} allowDecimal={false} value={minutes} onChange={setMinutes} error={validMinutes ? undefined : `De 1 a ${maxMinutes} minutos`} />
            </>
          ) : (
            <Text size="sm" c="dimmed">
              Conta o tempo a partir de agora, para todos verem quanto a reunião (ou a pauta) já durou.
            </Text>
          )}
          <Button
            leftSection={<IconPlayerPlay size={18} />}
            disabled={mode === 'down' && !validMinutes}
            onClick={() => change(startTimer(mode, mode === 'down' ? mins * 60_000 : 0, myName), true)}
          >
            Começar para todos
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
