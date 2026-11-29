import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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

/**
 * Wasm do MediaPipe (fundo das Reuniões) servido pelo próprio Zunogrid em `/mediapipe/wasm/`, sem CDN de terceiros.
 * Vem do pacote `@mediapipe/tasks-vision` (dependência do `@livekit/track-processors`), na versão exata que ele pede:
 * no dev é lido do node_modules; no build vai para o dist (não fica no git: são ~19 MB).
 */
function mediapipeWasm(): Plugin {
  const dir = () => {
    const processors = dirname(createRequire(import.meta.url).resolve('@livekit/track-processors'));
    return join(dirname(createRequire(processors + '/').resolve('@mediapipe/tasks-vision')), 'wasm');
  };
  return {
    name: 'zunogrid:mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe/wasm/', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
        if (!/^[\w.-]+$/.test(name)) return next();
        try {
          const body = readFileSync(join(dir(), name));
          res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
          res.end(body);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const name of readdirSync(dir())) this.emitFile({ type: 'asset', fileName: `mediapipe/wasm/${name}`, source: readFileSync(join(dir(), name)) });
    },
  };
}

// dist/web: o site do Firebase Hosting (firebase.json).
export default defineConfig({
  plugins: [react(), inlineFavicon(), mediapipeWasm()],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
