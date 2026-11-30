import { Alert, Button, Center, Group, Loader, Text } from '@mantine/core';
import { IconLink } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Meeting } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { GuestLinkModal } from './MeetListPage';
import { useActiveCall, useCallControls } from '../chat/activeCall';
import { CallScreen, END_MESSAGES } from './CallView';
import { PreJoin } from './PreJoin';
import type { LocalMedia } from './useCall';

/** Sala (#/o/:orgKey/reunioes/:meetingId): prévia e chamada (minimizável: a conexão vive acima das telas). */
export function MeetRoomPage() {
  const { meetingId = '' } = useParams();
  const session = useSession();
  const { token } = session;
  const { org } = useOrg();
  const navigate = useNavigate();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const back = `/o/${org.key}/reunioes`;
  const screenPath = `${back}/${meetingId}`;
  // A reunião vive acima das telas (apps/chat/activeCall): minimizar e usar outros apps não derruba.
  const active = useActiveCall()!;
  const controls = useCallControls();
  const callId = `meet:${meetingId}`;
  const inThisCall = active.current?.callId === callId;
  const ended = active.lastEnd?.callId === callId ? active.lastEnd.reason : null;
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  async function enter(media: LocalMedia) {
    if (!meeting) return;
    setJoining(true);
    setJoinError(null);
    try {
      const join = await api.joinMeeting(token, meeting.id);
      active.start({
        callId,
        conversationId: '',
        title: meeting.name,
        screenPath,
        homePath: back,
        join,
        media,
        actions: {
          admit: (key, accept) => api.admitMeetingGuest(token, join.meetingId, key, accept),
          remove: (identity) => api.removeMeetingParticipant(token, join.meetingId, identity),
        },
      });
    } catch (err) {
      media.audio?.stop();
      media.video?.stop();
      setJoinError(errorMessage(err));
      setAttempt((n) => n + 1);
    } finally {
      setJoining(false);
    }
  }

  useEffect(() => {
    api.listMeetings(token, org.id).then(
      (list) => {
        const found = list.meetings.find((m) => m.id === meetingId);
        if (found) setMeeting(found);
        else setError('Reunião não encontrada.');
      },
      (err) => setError(errorMessage(err)),
    );
  }, [token, org.id, meetingId]);

  return (
    <GridPage left={<HeaderTitle back={{ to: back, label: 'Reuniões' }} icon={<AppIcon app="reunioes" size={28} />} title={meeting?.name ?? 'Reunião'} />}>
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !meeting ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : (
        <>
          {inThisCall && controls ? (
            <CallScreen
              call={controls}
              join={active.current!.join}
              media={active.current!.media}
              actions={active.current!.actions ?? null}
              onEnd={active.end}
              onMinimize={() => {
                active.openPip();
                navigate(back);
              }}
            />
          ) : (
            <>
              {ended && (
                <Alert color={ended === 'left' ? 'gray' : 'orange'} variant="light" mb="md">
                  {END_MESSAGES[ended]}
                </Alert>
              )}
              {active.current && !inThisCall && (
                <Alert color="yellow" variant="light" mb="md">
                  Você está em outra chamada ({active.current.title}). Entrar aqui sai de lá.
                </Alert>
              )}
              <PreJoin
                key={attempt}
                title={meeting.name}
                subtitle={`Você entra como ${session.user.name}. Pode minimizar e usar os outros apps: a reunião continua.`}
                name={session.user.name}
                joining={joining}
                error={joinError}
                extra={
                  meeting.canManage || meeting.code ? (
                    <Group gap="xs" wrap="nowrap">
                      <IconLink size={18} style={{ flex: 'none' }} />
                      <Text size="sm" style={{ flex: 1 }}>
                        {meeting.code ? (meeting.waitingRoom ? 'Link de convidados ligado, com sala de espera.' : 'Link de convidados ligado (entram direto).') : 'Sem link para convidados de fora.'}
                      </Text>
                      {meeting.canManage && (
                        <Button size="sm" variant="subtle" onClick={() => setLinkOpen(true)}>
                          {meeting.code ? 'Ajustar' : 'Ligar'}
                        </Button>
                      )}
                    </Group>
                  ) : null
                }
                onJoin={(media) => void enter(media)}
              />
            </>
          )}
          {linkOpen && <GuestLinkModal meeting={meeting} onClose={() => setLinkOpen(false)} onChange={setMeeting} />}
        </>
      )}
    </GridPage>
  );
}
