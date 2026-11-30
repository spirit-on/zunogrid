import { Alert, Badge, Button, Card, Group, Stack, Switch, Text, Title } from '@mantine/core';
import { IconBellRinging, IconDeviceMobile } from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { NOTIFY_KINDS, type AppNotification, type NotificationPrefs } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { NotificationItem } from '../../components/NotificationBell';
import { useNotifications } from '../../lib/notifications';
import { disablePush, enablePush, pushPermission, pushSupport } from '../../lib/push';

/** `#/notificacoes`: o push deste aparelho, o que avisa por push e todas as notificações. */
export function NotificationsPage() {
  const { token } = useSession();
  const ctx = useNotifications();
  const navigate = useNavigate();
  const [permission, setPermission] = useState(pushPermission());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [older, setOlder] = useState<AppNotification[]>([]);
  const [before, setBefore] = useState<string | null | undefined>(undefined);
  const page = ctx?.page;
  const support = pushSupport();
  const prefs: NotificationPrefs = page?.prefs ?? { push: {} };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const turnOn = () =>
    run('on', async () => {
      await enablePush(token, page?.pushKey ?? '');
      setPermission(pushPermission());
      const n = await api.sendTestNotification(token);
      setNotice(n ? 'Pronto: este aparelho recebe as notificações. Mandamos uma de teste.' : 'Inscrito, mas o teste não chegou. Tente de novo em instantes.');
    });
  const toggle = (kind: string, on: boolean) =>
    run(kind, async () => {
      await api.setNotificationPrefs(token, { ...prefs, push: { ...prefs.push, [kind]: on } });
      await ctx?.reload();
    });
  const loadOlder = () =>
    run('older', async () => {
      const next = await api.getNotifications(token, before === undefined ? (page?.before ?? null) : before);
      setOlder((list) => [...list, ...next.items.filter((n) => !list.some((x) => x.id === n.id) && !page?.items.some((x) => x.id === n.id))]);
      setBefore(next.before);
    });
  const open = (n: AppNotification) => {
    if (!n.read) void ctx?.markRead([n.id]);
    navigate(n.path);
  };
  const items = [...(page?.items ?? []), ...older];
  const nextBefore = before === undefined ? page?.before : before;

  return (
    <GridPage left={<HeaderTitle back={{ to: '/organizacoes', label: 'Organizações' }} icon={<Logo height={24} />} title="Notificações" />}>
      <Stack gap="lg">
        <div>
          <Title order={2} size="h3">
            Notificações
          </Title>
          <Text c="dimmed" size="sm">
            O que acontece nos apps de todas as suas organizações.
          </Text>
        </div>
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {notice && (
          <Alert color="green" variant="light" withCloseButton onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}

        <Card withBorder radius="sm" padding="md">
          <Group gap="sm" mb="xs">
            <IconBellRinging size={20} />
            <Title order={3} size="h5">
              Neste aparelho
            </Title>
            {support === 'ok' && permission === 'granted' && <Badge color="teal">Ligadas</Badge>}
            {support === 'ok' && permission === 'denied' && <Badge color="red">Bloqueadas</Badge>}
          </Group>
          {support === 'desktop' ? (
            <Text size="sm">
              No app de desktop, os avisos chegam como notificação do sistema enquanto ele estiver rodando, inclusive só na
              bandeja. Ele já abre sozinho quando o computador liga (dá para desligar no menu do ícone da bandeja). Para
              receber com o computador desligado, ligue o push também no celular.
            </Text>
          ) : support === 'unsupported' ? (
            <Text size="sm" c="dimmed">
              Este navegador não recebe notificações push{page?.pushKey ? '' : ' (no modo de teste também não)'}. A central (o sino) continua funcionando.
            </Text>
          ) : support === 'ios-install' ? (
            <Group gap="sm" wrap="nowrap" align="flex-start">
              <IconDeviceMobile size={20} />
              <Text size="sm">No iPhone e no iPad, o push só funciona com o Zunogrid na Tela de Início: toque em Compartilhar → “Adicionar à Tela de Início” e abra por lá.</Text>
            </Group>
          ) : permission === 'denied' ? (
            <Text size="sm">As notificações estão bloqueadas para o Zunogrid neste navegador. Libere em Configurações do site (o cadeado ao lado do endereço) e volte aqui.</Text>
          ) : permission === 'granted' ? (
            <Group gap="sm">
              <Button variant="light" loading={busy === 'test'} onClick={() => run('test', async () => setNotice((await api.sendTestNotification(token)) ? 'Mandamos uma notificação de teste.' : 'Nenhum aparelho recebeu. Desligue e ligue de novo.'))}>
                Mandar um teste
              </Button>
              <Button
                variant="subtle"
                color="red"
                loading={busy === 'off'}
                onClick={() =>
                  run('off', async () => {
                    await disablePush(token);
                    setNotice('Este aparelho não recebe mais push. A central continua.');
                  })
                }
              >
                Desligar neste aparelho
              </Button>
            </Group>
          ) : (
            <Stack gap="xs">
              <Text size="sm">Receba os avisos mesmo com o Zunogrid fechado: mensagens, menções, itens atribuídos, aprovações e mais.</Text>
              <Button w="fit-content" leftSection={<IconBellRinging size={18} />} loading={busy === 'on'} onClick={() => void turnOn()}>
                Ligar notificações
              </Button>
            </Stack>
          )}
        </Card>

        <Card withBorder radius="sm" padding="md">
          <Title order={3} size="h5">
            O que avisa por push
          </Title>
          <Text size="sm" c="dimmed" mb="sm">
            Desligado, continua aparecendo no sino; só não chega no aparelho. O &quot;não perturbe&quot; das Conversas segura o push daquela organização.
          </Text>
          <Stack gap="sm">
            {NOTIFY_KINDS.map((k) => (
              <Switch
                key={k.value}
                label={k.label}
                description={k.description}
                checked={prefs.push[k.value] !== false}
                disabled={!page || busy === k.value}
                onChange={(e) => void toggle(k.value, e.currentTarget.checked)}
              />
            ))}
          </Stack>
        </Card>

        <Card withBorder radius="sm" padding="md">
          <Title order={3} size="h5" mb="sm">
            Por e-mail
          </Title>
          <Switch
            label="Convites da Agenda"
            description="Convites, mudanças de horário e cancelamentos com o arquivo .ics, para pôr no seu calendário (Google, Outlook, Apple)."
            checked={prefs.agendaEmail !== false}
            disabled={!page || busy === 'agendaEmail'}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              void run('agendaEmail', async () => {
                await api.setNotificationPrefs(token, { ...prefs, agendaEmail: on });
                await ctx?.reload();
              });
            }}
          />
        </Card>

        <Card withBorder radius="sm" padding={0}>
          <Group justify="space-between" p="md" pb="xs">
            <Title order={3} size="h5">
              Todas {page?.unread ? <Badge ml={4}>{page.unread === 1 ? '1 não lida' : `${page.unread} não lidas`}</Badge> : null}
            </Title>
            {!!page?.unread && (
              <Button size="compact-sm" variant="subtle" onClick={() => void ctx?.markRead(null)}>
                Marcar todas como lidas
              </Button>
            )}
          </Group>
          {items.length === 0 ? (
            <Text size="sm" c="dimmed" p="md">
              Nada por aqui ainda.
            </Text>
          ) : (
            items.map((n) => <NotificationItem key={n.id} n={n} onOpen={open} />)
          )}
          {nextBefore && (
            <Group justify="center" p="sm">
              <Button variant="subtle" loading={busy === 'older'} onClick={() => void loadOlder()}>
                Ver anteriores
              </Button>
            </Group>
          )}
        </Card>
      </Stack>
    </GridPage>
  );
}
