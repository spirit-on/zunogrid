import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import classes from './crm.module.css';

const MAP_WIDTH = 150;

/**
 * Área do quadro no desktop: ocupa a tela até o rodapé (a barra de rolagem horizontal fica sempre à vista, e cada
 * coluna rola por dentro) e mostra um mini-mapa das colunas, como no Jira, para pular de um lado ao outro.
 */
export function BoardViewport({ columns, children }: { columns: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const [view, setView] = useState({ left: 0, width: 1, total: 1 });

  // Altura = da posição do quadro até o fim da janela, descontando a margem de baixo do conteúdo e o rodapé da
  // página, para tudo caber na tela sem rolar. Mede essas duas peças direto: o espaço "abaixo do quadro" no
  // documento não serve, porque o conteúdo da GridPage estica (flex) até o rodapé e esse esticão entraria na conta.
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const container = el.closest<HTMLElement>('.mantine-Container-root');
      const padding = container ? parseFloat(getComputedStyle(container).paddingBottom) || 0 : 0;
      const footer = document.querySelector('footer')?.getBoundingClientRect().height ?? 0;
      setHeight(Math.max(360, Math.floor(window.innerHeight - top - padding - footer)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setView({ left: el.scrollLeft, width: el.clientWidth, total: el.scrollWidth });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [measure, columns]);

  const scale = MAP_WIDTH / view.total;
  const overflow = view.total > view.width + 1;

  /** Centraliza a parte visível no ponto do mini-mapa. */
  const jump = (clientX: number, target: HTMLElement) => {
    const el = ref.current;
    if (!el) return;
    const x = clientX - target.getBoundingClientRect().left;
    el.scrollLeft = x / scale - el.clientWidth / 2;
  };

  return (
    <div className={classes.boardWrap}>
      <div ref={ref} className={`${classes.board} soft-scroll`} style={{ height }} onScroll={measure} data-board-scroll>
        {children}
      </div>
      {overflow && (
        <div
          className={classes.minimap}
          style={{ width: MAP_WIDTH }}
          aria-hidden
          title="Arraste para navegar pelo quadro"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            jump(e.clientX, e.currentTarget);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) jump(e.clientX, e.currentTarget);
          }}
        >
          {Array.from({ length: columns }, (_, i) => (
            <span key={i} className={classes.minimapColumn} />
          ))}
          <span className={classes.minimapView} style={{ left: view.left * scale, width: view.width * scale }} />
        </div>
      )}
    </div>
  );
}
