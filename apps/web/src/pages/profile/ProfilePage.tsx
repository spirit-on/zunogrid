import { Alert, Avatar, Button, Card, FileButton, Group, Stack, Text, Textarea, TextInput, Title, Autocomplete } from '@mantine/core';
import { IconMicrophone, IconPlayerPlay, IconPlayerStop, IconTrash, IconUpload } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { PROFILE_LIMITS, PRONOUN_SUGGESTIONS, type UserProfile } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useAuth, useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { playAudio, recordPronunciation } from '../../components/profile/pronunciation';
import { initials } from '../../components/UserMenu';
import { prepareLogo } from '../../entities/logo';
import { setAvatar } from '../../lib/avatars';

/** `#/perfil`: o próprio perfil público (nome, foto, pronome, bio e a pronúncia do nome). */
export function ProfilePage() {
  const session = useSession();
  const { signIn } = useAuth();
  const { token, user } = session;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [name, setName] = useState(user.name);
  const [pronouns, setPronouns] = useState('');
  const [bio, setBio] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [recording, setRecording] = useState(false);
  const [audio, setAudio] = useState<string | null>(null);
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => {
    api.getMyProfile(token).then((p) => {
      setProfile(p);
      setName(p.name);
      setPronouns(p.pronouns);
      setBio(p.bio);
      setPhoto(p.photo);
      setAvatar(p.email, p.photo);
    }, (e) => setError(errorMessage(e)));
  }, [token]);

  const pickPhoto = async (file: File | null) => {
    if (!file) return;
    try {
      setPhoto(await prepareLogo(file));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const p = await api.saveMyProfile(token, { name, pronouns, bio, photo });
      setProfile(p);
      setAvatar(p.email, p.photo);
      if (p.name !== user.name) signIn({ ...session, user: { ...user, name: p.name } });
      setNotice('Perfil salvo.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const record = async () => {
    setError(null);
    setRecording(true);
    try {
      const url = await recordPronunciation((stop) => (stopRef.current = stop));
      setAudio(url);
      await api.setMyPronunciation(token, url);
      setProfile((p) => (p ? { ...p, hasPronunciation: true } : p));
      setNotice('Pronúncia gravada.');
    } catch (e) {
      setError(e instanceof DOMException ? 'Não conseguimos usar o microfone. Libere o acesso no navegador.' : errorMessage(e));
    } finally {
      setRecording(false);
    }
  };

  const listen = async () => {
    const url = audio ?? (profile ? await api.getPronunciation(token, '', profile.email).catch(() => null) : null);
    if (url) playAudio(url);
  };

  const removeAudio = async () => {
    await api.setMyPronunciation(token, null).catch((e) => setError(errorMessage(e)));
    setAudio(null);
    setProfile((p) => (p ? { ...p, hasPronunciation: false } : p));
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: '/organizacoes', label: 'Organizações' }} icon={<Logo height={24} />} title="Meu perfil" />}>
      <Stack gap="lg">
        <div>
          <Title order={2} size="h3">
            Meu perfil
          </Title>
          <Text c="dimmed" size="sm">
            O que as pessoas das suas organizações veem de você.
          </Text>
        </div>
        {error && (
          <Alert color="red" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {notice && (
          <Alert color="green" withCloseButton onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
          <Stack gap="md">
            <Group gap="md" wrap="wrap">
              <Avatar src={photo} size={96} radius="xl" color="brand">
                {initials(name || user.email)}
              </Avatar>
              <Stack gap={6}>
                <FileButton onChange={pickPhoto} accept="image/png,image/jpeg,image/webp">
                  {(props) => (
                    <Button {...props} variant="light" leftSection={<IconUpload size={16} />}>
                      Trocar foto
                    </Button>
                  )}
                </FileButton>
                {photo && (
                  <Button variant="subtle" color="red" onClick={() => setPhoto(null)} leftSection={<IconTrash size={16} />}>
                    Tirar foto
                  </Button>
                )}
              </Stack>
            </Group>
            <TextInput label="Nome público" description="Como você aparece em todo o Zunogrid." value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={PROFILE_LIMITS.name} required />
            <Autocomplete label="Pronome" placeholder="ex.: ela/dela" data={[...PRONOUN_SUGGESTIONS]} value={pronouns} onChange={setPronouns} maxLength={PROFILE_LIMITS.pronouns} />
            <Textarea label="Bio" placeholder="Um pouco sobre você" autosize minRows={3} value={bio} onChange={(e) => setBio(e.currentTarget.value)} maxLength={PROFILE_LIMITS.bio} description={`${bio.length}/${PROFILE_LIMITS.bio}`} />
            <Text size="sm" c="dimmed">
              E-mail de login: {user.email}
            </Text>
            <Group justify="flex-end">
              <Button onClick={save} loading={saving} disabled={!profile}>
                Salvar
              </Button>
            </Group>
          </Stack>
        </Card>
        <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
          <Stack gap="sm">
            <Title order={3} size="h4">
              Como se fala o seu nome
            </Title>
            <Text size="sm" c="dimmed">
              Grave seu nome em até {PROFILE_LIMITS.pronunciationSeconds} segundos. Quem abrir o seu perfil pode ouvir.
            </Text>
            <Group gap="sm">
              {recording ? (
                <Button color="red" leftSection={<IconPlayerStop size={16} />} onClick={() => stopRef.current()}>
                  Parar
                </Button>
              ) : (
                <Button variant="light" leftSection={<IconMicrophone size={16} />} onClick={record}>
                  {profile?.hasPronunciation ? 'Gravar de novo' : 'Gravar'}
                </Button>
              )}
              {profile?.hasPronunciation && !recording && (
                <>
                  <Button variant="subtle" leftSection={<IconPlayerPlay size={16} />} onClick={listen}>
                    Ouvir
                  </Button>
                  <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={removeAudio}>
                    Apagar
                  </Button>
                </>
              )}
            </Group>
          </Stack>
        </Card>
      </Stack>
    </GridPage>
  );
}
