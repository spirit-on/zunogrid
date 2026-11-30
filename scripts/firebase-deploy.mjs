/*
 * `firebase deploy` só por IPv4 e com novas tentativas. O upload do Hosting manda centenas de arquivos em paralelo e,
 * numa rede com IPv6 quebrado (o WSL, por exemplo), um pedido que falha 6 vezes derruba o deploy inteiro. Cada nova
 * tentativa só reenvia o que ainda falta (o Hosting reconhece os arquivos já enviados pelo hash).
 * Uso: node scripts/firebase-deploy.mjs [alvos=hosting:app] [tentativas=5] (os scripts deploy* do package.json usam).
 */
import { spawnSync } from 'node:child_process';

const only = process.argv[2] || 'hosting:app';
const attempts = Number(process.argv[3]) || 5;
// Redes com IPv6 quebrado (comum no WSL): o Node às vezes tenta o endereço IPv6 do Google e o envio cai. Só IPv4.
const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --dns-result-order=ipv4first --no-network-family-autoselection`.trim() };
for (let i = 1; i <= attempts; i++) {
  console.log(`\n▶ firebase deploy --only ${only}: tentativa ${i} de ${attempts}`);
  const run = spawnSync('pnpm', ['exec', 'firebase', 'deploy', '--only', only, '--non-interactive'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (run.status === 0) process.exit(0);
  if (i < attempts) {
    const wait = 5 * i;
    console.log(`\n⚠ O upload falhou (rede). Tentando de novo em ${wait} s; só sobe o que faltou.`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}
console.error(`\n✖ O deploy (${only}) falhou ${attempts} vezes. Tente de novo mais tarde, ou deixe o GitHub Actions publicar (workflow Deploy).`);
process.exit(1);
