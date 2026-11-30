import { ActionIcon, Alert, Box, Group, ScrollArea, Text, Tooltip } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { CallScreen } from '../meet/CallView';
import { PreJoin } from '../meet/PreJoin';
import type { LocalMedia } from '../meet/useCall';
import { useActiveCall, useCallControls } from './activeCall';
import { useChat } from './useChat';
import classes from './chat.module.css';

/**
 * Chamada da conversa (#/o/:orgKey/conversas/:id/chamada). A conexão vive acima das telas (`activeCall`): voltar para a
 * conversa ou ir para outro app não derruba a chamada (o painel "Voz conectada" fica à mão). Aqui: a prévia para
 * entrar, ou a chamada em andamento, em tela cheia.
 */
export function ChatCallPage() {
  const { conversationId = '' } = useParams();
  const { org } = useOrg();
  const session = useSession();
  const chat = useChat();
  const active = useActiveCall()!;
  const controls = useCallControls();
  const navigate = useNavigate();
  const c = chat.conversations.find((x) => x.id === conversationId);
  const title = c ? (c.kind === 'CHANNEL' ? `#${chat.titleOf(c)}` : chat.titleOf(c)) : 'Chamada';
  const back = `/o/${org.key}/conversas/${conversationId}`;
  const [params] = useSearchParams();
  const video = params.get('video') === '1';
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Recusa de quem eu liguei, vinda depois de abrir esta tela.
  const [openedAt] = useState(() => Date.now());
  const declined = chat.declined && chat.declined.conversationId === conversationId && Date.parse(chat.declined.at) > openedAt - 5000 ? chat.declined : null;
  const inThisCall = active.current?.conversationId === conversationId;
  const otherCall = active.current && !inThisCall ? active.current : null;

  async function enter(media: LocalMedia) {
    setJoining(true);
    setError(null);
    try {
      const join = await api.joinChatCall(session.token, conversationId, video);
      active.start({ callId: `chat:${conversationId}`, conversationId, title, screenPath: `${back}/chamada`, homePath: back, join, media });
      chat.refreshCalls();
    } catch (err) {
      media.audio?.stop();
      media.video?.stop();
      setError(errorMessage(err));
      setAttempt((n) => n + 1);
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className={classes.room}>
      <header className={classes.roomHeader}>
        <Tooltip label={inThisCall ? 'Voltar à conversa (a chamada continua)' : 'Voltar à conversa'}>
          <ActionIcon component={Link} to={back} variant="subtle" color="gray" className="touch-target" aria-label="Voltar à conversa">
            <IconArrowLeft size={20} />
          </ActionIcon>
        </Tooltip>
        <Group gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Text fw={700} className={classes.ellipsis}>
            Chamada · {title}
          </Text>
          {inThisCall && (
            <Text size="xs" c="dimmed" visibleFrom="sm">
              Pode navegar à vontade: a chamada continua.
            </Text>
          )}
        </Group>
      </header>
      {inThisCall && controls ? (
        <Box style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <CallScreen call={controls} join={active.current!.join} media={active.current!.media} actions={null} onEnd={active.end} onMinimize={() => { active.openPip(); navigate(back); }} hideChat />
        </Box>
      ) : (
        <ScrollArea style={{ flex: 1 }} p="md">
          {declined && (
            <Alert color="orange" variant="light" mb="md">
              {declined.byName} recusou a chamada.
            </Alert>
          )}
          {otherCall && (
            <Alert color="yellow" variant="light" mb="md">
              Você está na chamada de {otherCall.title}. Entrar aqui sai de lá.
            </Alert>
          )}
          {inThisCall ? (
            <Text c="dimmed">Conectando…</Text>
          ) : (
            <PreJoin
              key={attempt}
              title={title}
              subtitle={`Você entra como ${session.user.name}. Só quem está na conversa pode entrar.`}
              name={session.user.name}
              initialCam={video}
              joining={joining}
              error={error}
              onJoin={(media) => void enter(media)}
            />
          )}
        </ScrollArea>
      )}
    </div>
  );
}
