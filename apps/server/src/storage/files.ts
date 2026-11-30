import { APP_IDS } from '@smarthub/shared';
import { uuid } from '../lib/ids';
import { platform } from '../platform/context';

/**
 * Arquivos (anexos) no Cloud Storage. Caminho: anexos/<org>/<app>/<registro>/<uuid>-<nome>. As regras do Storage não
 * deixam o navegador ler nem gravar: tudo passa pelo servidor, que confere o acesso.
 */
export async function saveFile(path: string[], name: string, mimeType: string, base64: string): Promise<{ id: string; size: number }> {
  const bytes = Buffer.from(base64, 'base64');
  const safe = name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const id = ['anexos', ...path, `${uuid()}-${safe}`].join('/');
  await platform().files.save(id, bytes, mimeType || 'application/octet-stream');
  return { id, size: bytes.length };
}

export async function readFile(id: string): Promise<{ data: string }> {
  return { data: Buffer.from(await platform().files.read(id)).toString('base64') };
}

/** Apaga o arquivo. Arquivo que já sumiu não é erro. */
export async function trashFile(id: string): Promise<void> {
  try {
    await platform().files.remove(id);
  } catch (error) {
    console.warn('[storage] não deu para apagar', id, error);
  }
}

/** Apaga todos os arquivos de um app numa org (`anexos/<org>/<app>/`), inclusive os órfãos. */
/**
 * Todos os arquivos de uma org (exclusão da org): a pasta de cada app (`anexos/<org>/<app>/`). Não apaga a pasta da
 * org de uma vez: o removePrefix só aceita até o nível do app (trava contra apagar demais por engano).
 */
export async function trashOrgFiles(orgId: string): Promise<void> {
  if (!orgId) throw new Error('Org é obrigatória.');
  for (const app of APP_IDS) await platform().files.removePrefix(`anexos/${orgId}/${app}/`);
}

export async function trashAppFiles(orgId: string, owner: string): Promise<void> {
  if (!orgId || !owner) throw new Error('Org e app são obrigatórios.');
  await platform().files.removePrefix(`anexos/${orgId}/${owner}/`);
}
