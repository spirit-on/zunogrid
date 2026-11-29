import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';
const PHOTO = 'data:image/webp;base64,UklGRg==';
const AUDIO = 'data:audio/webm;codecs=opus;base64,GkXfow==';

describe('perfil', () => {
  test('cada um edita o próprio; nome vale na sessão; só quem é da org vê', async () => {
    const { env, tokens } = await loggedIn([
      { email: OWNER, nome: 'Dona', papel: 'OWNER' },
      { email: ANA, nome: 'Ana' },
      { email: OUTSIDER, nome: 'Fora' },
    ]);
    const org = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'VIEWER', apps: {} });

    await assert.rejects(() => env.gs.saveMyProfile(tokens[ANA], { name: 'A', pronouns: '', bio: '', photo: null }), /nome/);
    await assert.rejects(() => env.gs.saveMyProfile(tokens[ANA], { name: 'Ana Souza', pronouns: '', bio: '', photo: 'data:text/html;base64,AA==' }), /Foto/);
    const saved = await env.gs.saveMyProfile(tokens[ANA], { name: 'Ana Souza', pronouns: 'ela/dela', bio: 'Vendas', photo: PHOTO });
    assert.equal(saved.name, 'Ana Souza');
    assert.equal((await env.gs.getSession(tokens[ANA])).user.name, 'Ana Souza');

    await assert.rejects(() => env.gs.setMyPronunciation(tokens[ANA], 'data:audio/x;base64,AA=='), /Gravação/);
    await env.gs.setMyPronunciation(tokens[ANA], AUDIO);
    const seen = await env.gs.getUserProfile(tokens[OWNER], org.id, ANA);
    assert.equal(seen.pronouns, 'ela/dela');
    assert.equal(seen.hasPronunciation, true);
    assert.equal(await env.gs.getPronunciation(tokens[OWNER], org.id, ANA), AUDIO);
    assert.equal(await env.gs.getPronunciation(tokens[ANA], '', ANA), AUDIO, 'o próprio sem org');
    assert.deepEqual(await env.gs.getOrgAvatars(tokens[OWNER], org.id), { [ANA]: PHOTO });

    await assert.rejects(() => env.gs.getUserProfile(tokens[OUTSIDER], org.id, ANA), /não encontrada/);
    await assert.rejects(() => env.gs.getUserProfile(tokens[ANA], org.id, OUTSIDER), /não encontrada/);

    await env.gs.setMyPronunciation(tokens[ANA], null);
    assert.equal((await env.gs.getMyProfile(tokens[ANA])).hasPronunciation, false);
  });
});
