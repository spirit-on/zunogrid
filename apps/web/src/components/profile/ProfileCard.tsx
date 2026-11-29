import { ActionIcon, Badge, Group, Loader, Modal, Stack, Text, Tooltip } from '@mantine/core';
import { IconVolume } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import type { UserProfile } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { UserAvatar } from '../UserAvatar';
import { playAudio } from './pronunciation';

/** Botão que toca a pronúncia do nome (busca o áudio só ao tocar). */
export function PronunciationButton({ orgId, email, name }: { orgId: string; email: string; name: string }) {
  const { token } = useSession();
  const [busy, setBusy] = useState(false);
  const play = async () => {
    setBusy(true);
    try {
      const url = await api.getPronunciation(token, orgId, email);
      if (url) playAudio(url);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Tooltip label={`Ouvir como se fala ${name}`}>
      <ActionIcon variant="subtle" onClick={play} loading={busy} aria-label={`Ouvir como se fala ${name}`} className="touch-target">
        <IconVolume size={18} />
      </ActionIcon>
    </Tooltip>
  );
}

/** Perfil público de alguém da org (foto, nome, pronome, bio, pronúncia), num modal. */
export function ProfileCard({ orgId, email, onClose, children }: { orgId: string; email: string | null; onClose: () => void; children?: React.ReactNode }) {
  const { token } = useSession();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setProfile(null);
    setError(null);
    if (email) api.getUserProfile(token, orgId, email).then(setProfile, (e) => setError(errorMessage(e)));
  }, [token, orgId, email]);
  return (
    <Modal opened={!!email} onClose={onClose} radius="sm" title="Perfil" centered>
      {error ? (
        <Text c="red">{error}</Text>
      ) : !profile ? (
        <Loader size="sm" />
      ) : (
        <Stack align="center" ta="center" gap="xs">
          <UserAvatar email={profile.email} name={profile.name} size={96} />
          <Group gap={4} justify="center">
            <Text fw={600} size="lg">
              {profile.name}
            </Text>
            {profile.hasPronunciation && <PronunciationButton orgId={orgId} email={profile.email} name={profile.name} />}
          </Group>
          {profile.pronouns && <Badge variant="light">{profile.pronouns}</Badge>}
          <Text size="sm" c="dimmed">
            {profile.email}
          </Text>
          {profile.bio && (
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {profile.bio}
            </Text>
          )}
          {children}
        </Stack>
      )}
    </Modal>
  );
}
