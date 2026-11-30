import { FLOW_EMAIL_LOGO_MAX_CHARS, FLOW_EMAIL_SIGNATURE_IMAGE_MAX_CHARS } from '@smarthub/shared';

/**
 * Logo do e-mail: mantém a proporção (logos costumam ser largos), reduz até 480×144 e grava em PNG (transparência; o
 * Outlook não mostra WebP) ou, se não couber, JPEG com fundo branco. Aceita arquivo ou data URL (o logo da org).
 */
export const prepareEmailLogo = (source: File | string) => prepareEmailImage(source, 480, 144, FLOW_EMAIL_LOGO_MAX_CHARS);

/** Imagem da assinatura (cartão de visita): até 1200 px de largura, para ficar nítida exibida em 480–600 px. */
export const prepareSignatureImage = (source: File | string) => prepareEmailImage(source, 1200, 600, FLOW_EMAIL_SIGNATURE_IMAGE_MAX_CHARS);

async function prepareEmailImage(source: File | string, maxW: number, maxH: number, maxChars: number): Promise<string> {
  if (source instanceof File) {
    if (!source.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem (PNG, JPEG, WebP ou SVG).');
    if (source.size > 10 * 1024 * 1024) throw new Error('A imagem tem mais de 10 MB. Escolha uma menor.');
  }
  const url = source instanceof File ? URL.createObjectURL(source) : source;
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Não foi possível ler esta imagem. Tente outra.'));
      img.src = url;
    });
    const w0 = image.naturalWidth || image.width;
    const h0 = image.naturalHeight || image.height;
    if (!w0 || !h0) throw new Error('Não foi possível ler esta imagem. Tente outra.');
    for (const scale of [1, 0.75, 0.5, 0.35]) {
      const ratio = Math.min(1, (maxW * scale) / w0, (maxH * scale) / h0);
      const w = Math.max(1, Math.round(w0 * ratio));
      const h = Math.max(1, Math.round(h0 * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, w, h);
      const png = canvas.toDataURL('image/png');
      if (png.length <= maxChars) return png;
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      const jpeg = canvas.toDataURL('image/jpeg', 0.88);
      if (jpeg.length <= maxChars) return jpeg;
    }
    throw new Error('Não conseguimos reduzir esta imagem o suficiente. Tente uma mais simples.');
  } finally {
    if (source instanceof File) URL.revokeObjectURL(url);
  }
}
