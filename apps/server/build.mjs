/**
 * Build do servidor:
 * - dist/functions/: o código das Cloud Functions (index.js) + package.json com as dependências (o deploy instala).
 * - .test-build/server.mjs: o mesmo código, sem a entrada das Functions, para os testes (com a plataforma em memória).
 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8'));
const external = ['firebase-admin', 'firebase-functions'];
const common = { bundle: true, platform: 'node', target: 'node22', charset: 'utf8', logLevel: 'info', external: external.flatMap((e) => [e, `${e}/*`]) };

const outDir = resolve(here, '../../dist/functions');
mkdirSync(outDir, { recursive: true });
await build({ ...common, entryPoints: [resolve(here, 'src/functions.ts')], outfile: resolve(outDir, 'index.js'), format: 'cjs' });
writeFileSync(
  resolve(outDir, 'package.json'),
  JSON.stringify(
    {
      name: 'zunogrid-functions',
      private: true,
      main: 'index.js',
      engines: { node: '22' },
      dependencies: Object.fromEntries(external.map((e) => [e, pkg.dependencies[e]])),
    },
    null,
    2,
  ) + '\n',
);

// Parâmetros das Functions (APP_URL, OWNER_EMAILS...): apps/server/.env.<projeto>, fora do git; o deploy lê de
// dist/functions, que é apagado a cada build.
for (const file of readdirSync(here).filter((f) => /^\.env(\.(?!example$).+)?$/.test(f))) copyFileSync(resolve(here, file), resolve(outDir, file));

await build({
  ...common,
  entryPoints: { server: resolve(here, 'test/entry.ts') },
  outdir: resolve(here, '.test-build'),
  format: 'esm',
  outExtension: { '.js': '.mjs' },
});
