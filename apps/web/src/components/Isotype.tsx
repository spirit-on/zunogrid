/*
 * Marca do Zunogrid. Fontes canônicas em brand/zunogrid/ (logo.svg e isotipo.svg) — mantenha iguais.
 * - Logo: o nome em letras monolinha próprias; o traço usa `currentColor` (roxo por padrão, ver --zg-logo).
 * - Isotipo: o "z" branco num quadrado roxo, com o ponto dourado (o mesmo do "i" do logo).
 */
const GOLD = '#ffc21a';

export function Isotype({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Zunogrid">
      <rect width="64" height="64" rx="10" fill="#6a2bbd" />
      <path d="M17 20 H45 L17 46 H45" fill="none" stroke="#fff" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="52" cy="12" r="4.5" fill={GOLD} />
    </svg>
  );
}

/** Proporção do logo (largura / altura), para quem precisar reservar espaço. */
const VIEW = { x: -6, y: -30, w: 312, h: 94 };

/**
 * Logo escrito "zunogrid". `height` em px; a cor vem de `color` (padrão: roxo da marca, que clareia no tema
 * escuro). Passe `color="#fff"` sobre fundos escuros.
 */
export function Logo({ height = 28, color = 'var(--zg-logo)' }: { height?: number; color?: string }) {
  return (
    <svg
      height={height}
      width={(height * VIEW.w) / VIEW.h}
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      role="img"
      aria-label="Zunogrid"
      style={{ color, display: 'block', flex: 'none' }}
    >
      <g fill="none" stroke="currentColor" strokeWidth={10} strokeLinecap="round" strokeLinejoin="round">
        <path d="M0 0 H30 L0 40 H30" />
        <path d="M44 0 V25 A15 15 0 0 0 74 25 V0 M74 25 V40" />
        <path d="M88 0 V40 M88 15 A15 15 0 0 1 118 15 V40" />
        <circle cx="147" cy="20" r="15" />
        <circle cx="191" cy="20" r="15" />
        <path d="M206 0 V43 A15 15 0 0 1 178 51" />
        <path d="M220 0 V40 M220 15 A15 15 0 0 1 242 2" />
        <path d="M256 0 V40" />
        <circle cx="285" cy="20" r="15" />
        <path d="M300 -24 V40" />
      </g>
      <circle cx="256" cy="-17" r="6.5" fill={GOLD} />
    </svg>
  );
}
