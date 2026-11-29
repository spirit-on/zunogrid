import { Button, Group, Paper, Stack, Text } from '@mantine/core';
import { IconPhone, IconPhoneOff, IconVideo } from '@tabler/icons-react';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { PersonAvatar } from './bits';
import { useChat } from './useChat';
import classes from './chat.module.css';

/**
 * Toque de chamada sintetizado (Web Audio): dois bipes a cada 2 s até parar. Respeita o "não perturbe" implícito do
 * navegador: sem interação na página, o áudio pode ficar bloqueado (o aviso visual continua).
 */
function startRingtone(): () => void {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    return () => undefined;
  }
  const beep = (at: number, freq: number) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.18, at + 0.02);
    gain.gain.setValueAtTime(0.18, at + 0.32);
    gain.gain.linearRampToValueAtTime(0, at + 0.38);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(at);
    osc.stop(at + 0.4);
  };
  const ring = () => {
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + 0.05;
    beep(t, 880);
    beep(t + 0.45, 740);
  };
  ring();
  const id = window.setInterval(ring, 2000);
  return () => {
    window.clearInterval(id);
    void ctx?.close();
  };
}

/** Ligação direta tocando para mim: aparece em qualquer tela das Conversas, com toque, até atender, recusar ou parar. */
export function IncomingCall() {
  const chat = useChat();
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const ring = chat.ring;
  const onCallPage = !!ring && location.pathname.endsWith(`/conversas/${ring.conversationId}/chamada`);
  const visible = !!ring && !onCallPage;

  useEffect(() => {
    if (!visible) return;
    return startRingtone();
  }, [visible, ring?.id]);

  if (!visible || !ring) return null;
  const answer = (video: boolean) => {
    chat.dismissRing();
    navigate(`/o/${org.key}/conversas/${ring.conversationId}/chamada${video ? '?video=1' : ''}`);
  };

  return (
    <Paper className={classes.incoming} shadow="xl" radius="sm" p="md" role="alertdialog" aria-label={`Chamada de ${ring.fromName}`}>
      <Stack gap="sm">
        <Group gap="sm" wrap="nowrap">
          <PersonAvatar email={ring.from} name={ring.fromName} person={chat.people.get(ring.from)} size={44} dot={false} />
          <div style={{ minWidth: 0 }}>
            <Text fw={700} truncate>
              {ring.fromName}
            </Text>
            <Text size="sm" c="dimmed">
              {ring.video ? 'Chamada de vídeo…' : 'Chamada de voz…'}
            </Text>
          </div>
        </Group>
        <Group gap="xs" grow>
          <Button
            color="red"
            leftSection={<IconPhoneOff size={18} />}
            onClick={() => {
              chat.dismissRing();
              void api.declineChatCall(token, ring.conversationId).catch(() => undefined);
            }}
          >
            Recusar
          </Button>
          <Button color="green" leftSection={<IconPhone size={18} />} onClick={() => answer(false)}>
            Atender
          </Button>
        </Group>
        <Button variant="light" leftSection={<IconVideo size={18} />} onClick={() => answer(true)}>
          Atender com vídeo
        </Button>
      </Stack>
    </Paper>
  );
}
