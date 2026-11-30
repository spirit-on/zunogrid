import { orgRepository } from './repository';

/**
 * Perfis de acesso (cargos) de cada org: `padrao` (ADMIN | EDITOR | LEITOR | NENHUM) e `apps` (JSON
 * `{app: papel}`, mesmos valores). O vínculo do membro aponta o perfil em `membros_organizacao.perfil_id`.
 */
export const accessProfiles = orgRepository('perfis_acesso', ['id', 'org_id', 'nome', 'descricao', 'padrao', 'apps', 'criado_em', 'atualizado_em'] as const);
export type AccessProfileRow = NonNullable<Awaited<ReturnType<typeof accessProfiles.byId>>>;
