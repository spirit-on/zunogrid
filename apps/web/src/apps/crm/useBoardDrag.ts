import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** Distância (px) que o ponteiro precisa andar para virar arrasto; abaixo disso é clique. */
const START_DISTANCE = 6;
/** Faixa (px) perto da borda do quadro/coluna em que a rolagem automática começa. */
const EDGE_X = 96;
const EDGE_Y = 72;
/** Velocidade máxima da rolagem automática (px por quadro), atingida colado na borda. */
const MAX_SPEED = 22;

export interface BoardDrag {
  dealId: string;
  /** Etapa de onde o cartão saiu. */
  from: string;
  /** Etapa sob o ponteiro (null fora de qualquer coluna). */
  over: string | null;
  width: number;
  height: number;
  /** Posição inicial do cartão flutuante (o resto do movimento vai direto no estilo, sem re-render). */
  x: number;
  y: number;
}

interface Live {
  x: number;
  y: number;
  dx: number;
  dy: number;
  over: string | null;
  board: HTMLElement | null;
  raf: number;
}

const speed = (distance: number, zone: number) => Math.ceil(((zone - distance) / zone) * MAX_SPEED);

/** Transformação do cartão flutuante: segue o ponteiro, levemente inclinado. */
export const overlayTransform = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0) rotate(3deg)`;

/**
 * Arrastar cartões entre colunas com o ponteiro (mouse/caneta; no toque o cartão usa o menu "Mover").
 * O cartão vira uma cópia flutuante inclinada que segue o ponteiro, a coluna sob ele fica destacada e, perto
 * das bordas, o quadro rola para os lados e a coluna para cima/baixo sozinhos. Esc cancela.
 *
 * Marcações esperadas no DOM: o quadro rolável com `data-board-scroll`, cada coluna com `data-stage="<id>"` e a
 * lista de cartões da coluna com `data-cards`. Nada dentro de `data-no-drag` inicia arrasto. Botões dentro do cartão não iniciam arrasto, exceto o que tiver
 * `data-drag-handle` (a área principal do cartão).
 */
export function useBoardDrag(onDrop: (dealId: string, stageId: string) => void) {
  const [drag, setDrag] = useState<BoardDrag | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  useEffect(() => () => cleanup.current?.(), []);

  const start = useCallback((event: ReactPointerEvent<HTMLElement>, dealId: string, from: string) => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-no-drag]')) return;
    const interactive = target.closest('button, a, input, textarea, select, [role="radio"], [role="slider"], [role="menuitem"]');
    if (interactive && !interactive.hasAttribute('data-drag-handle')) return;

    const card = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    let started = false;

    const place = () => {
      const l = live.current;
      if (l && overlayRef.current) overlayRef.current.style.transform = overlayTransform(l.x - l.dx, l.y - l.dy);
    };

    const hitTest = () => {
      const l = live.current;
      if (!l) return;
      const column = document.elementFromPoint(l.x, l.y)?.closest<HTMLElement>('[data-stage]');
      const over = column?.dataset.stage ?? null;
      if (over !== l.over) {
        l.over = over;
        setDrag((d) => d && { ...d, over });
      }
    };

    // Rolagem automática perto das bordas: o quadro na horizontal, a coluna sob o ponteiro na vertical.
    const tick = () => {
      const l = live.current;
      if (!l) return;
      let scrolled = false;
      if (l.board) {
        const r = l.board.getBoundingClientRect();
        if (l.x < r.left + EDGE_X && l.board.scrollLeft > 0) {
          l.board.scrollLeft -= speed(Math.max(0, l.x - r.left), EDGE_X);
          scrolled = true;
        } else if (l.x > r.right - EDGE_X && l.board.scrollLeft + l.board.clientWidth < l.board.scrollWidth) {
          l.board.scrollLeft += speed(Math.max(0, r.right - l.x), EDGE_X);
          scrolled = true;
        }
      }
      const list = document.elementFromPoint(l.x, l.y)?.closest('[data-stage]')?.querySelector<HTMLElement>('[data-cards]');
      if (list && list.scrollHeight > list.clientHeight) {
        const r = list.getBoundingClientRect();
        if (l.y < r.top + EDGE_Y && list.scrollTop > 0) {
          list.scrollTop -= speed(Math.max(0, l.y - r.top), EDGE_Y);
          scrolled = true;
        } else if (l.y > r.bottom - EDGE_Y && list.scrollTop + list.clientHeight < list.scrollHeight) {
          list.scrollTop += speed(Math.max(0, r.bottom - l.y), EDGE_Y);
          scrolled = true;
        }
      }
      if (scrolled) hitTest();
      l.raf = requestAnimationFrame(tick);
    };

    const finish = (commit: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      cleanup.current = null;
      if (!started) return;

      const l = live.current;
      if (l) cancelAnimationFrame(l.raf);
      live.current = null;
      document.documentElement.removeAttribute('data-board-dragging');
      setDrag(null);
      // O pointerup sobre o cartão ainda geraria um clique (que abriria a oportunidade): engole esse clique.
      const swallow = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);

      if (commit && l?.over && l.over !== from) onDropRef.current(dealId, l.over);
    };

    function onMove(e: PointerEvent) {
      if (!started) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < START_DISTANCE) return;
        started = true;
        const rect = card.getBoundingClientRect();
        const dx = startX - rect.left;
        const dy = startY - rect.top;
        live.current = { x: e.clientX, y: e.clientY, dx, dy, over: from, board: card.closest('[data-board-scroll]'), raf: 0 };
        document.documentElement.setAttribute('data-board-dragging', '');
        window.getSelection()?.removeAllRanges();
        setDrag({ dealId, from, over: from, width: rect.width, height: rect.height, x: e.clientX - dx, y: e.clientY - dy });
        live.current.raf = requestAnimationFrame(tick);
      }
      const l = live.current!;
      l.x = e.clientX;
      l.y = e.clientY;
      place();
      hitTest();
    }
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') finish(false);
    }

    cleanup.current?.();
    cleanup.current = () => finish(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
  }, []);

  return { drag, start, overlayRef };
}
