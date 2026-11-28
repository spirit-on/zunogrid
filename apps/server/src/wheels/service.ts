import { DEFAULT_WHEEL_DURATION, type AuthSession, type Wheel, type WheelEntry, type WheelInput, type WheelList, type WheelResult } from '@smarthub/shared';
import { userNames, wheels, type WheelRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { activeMemberNames, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

const NOT_FOUND = 'Roleta não encontrada.';
const now = () => new Date().toISOString();

function parseJson<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

type Access = AppAccess & { email: string };

async function access(session: AuthSession, orgId: string): Promise<Access> {
  return { ...await requireOrgApp(session, orgId, 'roleta'), email: session.user.email.toLowerCase() };
}

/** Acha a roleta e confere o acesso ("não é seu" = "não existe"). */
async function requireWheel(session: AuthSession, id: string): Promise<{ row: WheelRow; access: Access }> {
  const row = await wheels.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  try {
    return { row, access: await access(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
}

/** Administrador do app, ou quem criou (sendo pelo menos Editor). */
const canDelete = (row: WheelRow, who: Access) => who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && row.data.criado_por.toLowerCase() === who.email);

const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

function toWheel(row: WheelRow, who: Access, names: Map<string, string>): Wheel {
  const d = row.data;
  const options = parseJson<{ removeWinner?: boolean; duration?: number }>(d.opcoes, {});
  return {
    id: d.id,
    organizationId: d.org_id,
    name: d.nome,
    entries: parseJson<WheelEntry[]>(d.itens, []),
    removeWinner: options.removeWinner === true,
    duration: typeof options.duration === 'number' ? options.duration : DEFAULT_WHEEL_DURATION,
    history: parseJson<WheelResult[]>(d.historico, []),
    createdBy: d.criado_por,
    createdByName: nameOf(names, d.criado_por),
    canDelete: canDelete(row, who),
    updatedAt: d.atualizado_em,
    updatedByName: d.atualizado_por ? nameOf(names, d.atualizado_por) : '',
  };
}

export async function listWheels(session: AuthSession, orgId: string): Promise<WheelList> {
  const who = await access(session, orgId);
  const names = await userNames();
  const members = [...(await activeMemberNames(orgId)).values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return {
    wheels: (await wheels.list(orgId))
      .sort((a, b) => b.data.atualizado_em.localeCompare(a.data.atualizado_em))
      .map((row) => toWheel(row, who, names)),
    members,
  };
}

export async function saveWheel(session: AuthSession, orgId: string, id: string | null, input: WheelInput): Promise<Wheel> {
  const who = await access(session, orgId);
  requireAppRole(who, 'EDITOR'); // Leitor gira na tela, mas não grava nomes nem resultados
  const columns = {
    nome: input.name,
    itens: JSON.stringify(input.entries),
    opcoes: JSON.stringify({ removeWinner: input.removeWinner, duration: input.duration }),
    historico: JSON.stringify(input.history),
    atualizado_em: now(),
    atualizado_por: session.user.email,
  };
  if (id) {
    const row = await wheels.byId(id);
    if (!row || row.data.org_id !== orgId) throw new PublicError(NOT_FOUND);
    await wheels.update(row, columns);
    return toWheel(row, who, await userNames());
  }
  const row = await wheels.insert({ id: uuid(), org_id: orgId, criado_em: now(), criado_por: session.user.email, ...columns });
  return toWheel(row, who, await userNames());
}

export async function deleteWheel(session: AuthSession, id: string): Promise<void> {
  const { row, access: who } = await requireWheel(session, id);
  requireAppRole(who, 'EDITOR');
  if (!canDelete(row, who)) throw new PublicError('Só quem criou a roleta (ou administradores deste app) pode excluí-la.');
  await wheels.remove([row]);
}
