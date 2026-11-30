import { Alert, Anchor, Button, Group, Modal, PasswordInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { FLOW_CHANNEL_KINDS, type FlowChannel, type FlowChannelInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';

/** Conectar/editar um canal: WhatsApp pela uazapi (servidor + token da instância) ou e-mail. */
export function ChannelModal({ channel, onClose, onSaved }: { channel: FlowChannel | null; onClose(): void; onSaved(c: FlowChannel): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [input, setInput] = useState<FlowChannelInput>({
    id: channel?.id ?? null,
    kind: channel?.kind ?? 'WHATSAPP_UAZAPI',
    name: channel?.name ?? '',
    serverUrl: channel?.serverUrl ?? '',
    token: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<FlowChannelInput>) => setInput((i) => ({ ...i, ...patch }));
  const whatsapp = input.kind === 'WHATSAPP_UAZAPI';

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.saveFlowChannel(token, org.id, input));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Modal opened onClose={onClose} title={channel ? 'Editar canal' : 'Conectar canal'} radius="sm" fullScreen={isMobile} closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Stack gap="sm">
          {!channel && (
            <SegmentedControl fullWidth value={input.kind} onChange={(v) => set({ kind: v as FlowChannelInput['kind'] })} data={FLOW_CHANNEL_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
          )}
          <Text size="sm" c="dimmed">
            {FLOW_CHANNEL_KINDS.find((k) => k.value === input.kind)?.description}
          </Text>
          <TextInput label="Nome do canal" placeholder={whatsapp ? 'WhatsApp Comercial' : 'E-mail de prospecção'} value={input.name} onChange={(e) => set({ name: e.currentTarget.value })} required data-autofocus />
          {whatsapp && (
            <>
              <TextInput label="Servidor da uazapi" placeholder="https://suaempresa.uazapi.com" value={input.serverUrl} onChange={(e) => set({ serverUrl: e.currentTarget.value })} required />
              <PasswordInput
                label="Token da instância"
                description={channel ? `Atual: ${channel.tokenHint}. Deixe vazio para manter.` : 'Fica só no servidor do Zunogrid; ninguém vê depois de salvo.'}
                value={input.token}
                onChange={(e) => set({ token: e.currentTarget.value })}
                required={!channel}
                autoComplete="off"
              />
              <Alert variant="light" color="blue">
                No painel da uazapi, abra a instância (já conectada ao WhatsApp pelo QR code) e copie o endereço do servidor e o token.
                Ao salvar, o Zunogrid confere a conexão e configura o webhook sozinho: é por ele que as respostas chegam e param os
                follow-ups.{' '}
                <Anchor href="https://docs.uazapi.com" target="_blank" rel="noopener noreferrer" size="sm">
                  Documentação da uazapi
                </Anchor>
              </Alert>
            </>
          )}
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy}>
              {whatsapp ? 'Salvar e conferir' : 'Salvar'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
