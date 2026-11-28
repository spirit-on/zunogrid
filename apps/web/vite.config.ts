import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const brand = (file: string) => fileURLToPath(new URL(`../../brand/zunogrid/${file}`, import.meta.url));
const pngDataUri = (file: string) => `data:image/png;base64,${readFileSync(brand(file)).toString('base64')}`;

/**
 * Embute o isotipo de brand/zunogrid/ como favicon (data URIs) no <head>: SVG para os navegadores atuais, PNG 32px
 * para os que não aceitam SVG (Safari antigo) e PNG 180px para "adicionar à tela inicial" no celular.
 * Lido a cada requisição no dev, então trocar os arquivos da marca já vale (o navegador pode segurar o ícone antigo).
 */
function inlineFavicon(): Plugin {
  return {
    name: 'zunogrid:inline-favicon',
    transformIndexHtml() {
      const svg = readFileSync(brand('isotipo.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
      return [
        { tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: `data:image/svg+xml,${encodeURIComponent(svg)}` }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'alternate icon', type: 'image/png', sizes: '32x32', href: pngDataUri('isotipo-32.png') }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: pngDataUri('isotipo-180.png') }, injectTo: 'head' },
      ];
    },
  };
}

// dist/web: o site do Firebase Hosting (firebase.json).
export default defineConfig({
  plugins: [react(), inlineFavicon()],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
