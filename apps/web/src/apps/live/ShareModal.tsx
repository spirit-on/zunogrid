import { Alert, Button, CopyButton, Group, Loader, Modal, Paper, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import type { LiveKind, LiveShare } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { inviteUrl, pinUrl } from './guest';

/**
 * Convite de fora (Quiz, Poker, Retro): liga/desliga e mostra link, QR e PIN. Quem é de fora entra só com um apelido.
 * Desligar tira todos os convidados e invalida link e PIN.
 */
export function ShareModal({ opened, onClose, token, kind, id }: { opened: boolean; onClose(): void; token: string; kind: LiveKind; id: string }) {
  const [share, setShare] = useState<LiveShare | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setError(null);
    api.getLiveShare(token, kind, id).then(setShare, (err) => setError(errorMessage(err)));
  }, [opened, token, kind, id]);

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setShare(await api.setLiveShare(token, kind, id, enabled));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const link = share?.token ? inviteUrl(share.token) : '';
  const pin = share?.pin ? `${share.pin.slice(0, 3)} ${share.pin.slice(3)}` : null;

  return (
    <Modal opened={opened} onClose={onClose} title="Convidar gente de fora" centered radius="sm" size="md" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {!share ? (
          !error && (
            <Group justify="center" py="md">
              <Loader size="sm" />
            </Group>
          )
        ) : (
          <>
            <Switch
              size="md"
              checked={share.enabled}
              disabled={busy}
              onChange={(e) => void toggle(e.currentTarget.checked)}
              label="Aceitar convidados"
              description="Quem tiver o link ou o PIN entra só com um apelido, sem conta."
            />
            {busy && !share.enabled && (
              <Group gap="xs">
                <Loader size="xs" />
                <Text size="sm" c="dimmed">
                  Gerando o convite…
                </Text>
              </Group>
            )}
            {share.enabled && share.token && (
              <>
                <Paper withBorder radius="sm" p="md">
                  <Stack align="center" gap="xs">
                    <div style={{ background: '#fff', padding: 12, lineHeight: 0 }}>
                      <QRCodeSVG value={link} size={196} marginSize={0} aria-label="QR code do convite" />
                    </div>
                    {pin && (
                      <>
                        <Text size="sm" c="dimmed" ta="center">
                          ou em <b>{pinUrl().replace(/^https?:\/\//, '')}</b> com o PIN
                        </Text>
                        <Text fw={700} style={{ fontSize: 40, letterSpacing: 4, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                          {pin}
                        </Text>
                      </>
                    )}
                  </Stack>
                </Paper>
                <Group gap="xs" wrap="nowrap" align="flex-end">
                  <TextInput label="Link" value={link} readOnly style={{ flex: 1, minWidth: 0 }} onFocus={(e) => e.currentTarget.select()} />
                  <CopyButton value={link}>
                    {({ copied, copy }) => (
                      <Button variant="default" onClick={copy} leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}>
                        {copied ? 'Copiado' : 'Copiar'}
                      </Button>
                    )}
                  </CopyButton>
                </Group>
                <Text size="xs" c="dimmed">
                  Desligar tira todos os convidados e o link e o PIN param de valer.
                </Text>
              </>
            )}
          </>
        )}
      </Stack>
    </Modal>
  );
}
