import { Alert, AppShell, Button, Center, Loader } from '@mantine/core';
import { Outlet, useParams } from 'react-router';
import { IncomingCall } from './IncomingCall';
import { AppHeader } from '../../components/AppHeader';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { ChatList } from './ChatList';
import { ChatContext, useChatState } from './useChat';
import classes from './chat.module.css';

/**
 * Rotas #/o/:orgKey/conversas/*: lista à esquerda e a conversa à direita (no celular, uma de cada vez). Cada coluna
 * rola por dentro; o rodapé legal fica no fim da lista.
 */
export function ChatLayout() {
  return (
    <AppGate app="conversas">
      <ChatArea />
    </AppGate>
  );
}

function ChatArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const chat = useChatState(token, org.id, org.apps.includes('reunioes'));
  const { conversationId } = useParams();
  return (
    <ChatContext.Provider value={chat}>
      <AppShell header={{ height: 56 }} padding={0}>
        <AppShell.Header>
          <AppHeader left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="conversas" size={28} />} title="Conversas" />} />
        </AppShell.Header>
        <AppShell.Main>
          {chat.status === 'loading' ? (
            <Center h="calc(100dvh - 56px)">
              <Loader size="sm" />
            </Center>
          ) : chat.status === 'error' ? (
            <Alert color="red" variant="light" m="md" title="Não deu para abrir as conversas">
              {chat.error}
              <Button variant="light" color="red" size="xs" mt="sm" onClick={() => void chat.reload()}>
                Tentar de novo
              </Button>
            </Alert>
          ) : (
            <div className={classes.shell}>
              <aside className={`${classes.side} ${conversationId ? classes.hideMobile : ''}`}>
                <ChatList activeId={conversationId ?? null} />
              </aside>
              <section className={`${classes.main} ${conversationId ? '' : classes.hideMobile}`}>
                <Outlet />
              </section>
            </div>
          )}
        </AppShell.Main>
      </AppShell>
      {chat.status === 'ready' && <IncomingCall />}
    </ChatContext.Provider>
  );
}

/** #/o/:orgKey/conversas (desktop: nada aberto ainda). */
export function ChatHomePage() {
  return (
    <div className={classes.empty}>
      <div>
        <AppIcon app="conversas" size={56} />
        <p style={{ color: 'var(--mantine-color-dimmed)' }}>Escolha uma conversa ou comece uma nova.</p>
      </div>
    </div>
  );
}
