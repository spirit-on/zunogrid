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
import { MeetingSession } from './MeetingSession';

/** Sala (#/o/:orgKey/reunioes/:meetingId): prévia e chamada. */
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
          <MeetingSession
            title={meeting.name}
            subtitle={`Você entra como ${session.user.name}.`}
            name={session.user.name}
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
            getJoin={() => api.joinMeeting(token, meeting.id)}
            actions={(join) => ({
              admit: (key, accept) => api.admitMeetingGuest(token, join.meetingId, key, accept),
              remove: (identity) => api.removeMeetingParticipant(token, join.meetingId, identity),
            })}
            onExit={() => navigate(back)}
            exitLabel="Voltar às salas"
          />
          {linkOpen && <GuestLinkModal meeting={meeting} onClose={() => setLinkOpen(false)} onChange={setMeeting} />}
        </>
      )}
    </GridPage>
  );
}
