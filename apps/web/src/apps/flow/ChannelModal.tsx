import { Alert, Anchor, Button, ColorInput, FileButton, Group, Image, Modal, NumberInput, PasswordInput, SegmentedControl, SimpleGrid, Stack, Text, TextInput, Textarea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useMemo, useState } from 'react';
import {
  FLOW_CHANNEL_DAILY,
  FLOW_CHANNEL_KINDS,
  FLOW_EMAIL_COLORS,
  FLOW_EMAIL_DEFAULT_COLOR,
  FLOW_EMAIL_FOOTER_MAX,
  FLOW_EMAIL_LAYOUTS,
  FLOW_EMAIL_LIMITS,
  flowEmailHtml,
  type FlowChannel,
  type FlowChannelInput,
  type FlowEmailLayout,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { prepareEmailLogo, prepareSignatureImage } from './emailLogo';

/** Texto de exemplo da prévia (mostra parágrafo, negrito, link e botão). */
const SAMPLE = `Olá, equipe da Clínica Exemplo! Tudo bem?

Somos a **sua marca** e preparamos um material rápido mostrando como ajudamos clínicas como a de vocês.

[botão: Ver a apresentação](https://exemplo.com)

Se fizer sentido, é só responder este e-mail.`;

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
    senderName: channel?.senderName ?? '',
    replyTo: channel?.replyTo ?? '',
    signature: channel?.signature ?? '',
    layout: channel?.layout ?? 'SIMPLE',
    color: channel?.color ?? FLOW_EMAIL_DEFAULT_COLOR,
    logo: channel?.logo ?? '',
    footer: channel?.footer ?? '',
    signatureImage: channel?.signatureImage ?? '',
    dailyLimit: channel?.dailyLimit ?? FLOW_CHANNEL_DAILY.default,
  });
  const [logoError, setLogoError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<FlowChannelInput>) => setInput((i) => ({ ...i, ...patch }));
  const whatsapp = input.kind === 'WHATSAPP_UAZAPI';
  const brand = input.layout === 'BRAND';
  const preview = useMemo(
    () =>
      flowEmailHtml(
        {
          layout: input.layout ?? 'SIMPLE',
          color: input.color ?? FLOW_EMAIL_DEFAULT_COLOR,
          logoUrl: input.logo ?? '',
          brandName: input.senderName?.trim() || org.name,
          signature: input.signature?.trim() || (input.signatureImage ? '' : `Seu nome\n${org.name}`),
          footer: input.footer ?? '',
          signatureImageUrl: input.signatureImage ?? '',
        },
        SAMPLE,
        '#',
      ),
    [input.layout, input.color, input.logo, input.senderName, input.signature, input.footer, input.signatureImage, org.name],
  );
  const applyLogo = async (source: File | string | null) => {
    if (!source) return;
    setLogoError(null);
    try {
      set({ logo: await prepareEmailLogo(source) });
    } catch (e) {
      setLogoError(errorMessage(e));
    }
  };
  const [signError, setSignError] = useState<string | null>(null);
  const applySignature = async (file: File | null) => {
    if (!file) return;
    setSignError(null);
    try {
      set({ signatureImage: await prepareSignatureImage(file) });
    } catch (e) {
      setSignError(errorMessage(e));
    }
  };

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
    <Modal opened onClose={onClose} title={channel ? 'Editar canal' : 'Conectar canal'} radius="sm" size={whatsapp ? 'md' : 'xl'} fullScreen={isMobile} closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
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
              <NumberInput
                label="Limite de mensagens por dia neste número"
                description="Somando todos os fluxos que usam este WhatsApp (1ª mensagem, follow-ups e despedidas). Número novo: 20–30."
                min={1}
                max={FLOW_CHANNEL_DAILY.max}
                value={input.dailyLimit}
                onChange={(v) => set({ dailyLimit: Number(v) || 1 })}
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
          {!whatsapp && (
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              <Stack gap="sm">
                <TextInput
                  label="Nome do remetente"
                  description="Como aparece na caixa de entrada (ex.: o nome da sua marca)."
                  placeholder={org.name}
                  value={input.senderName}
                  maxLength={FLOW_EMAIL_LIMITS.senderName}
                  onChange={(e) => set({ senderName: e.currentTarget.value })}
                />
                <TextInput
                  label="Responder para"
                  description="Para onde vão as respostas. Vazio = o e-mail de quem criou o fluxo."
                  placeholder="comercial@suamarca.com.br"
                  type="email"
                  value={input.replyTo}
                  onChange={(e) => set({ replyTo: e.currentTarget.value })}
                />
                <Textarea
                  label="Assinatura"
                  description="No fim de cada e-mail. Vazio = quem criou o fluxo e a organização."
                  placeholder={`Seu nome\n${org.name}\n(81) 99999-0000 · suamarca.com.br`}
                  autosize
                  minRows={3}
                  maxLength={FLOW_EMAIL_LIMITS.signature}
                  value={input.signature}
                  onChange={(e) => set({ signature: e.currentTarget.value })}
                />
                <div>
                  <Text size="sm" fw={500} mb={4}>
                    Imagem da assinatura
                  </Text>
                  {input.signatureImage && <Image src={input.signatureImage} alt="Imagem da assinatura" radius="xs" mb="xs" style={{ maxWidth: 320 }} />}
                  <Group gap="xs">
                    <FileButton onChange={(f) => void applySignature(f)} accept="image/png,image/jpeg,image/webp">
                      {(props) => (
                        <Button {...props} variant="default">
                          {input.signatureImage ? 'Trocar imagem' : 'Enviar imagem'}
                        </Button>
                      )}
                    </FileButton>
                    {input.signatureImage && (
                      <Button variant="subtle" color="red" onClick={() => set({ signatureImage: '' })}>
                        Tirar
                      </Button>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed" mt={4}>
                    Cartão de assinatura (ex.: 1200×400). Vai embaixo da assinatura em texto; com a imagem, a assinatura em texto pode ficar vazia.
                  </Text>
                  {signError && (
                    <Text size="xs" c="red">
                      {signError}
                    </Text>
                  )}
                </div>
                <div>
                  <Text size="sm" fw={500} mb={4}>
                    Visual
                  </Text>
                  <SegmentedControl
                    fullWidth
                    value={input.layout}
                    onChange={(v) => set({ layout: v as FlowEmailLayout })}
                    data={FLOW_EMAIL_LAYOUTS.map((l) => ({ value: l.value, label: l.label }))}
                  />
                  <Text size="xs" c="dimmed" mt={4}>
                    {FLOW_EMAIL_LAYOUTS.find((l) => l.value === input.layout)?.description}
                  </Text>
                </div>
                {brand && (
                  <>
                    <div>
                      <Text size="sm" fw={500} mb={4}>
                        Logo
                      </Text>
                      {input.logo && <Image src={input.logo} alt="Logo do e-mail" h={48} w="auto" fit="contain" mb="xs" style={{ maxWidth: 240 }} />}
                      <Group gap="xs">
                        <FileButton onChange={(f) => void applyLogo(f)} accept="image/png,image/jpeg,image/webp,image/svg+xml">
                          {(props) => (
                            <Button {...props} variant="default">
                              {input.logo ? 'Trocar logo' : 'Enviar logo'}
                            </Button>
                          )}
                        </FileButton>
                        {org.logo && (
                          <Button variant="subtle" onClick={() => void applyLogo(org.logo!)}>
                            Usar o logo da organização
                          </Button>
                        )}
                        {input.logo && (
                          <Button variant="subtle" color="red" onClick={() => set({ logo: '' })}>
                            Tirar
                          </Button>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed" mt={4}>
                        Sem logo, o topo mostra o nome do remetente na cor da marca.
                      </Text>
                      {logoError && (
                        <Text size="xs" c="red">
                          {logoError}
                        </Text>
                      )}
                    </div>
                    <ColorInput label="Cor da marca" value={input.color} onChange={(v) => set({ color: v })} format="hex" swatches={FLOW_EMAIL_COLORS} swatchesPerRow={8} />
                    <Textarea
                      label="Rodapé"
                      description="Contatos, endereço, site e redes (cada um numa linha)."
                      placeholder={'(81) 99999-0000 · contato@suamarca.com.br\nsuamarca.com.br · instagram.com/suamarca'}
                      autosize
                      minRows={2}
                      maxLength={FLOW_EMAIL_FOOTER_MAX}
                      value={input.footer}
                      onChange={(e) => set({ footer: e.currentTarget.value })}
                    />
                  </>
                )}
                <Text size="xs" c="dimmed">
                  Nos textos das etapas: **negrito**, [texto](https://link) para link e [botão: Texto](https://link) numa linha sozinha
                  para botão. Sai pelo endereço do Zunogrid (no-reply@notifications.spiriton.com.br) com o nome acima.
                </Text>
              </Stack>
              <div>
                <Text size="sm" fw={500} mb={4}>
                  Prévia
                </Text>
                <iframe
                  title="Prévia do e-mail"
                  srcDoc={preview}
                  sandbox=""
                  style={{ width: '100%', height: 460, border: '1px solid var(--mantine-color-default-border)', borderRadius: 4, background: '#fff' }}
                />
              </div>
            </SimpleGrid>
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
