import { ENTITY_LOGO_MAX_CHARS } from '@smarthub/shared';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const SIZES = [256, 192, 128, 96];
/** WebP primeiro (menor); PNG mantém transparência onde não houver WebP (Safari); JPEG como último recurso. */
const FORMATS = ['image/webp', 'image/png', 'image/jpeg'] as const;

/**
 * Recorta a imagem em quadrado (centro) e reduz até caber no limite da planilha.
 * Devolve um data URL pronto para enviar ao servidor.
 */
export async function prepareLogo(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem (PNG, JPEG, WebP ou SVG).');
  if (file.size > MAX_FILE_BYTES) throw new Error('A imagem tem mais de 10 MB. Escolha uma menor.');

  const image = await loadImage(file);
  const side = Math.min(image.naturalWidth || image.width, image.naturalHeight || image.height);
  if (!side) throw new Error('Não foi possível ler esta imagem. Tente outra.');
  const sx = ((image.naturalWidth || image.width) - side) / 2;
  const sy = ((image.naturalHeight || image.height) - side) / 2;

  for (const size of SIZES) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    for (const format of FORMATS) {
      ctx.clearRect(0, 0, size, size);
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#ffffff'; // JPEG não tem transparência
        ctx.fillRect(0, 0, size, size);
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
      const url = canvas.toDataURL(format, 0.86);
      // Navegador sem suporte ao formato devolve PNG: só aceita se veio o formato pedido.
      if (url.startsWith(`data:${format};`) && url.length <= ENTITY_LOGO_MAX_CHARS) return url;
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
