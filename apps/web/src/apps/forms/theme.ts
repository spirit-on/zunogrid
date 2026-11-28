import { FORM_COVER_MAX_CHARS, type FormColor, type FormTheme } from '@smarthub/shared';
import type { CSSProperties } from 'react';

export const COLOR_LABELS: Record<FormColor, string> = {
  brand: 'Roxo',
  indigo: 'Anil',
  blue: 'Azul',
  cyan: 'Ciano',
  teal: 'Verde-água',
  green: 'Verde',
  orange: 'Laranja',
  red: 'Vermelho',
  pink: 'Rosa',
  dark: 'Grafite',
};

/**
 * Variáveis CSS do tema do formulário, para pôr num contêiner: troca a cor principal do Mantine só ali dentro
 * (botões, caixas de seleção, foco) e define o fundo (`--form-bg-light`/`--form-bg-dark`, usados em
 * `FormChrome.module.css`). O roxo (`brand`) já é a cor do app: não precisa trocar nada.
 */
export function themeVars(theme: FormTheme): CSSProperties {
  const c = theme.color;
  const vars: Record<string, string> = { '--form-accent': `var(--mantine-color-${c}-6)` };
  if (c !== 'brand') {
    for (let i = 0; i <= 9; i++) vars[`--mantine-primary-color-${i}`] = `var(--mantine-color-${c}-${i})`;
    for (const suffix of ['filled', 'filled-hover', 'light', 'light-hover', 'light-color', 'contrast']) {
      vars[`--mantine-primary-color-${suffix}`] = `var(--mantine-color-${c}-${suffix})`;
    }
  }
  if (theme.background === 'tint') {
    vars['--form-bg-light'] = `color-mix(in srgb, var(--mantine-color-${c}-6) 9%, #fff)`;
    vars['--form-bg-dark'] = `color-mix(in srgb, var(--mantine-color-${c}-6) 14%, var(--mantine-color-dark-8))`;
  }
  return vars as CSSProperties;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Capa em 4:1 (como a do Google Forms), da maior para a menor até caber numa célula da planilha. */
const WIDTHS = [1200, 960, 800, 640];
const QUALITIES = [0.82, 0.7, 0.58];
const FORMATS = ['image/webp', 'image/jpeg'] as const;

/** Recorta a imagem em 4:1 (centro) e reduz até caber no limite. Devolve o data URL. */
export async function prepareCover(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem (PNG, JPEG ou WebP).');
  if (file.size > MAX_FILE_BYTES) throw new Error('A imagem tem mais de 10 MB. Escolha uma menor.');
  const image = await loadImage(file);
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  if (!w || !h) throw new Error('Não foi possível ler esta imagem. Tente outra.');
  // Maior retângulo 4:1 centralizado.
  const cropW = Math.min(w, h * 4);
  const cropH = cropW / 4;
  const sx = (w - cropW) / 2;
  const sy = (h - cropH) / 2;

  for (const width of WIDTHS) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = width / 4;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; // JPEG não tem transparência
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, sx, sy, cropW, cropH, 0, 0, canvas.width, canvas.height);
    for (const format of FORMATS) {
      for (const quality of QUALITIES) {
        const url = canvas.toDataURL(format, quality);
        if (url.startsWith(`data:${format};`) && url.length <= FORM_COVER_MAX_CHARS) return url;
      }
    }
  }
  throw new Error('Não conseguimos reduzir esta imagem o suficiente. Tente uma mais simples.');
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler esta imagem. Tente outra.'));
    };
    image.src = url;
  });
}
