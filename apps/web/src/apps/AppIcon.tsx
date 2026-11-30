import type { AppId } from '@smarthub/shared';
import type { ReactNode } from 'react';

/*
 * Ícones dos apps: desenho próprio do Zunogrid (formas chapadas e sobrepostas, paleta da Spiriton).
 * Não copie ícones de outros produtos. Para um app novo, siga o mesmo estilo: 64×64, 2–3 formas,
 * cores da paleta abaixo, sobreposição com leve transparência.
 */
const C = {
  roxo: '#6a2bbd',
  profundo: '#2f0f5c',
  dourado: '#ffc21a',
  agua: '#1ec8a5',
  coral: '#ff6b57',
  azul: '#3b9bff',
  rosa: '#e0539b',
};

const ICONS: Record<AppId, ReactNode> = {
  // Colunas de um quadro: o trabalho andando.
  projetos: (
    <>
      <rect x="7" y="18" width="18" height="36" rx="7" fill={C.roxo} />
      <rect x="23" y="9" width="18" height="45" rx="7" fill={C.dourado} opacity="0.92" />
      <rect x="39" y="26" width="18" height="28" rx="7" fill={C.agua} opacity="0.9" />
    </>
  ),
  // Cartão de visita com uma pessoa.
  contatos: (
    <>
      <rect x="6" y="16" width="40" height="40" rx="10" fill={C.agua} transform="rotate(-10 26 36)" />
      <rect x="18" y="8" width="38" height="46" rx="10" fill={C.roxo} opacity="0.94" />
      <circle cx="37" cy="25" r="7" fill={C.dourado} />
      <path d="M24.5 46a12.5 11 0 0 1 25 0z" fill={C.dourado} />
    </>
  ),
  // Alvo: foco na venda.
  crm: (
    <>
      <circle cx="28" cy="36" r="22" fill={C.roxo} />
      <circle cx="35" cy="29" r="14" fill={C.coral} opacity="0.92" />
      <circle cx="40" cy="24" r="6.5" fill={C.dourado} />
    </>
  ),
  // Folha com uma resposta marcada.
  formularios: (
    <>
      <rect x="8" y="14" width="34" height="44" rx="7" fill={C.agua} transform="rotate(-8 25 36)" />
      <rect x="20" y="6" width="36" height="48" rx="8" fill={C.roxo} />
      <circle cx="31" cy="21" r="5" fill={C.dourado} />
      <rect x="39" y="18" width="11" height="6" rx="3" fill={C.dourado} />
      <circle cx="31" cy="37" r="5" fill="none" stroke={C.dourado} strokeWidth="3" />
      <rect x="39" y="34" width="11" height="6" rx="3" fill={C.dourado} opacity="0.6" />
    </>
  ),
  // Caixa (cubo).
  produtos: (
    <g strokeLinejoin="round" strokeWidth="4">
      <path d="M32 8 54 20 32 32 10 20Z" fill={C.dourado} stroke={C.dourado} />
      <path d="M10 20 32 32v24L10 44Z" fill={C.roxo} stroke={C.roxo} />
      <path d="M54 20 32 32v24l22-12Z" fill={C.profundo} stroke={C.profundo} />
    </g>
  ),
  // Cédula e moeda.
  financeiro: (
    <>
      <rect x="5" y="16" width="42" height="28" rx="7" fill={C.agua} transform="rotate(-12 26 30)" />
      <circle cx="41" cy="39" r="16" fill={C.dourado} opacity="0.95" />
      <circle cx="41" cy="39" r="9" fill="none" stroke="#fff" strokeWidth="3" opacity="0.7" />
    </>
  ),
  // Duas pessoas.
  rh: (
    <>
      <circle cx="41" cy="20" r="8" fill={C.coral} />
      <path d="M26 52a15 14 0 0 1 30 0z" fill={C.coral} />
      <circle cx="25" cy="25" r="9.5" fill={C.roxo} opacity="0.95" />
      <path d="M8 58a17 15.5 0 0 1 34 0z" fill={C.roxo} opacity="0.95" />
    </>
  ),
  // Barras subindo com uma estrela no topo: o desempenho reconhecido.
  desempenho: (
    <>
      <rect x="8" y="36" width="13" height="20" rx="5" fill={C.agua} opacity="0.9" />
      <rect x="25" y="26" width="13" height="30" rx="5" fill={C.roxo} opacity="0.95" />
      <rect x="42" y="16" width="13" height="40" rx="5" fill={C.coral} opacity="0.9" />
      <path d="M48.5 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill={C.dourado} />
    </>
  ),
  // Setas encadeadas: um passo levando ao outro (automação).
  flow: (
    <>
      <rect x="6" y="10" width="22" height="18" rx="5" fill={C.roxo} />
      <rect x="36" y="36" width="22" height="18" rx="5" fill={C.coral} />
      <path d="M28 19h10a8 8 0 0 1 8 8v9" stroke={C.profundo} strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M40 31l6 7 6-7" stroke={C.profundo} strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="17" cy="45" r="7" fill={C.dourado} />
    </>
  ),
  // Folha de calendário com a argola e o dia marcado.
  agenda: (
    <>
      <rect x="8" y="12" width="48" height="44" rx="8" fill={C.roxo} />
      <rect x="8" y="12" width="48" height="13" rx="6" fill={C.coral} />
      <rect x="18" y="6" width="6" height="12" rx="3" fill={C.profundo} />
      <rect x="40" y="6" width="6" height="12" rx="3" fill={C.profundo} />
      <rect x="17" y="32" width="9" height="8" rx="2" fill="#fff" opacity="0.55" />
      <rect x="30" y="32" width="9" height="8" rx="2" fill={C.dourado} />
      <rect x="43" y="32" width="5" height="8" rx="2" fill="#fff" opacity="0.55" />
      <rect x="17" y="44" width="9" height="7" rx="2" fill="#fff" opacity="0.55" />
      <rect x="30" y="44" width="9" height="7" rx="2" fill="#fff" opacity="0.55" />
    </>
  ),
  // Folhas empilhadas.
  documentos: (
    <>
      <rect x="20" y="6" width="34" height="44" rx="7" fill={C.azul} opacity="0.9" />
      <rect x="10" y="14" width="34" height="44" rx="7" fill={C.roxo} opacity="0.95" />
      <rect x="17" y="27" width="20" height="3.5" rx="1.75" fill="#fff" opacity="0.75" />
      <rect x="17" y="35" width="15" height="3.5" rx="1.75" fill="#fff" opacity="0.75" />
      <rect x="17" y="43" width="20" height="3.5" rx="1.75" fill="#fff" opacity="0.75" />
    </>
  ),
  // Dois balões de conversa sobrepostos.
  conversas: (
    <>
      <path d="M26 10h24a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8h-2v8l-9-8H26a8 8 0 0 1-8-8V18a8 8 0 0 1 8-8z" fill={C.agua} opacity="0.9" />
      <path d="M14 20h24a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8H24l-10 8v-8a8 8 0 0 1-8-8V28a8 8 0 0 1 8-8z" fill={C.roxo} opacity="0.95" />
      <circle cx="18" cy="35" r="2.6" fill="#fff" opacity="0.85" />
      <circle cx="26" cy="35" r="2.6" fill="#fff" opacity="0.85" />
      <circle cx="34" cy="35" r="2.6" fill="#fff" opacity="0.85" />
    </>
  ),
  // Tela de vídeo com a lente ao lado e um rosto: a reunião.
  reunioes: (
    <>
      <rect x="6" y="14" width="38" height="36" rx="6" fill={C.roxo} opacity="0.95" />
      <path d="M40 27l18-10v30L40 37z" fill={C.dourado} opacity="0.92" />
      <circle cx="25" cy="28" r="6" fill="#fff" opacity="0.88" />
      <path d="M13 46a12 9 0 0 1 24 0z" fill="#fff" opacity="0.88" />
    </>
  ),
  // Alvo com a seta no centro: a meta e o caminho até ela.
  okrs: (
    <>
      <circle cx="30" cy="34" r="24" fill={C.roxo} />
      <circle cx="30" cy="34" r="14" fill="#fff" opacity="0.9" />
      <circle cx="30" cy="34" r="6" fill={C.dourado} />
      <path d="M30 34L52 12" stroke={C.agua} strokeWidth="5" strokeLinecap="round" />
      <path d="M46 8h10v10z" fill={C.agua} />
    </>
  ),
  // Caneta e rubrica.
  assinar: (
    <>
      <path
        d="M7 48c6-14 12-16 13-9s-3 13 3 12 8-14 14-13 1 10 7 10"
        fill="none"
        stroke={C.roxo}
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="rotate(42 46 20)">
        <rect x="40" y="2" width="12" height="30" rx="6" fill={C.dourado} />
        <path d="M40 30h12l-6 10z" fill={C.rosa} strokeLinejoin="round" />
      </g>
    </>
  ),
  // Notas adesivas com um voto.
  retro: (
    <>
      <rect x="6" y="14" width="30" height="30" rx="5" fill={C.agua} transform="rotate(-9 21 29)" />
      <rect x="26" y="8" width="30" height="30" rx="5" fill={C.dourado} opacity="0.95" transform="rotate(7 41 23)" />
      <rect x="16" y="28" width="30" height="30" rx="5" fill={C.roxo} opacity="0.95" />
      <circle cx="38" cy="36" r="4.5" fill={C.coral} />
    </>
  ),
  // Duas cartas em leque, a da frente com um ponto.
  poker: (
    <>
      <rect x="9" y="12" width="26" height="38" rx="5" fill={C.agua} transform="rotate(-14 22 31)" />
      <rect x="27" y="10" width="26" height="38" rx="5" fill={C.roxo} opacity="0.95" transform="rotate(10 40 29)" />
      <circle cx="40" cy="29" r="6" fill={C.dourado} />
    </>
  ),
  // Balão de pergunta com um ponto de interrogação e uma estrela de acerto.
  quiz: (
    <>
      <path d="M8 14a8 8 0 0 1 8-8h28a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H26l-10 9v-9a8 8 0 0 1-8-8z" fill={C.roxo} />
      <path d="M24 19.5a6 6 0 1 1 8.5 5.5c-1.6.8-2.5 1.8-2.5 3.5" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="30" cy="35" r="2.6" fill="#fff" />
      <path d="M47 33l3.6 7.3 8 1.2-5.8 5.6 1.4 8-7.2-3.8-7.2 3.8 1.4-8-5.8-5.6 8-1.2z" fill={C.dourado} opacity="0.95" />
    </>
  ),
  // Roleta com o marcador no topo.
  roleta: (
    <>
      <circle cx="32" cy="35" r="24" fill={C.roxo} />
      <path d="M32 35V11a24 24 0 0 1 24 24z" fill={C.dourado} opacity="0.95" />
      <path d="M32 35v24A24 24 0 0 1 8 35z" fill={C.agua} opacity="0.9" />
      <circle cx="32" cy="35" r="5.5" fill="#fff" />
      <path d="M25 3h14l-7 11z" fill={C.coral} strokeLinejoin="round" />
    </>
  ),
};

/** Ícone do app num quadrado arredondado (fundo claro/escuro conforme o tema). */
export function AppIcon({ app, size = 64 }: { app: AppId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
      {ICONS[app]}
    </svg>
  );
}
