/*
 * Põe os instaladores de dist/ no site: apps/web/public/downloads/ (fora do git), com os latest*.yml do atualizador e o
 * manifest.json que a página #/app lê. Rode depois do `dist` em cada sistema (os arquivos se somam) e faça o
 * `pnpm run deploy:web` (o build copia a pasta public para o site).
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = new URL('..', import.meta.url).pathname;
const dist = join(here, 'dist');
const target = join(here, '..', 'web', 'public', 'downloads');
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
mkdirSync(target, { recursive: true });

const KINDS = { windows: /\.exe$/, mac: /-mac\.dmg$/, linuxAppImage: /\.AppImage$/, linuxDeb: /\.deb$/ };
const manifestPath = join(target, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { version, files: {} };
if (manifest.version !== version) manifest.files = {};
manifest.version = version;

let copied = 0;
for (const name of existsSync(dist) ? readdirSync(dist) : []) {
  if (!/\.(exe|dmg|zip|AppImage|deb|yml|blockmap)$/.test(name) || name === 'builder-debug.yml' || name === 'builder-effective-config.yaml') continue;
  copyFileSync(join(dist, name), join(target, name));
  copied++;
  for (const [kind, re] of Object.entries(KINDS)) if (re.test(name)) manifest.files[kind] = name;
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(copied ? `${copied} arquivo(s) em ${target} (versão ${version}).` : 'Nada em dist/: rode o "dist" antes.');
