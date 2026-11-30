import { Alert, Button, Group, Text } from '@mantine/core';
import { IconBellRinging, IconDeviceMobile } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { enablePush, pushPermission, pushSupport, refreshPush } from '../../lib/push';
import { useChat } from './useChat';

const DISMISS_KEY = 'smarthub.chat.push-dismissed';

function dismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Convite para ligar as notificações neste aparelho (e a explicação do iPhone). */
export function PushBanner() {
  const { token } = useSession();
  const chat = useChat();
  const key = chat.inbox?.pushKey ?? '';
  const support = pushSupport();
  const [permission, setPermission] = useState(pushPermission());
  const [hidden, setHidden] = useState(dismissed());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Permissão já dada: confere a inscrição sem perguntar nada.
  useEffect(() => {
    if (key) void refreshPush(token, key);
  }, [token, key]);

  const close = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // sem armazenamento: só esconde agora
    }
  };

  if (hidden || support === 'unsupported' || support === 'desktop') return null;
  if (support === 'ios-install') {
    return (
      <Alert mx="sm" mb="xs" variant="light" icon={<IconDeviceMobile size={18} />} withCloseButton onClose={close} radius="sm">
        <Text size="xs">Para receber avisos no iPhone, toque em Compartilhar e em “Adicionar à Tela de Início”, depois abra o Zunogrid por lá.</Text>
      </Alert>
    );
  }
  if (permission !== 'default') return null;
  return (
    <Alert mx="sm" mb="xs" variant="light" icon={<IconBellRinging size={18} />} withCloseButton onClose={close} radius="sm">
      <Text size="xs" mb={6}>
        Receba um aviso quando chegar mensagem, mesmo com o Zunogrid fechado.
      </Text>
      <Group gap="xs">
        <Button
          size="compact-sm"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await enablePush(token, key);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setPermission(pushPermission());
              setBusy(false);
            }
          }}
        >
          Ativar notificações
        </Button>
      </Group>
      {error && (
        <Text size="xs" c="red" mt={4}>
          {error}
        </Text>
      )}
    </Alert>
  );
}
