import { WHEEL_LIMITS, type ServerApi, type Wheel, type WheelInput } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Roleta no servidor falso do `pnpm dev`. */
const KEY = 'smarthub.mock.wheels';

type StoredWheel = WheelInput & { id: string; organizationId: string; createdBy: string; updatedAt: string; updatedBy: string };

export function createWheelsMock(ctx: MockContext): Pick<ServerApi, 'listWheels' | 'saveWheel' | 'deleteWheel'> {
  const all = () => ctx.load<StoredWheel[]>(KEY, []);

  function requireApp(token: string, orgId: string) {
    const access = ctx.requireOrg(token, orgId);
    if (!access.org.apps.includes('roleta')) throw new Error('O app Roleta não está instalado nesta organização.');
    return access;
  }

  function toWheel(w: StoredWheel, email: string, canManage: boolean): Wheel {
    const { updatedBy, ...rest } = w;
    return {
      ...rest,
      createdByName: ctx.nameFromEmail(w.createdBy),
      canDelete: canManage || w.createdBy === email,
      updatedByName: updatedBy ? ctx.nameFromEmail(updatedBy) : '',
    };
  }

  function clean(input: WheelInput): WheelInput {
    const name = input.name.replace(/\s+/g, ' ').trim();
    if (!name) throw new Error('Dê um nome à roleta.');
    if (input.entries.length > WHEEL_LIMITS.entries) throw new Error(`A roleta pode ter no máximo ${WHEEL_LIMITS.entries} nomes.`);
    return {
      ...input,
      name: name.slice(0, WHEEL_LIMITS.name),
      entries: input.entries
        .map((e) => ({ ...e, label: e.label.replace(/\s+/g, ' ').trim().slice(0, WHEEL_LIMITS.label) }))
        .filter((e) => e.label),
      history: input.history.slice(0, WHEEL_LIMITS.history),
    };
  }

  return {
    listWheels(token, orgId) {
      const { session, org } = requireApp(token, orgId);
      return {
        wheels: all()
          .filter((w) => w.organizationId === orgId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((w) => toWheel(w, session.user.email, org.canManage)),
        members: ctx
          .memberEmails(orgId)
          .map(ctx.nameFromEmail)
          .sort((a, b) => a.localeCompare(b, 'pt-BR')),
      };
    },
    saveWheel(token, orgId, wheelId, input) {
      const { session, org } = requireApp(token, orgId);
      const list = all();
      const before = list.find((w) => w.id === wheelId && w.organizationId === orgId);
      if (wheelId && !before) throw new Error('Roleta não encontrada.');
      const saved: StoredWheel = {
        ...(before ?? { id: crypto.randomUUID(), organizationId: orgId, createdBy: session.user.email }),
        ...clean(input),
        updatedAt: new Date().toISOString(),
        updatedBy: session.user.email,
      };
      ctx.save(KEY, before ? list.map((w) => (w.id === saved.id ? saved : w)) : [...list, saved]);
      return toWheel(saved, session.user.email, org.canManage);
    },
    deleteWheel(token, wheelId) {
      const wheel = all().find((w) => w.id === wheelId);
      if (!wheel) throw new Error('Roleta não encontrada.');
      const { session, org } = requireApp(token, wheel.organizationId);
      if (!org.canManage && wheel.createdBy !== session.user.email) {
        throw new Error('Só quem criou a roleta (ou quem gerencia a organização) pode excluí-la.');
      }
      ctx.save(
        KEY,
        all().filter((w) => w.id !== wheelId),
      );
    },
  };
}
