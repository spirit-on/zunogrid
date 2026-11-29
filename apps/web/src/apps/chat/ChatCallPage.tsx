import { ActionIcon, Alert, Group, ScrollArea, Text } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { MeetingSession } from '../meet/MeetingSession';
import { useChat } from './useChat';
import classes from './chat.module.css';

/**
 * Chamada da conversa (#/o/:orgKey/conversas/:id/chamada): a mesma prévia e tela de chamada das Reuniões, numa sala
 * própria da conversa. Carregada sob demanda (o LiveKit só baixa aqui).
 */
export function ChatCallPage() {
  const { conversationId = '' } = useParams();
  const { org } = useOrg();
  const session = useSession();
  const chat = useChat();
  const navigate = useNavigate();
  const c = chat.conversations.find((x) => x.id === conversationId);
  const title = c ? (c.kind === 'CHANNEL' ? `#${chat.titleOf(c)}` : chat.titleOf(c)) : 'Chamada';
  const back = `/o/${org.key}/conversas/${conversationId}`;
  const [params] = useSearchParams();
  const video = params.get('video') === '1';
  // Recusa de quem eu liguei, vinda depois de abrir esta tela.
  const [openedAt] = useState(() => Date.now());
  const declined = chat.declined && chat.declined.conversationId === conversationId && Date.parse(chat.declined.at) > openedAt - 5000 ? chat.declined : null;

  return (
    <div className={classes.room}>
      <header className={classes.roomHeader}>
        <ActionIcon component={Link} to={back} variant="subtle" color="gray" className="touch-target" aria-label="Voltar à conversa">
          <IconArrowLeft size={20} />
        </ActionIcon>
        <Group gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Text fw={700} className={classes.ellipsis}>
            Chamada · {title}
          </Text>
        </Group>
      </header>
      <ScrollArea style={{ flex: 1 }} p="md">
        {declined && (
          <Alert color="orange" variant="light" mb="md">
            {declined.byName} recusou a chamada.
          </Alert>
        )}
        <MeetingSession
          initialCam={video}
          title={title}
          subtitle={`Você entra como ${session.user.name}. Só quem está na conversa pode entrar.`}
          name={session.user.name}
          getJoin={() => api.joinChatCall(session.token, conversationId, video)}
          actions={null}
          onExit={() => {
            chat.refreshCalls();
            navigate(back);
          }}
          exitLabel="Voltar à conversa"
        />
      </ScrollArea>
    </div>
  );
}
