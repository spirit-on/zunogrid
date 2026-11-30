/**
 * Ambiente de teste: o bundle real do servidor (.test-build/server.mjs, gerado pelo build.mjs) com a plataforma em
 * memória (src/platform/memory.ts) no lugar do Firebase.
 *
 * - `env.gs.<função>(token, ...args)` chama a função como a Cloud Function chamaria. O "token" dos testes é
 *   `tok:<email>` (o que o Firebase Auth daria depois do login); sem ele, a chamada é anônima.
 * - Cada operação no banco em memória espera um ciclo antes de valer: uma gravação sem `await` no servidor ainda
 *   estaria pendente quando a função terminasse, e o teste falha ("operação sem await").
 * - `env.state.clockOffset` adianta o relógio (Date) do processo.
 */
import { handlers, memoryPlatform, runCall } from '../.test-build/server.mjs';

const RealDate = globalThis.Date;
const clock = { offset: 0 };
class ShiftedDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + clock.offset);
  }
  static now() {
    return RealDate.now() + clock.offset;
  }
}
globalThis.Date = ShiftedDate;

const tick = () => new Promise((resolve) => setImmediate(resolve));

export function createEnv(config = {}) {
  const mem = memoryPlatform({ APP_URL: 'https://zunogrid.test', ...config });
  let pending = 0;
  for (const target of [mem.platform.store, mem.platform.files, mem.platform.mailer, mem.platform.auth]) {
    for (const key of Object.keys(target)) {
      const fn = target[key];
      target[key] = async (...args) => {
        pending++;
        try {
          await tick();
          return await fn(...args);
        } finally {
          pending--;
        }
      };
    }
  }

  const call = async (name, args) => {
    const fn = handlers[name];
    if (!fn) throw new Error(`Função ${name} não existe.`);
    // Token dos testes: `tok:<email>` ou `tok:<email>|<auth_time em segundos>`.
    const [token, authTime] = typeof args[0] === 'string' && args[0].startsWith('tok:') ? args[0].slice(4).split('|') : [null];
    let result;
    try {
      result = await runCall(mem.platform, token, () => fn(...args), authTime ? Number(authTime) : undefined, state.ip);
    } catch (error) {
      // O front recebe só a mensagem (como Error), igual à Cloud Function.
      throw error?.name === 'PublicError' ? new Error(error.message) : error;
    }
    // Conferido na hora: uma operação sem await ainda estaria esperando o ciclo dela.
    if (pending) throw new Error(`operação sem await em ${name} (${pending} pendente(s))`);
    return JSON.parse(JSON.stringify(result ?? null));
  };

  const gs = new Proxy({}, { get: (_, name) => (...args) => call(String(name), args) });
  const records = (collection) => [...(mem.collections.get(collection)?.values() ?? [])].map((d) => ({ ...d }));

  const state = {
    /** IP de quem chama (X-Forwarded-For), para os limites por IP. */
    ip: undefined,
    get clockOffset() {
      return clock.offset;
    },
    set clockOffset(value) {
      clock.offset = value;
    },
    outbox: mem.outbox,
    cache: { clear: () => mem.collections.get('_temporarios')?.clear() },
    files: mem.blobs,
    authUsers: mem.users,
    live: mem.live,
    pub: mem.pub,
    pushes: mem.pushes,
    gonePush: mem.gonePush,
    meet: mem.meetState,
    http: mem.httpState,
  };
  return { gs, mem, state, records, sheet: (name) => ({ records: () => records(name) }) };
}

/** Cadastra usuários direto na coleção (como a tela Usuários faria). */
export function setup(users = [{ email: 'Ana.Souza@Exemplo.com', nome: 'Ana Souza', ativo: 'SIM' }]) {
  clock.offset = 0;
  const env = createEnv();
  const coll = new Map();
  env.mem.collections.set('usuarios', coll);
  for (const u of users) {
    const email = u.email.toLowerCase();
    coll.set(email, { email, nome: u.nome ?? '', ativo: u.ativo ?? 'SIM', papel: u.papel ?? '', criado_em: '', criado_por: '', atualizado_em: '', ultimo_login_em: '', senha_definida: '' });
  }
  return env;
}

/** Pede o código e devolve o que chegou por e-mail. */
export async function requestCode(env, email) {
  const before = env.state.outbox.length;
  await env.gs.requestPasswordReset({ email });
  const mail = env.state.outbox[before];
  return mail && /(\d{6}) é o seu código/.exec(mail.subject)[1];
}

export async function definePassword(env, email, password) {
  const code = await requestCode(env, email);
  await env.gs.resetPassword({ email, code, newPassword: password });
  env.state.cache.clear(); // zera cooldowns entre etapas do teste
}

/** Cadastra os usuários e devolve { env, tokens: { email: token } } (token = sessão do Firebase Auth). */
export async function loggedIn(users) {
  const env = setup(users);
  const tokens = {};
  for (const u of users) tokens[u.email.toLowerCase()] = `tok:${u.email.toLowerCase()}`;
  return { env, tokens };
}

/** Altera um campo do cadastro de usuário, como a tela Usuários faria. */
export function setUserField(env, email, field, value) {
  const doc = env.mem.collections.get('usuarios').get(email.toLowerCase());
  doc[field] = value;
}

/** Apps prontos do catálogo (org nova nasce sem nenhum instalado). */
export const READY_APPS = ['projetos', 'contatos', 'crm', 'formularios', 'documentos', 'conversas', 'reunioes', 'okrs', 'rh', 'desempenho', 'agenda', 'flow', 'roleta', 'retro', 'poker', 'quiz'];

/** Instala os apps prontos na org (como o admin faria na loja) e devolve a org atualizada. */
export async function withApps(env, token, org, apps = READY_APPS) {
  return env.gs.setOrgApps(token, org.id, apps);
}

/** Roda uma rodada da limpeza agendada (orgs/purge.ts), como a Function `purgeApps` faria. */
export async function purge(env, options = {}) {
  const { runPurge } = await import('../.test-build/server.mjs');
  return runCall(env.mem.platform, null, () => runPurge(options));
}
