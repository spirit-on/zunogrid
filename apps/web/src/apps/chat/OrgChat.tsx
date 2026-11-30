import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { canUseApp } from '../../orgs/useAppRole';
import { IncomingCall } from './IncomingCall';
import { MiniChat } from './MiniChat';
import { ChatContext, useChatState } from './useChat';

/**
 * Estado das Conversas para a org inteira (no `OrgLayout`): a lista, as não lidas, a presença e a ligação que toca
 * valem em qualquer app (o atalho do topo e a janelinha de chat usam; a tela das Conversas também). Sem o app, nada.
 */
interface MiniChatValue {
  openId: string | null;
  open(conversationId: string): void;
  close(): void;
}
const MiniChatContext = createContext<MiniChatValue | null>(null);
export const useMiniChat = () => useContext(MiniChatContext);

export function OrgChat({ children }: { children: ReactNode }) {
  const { org } = useOrg();
  if (!canUseApp(org, 'conversas')) return <>{children}</>;
  return <OrgChatState>{children}</OrgChatState>;
}

function OrgChatState({ children }: { children: ReactNode }) {
  const { org } = useOrg();
  const { token } = useSession();
  const chat = useChatState(token, org.id, canUseApp(org, 'reunioes'));
  const [openId, setOpenId] = useState<string | null>(null);
  const open = useCallback((id: string) => setOpenId(id), []);
  const close = useCallback(() => setOpenId(null), []);
  const mini = useMemo(() => ({ openId, open, close }), [openId, open, close]);
  return (
    <ChatContext.Provider value={chat}>
      <MiniChatContext.Provider value={mini}>
        {children}
        {chat.status === 'ready' && <IncomingCall />}
        {chat.status === 'ready' && openId && <MiniChat key={openId} conversationId={openId} onClose={close} />}
      </MiniChatContext.Provider>
    </ChatContext.Provider>
  );
}
