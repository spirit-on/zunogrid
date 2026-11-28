import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconBrandWhatsapp,
  IconCheck,
  IconCopy,
  IconMail,
} from "@tabler/icons-react";
import { useState } from "react";
import type { FormTemplate } from "@smarthub/shared";
import { api, errorMessage } from "../../api";
import { useSession } from "../../auth/useAuth";

/** Link aberto do formulário: ligar/desligar e mandar. */
export function ShareModal({
  form,
  opened,
  onClose,
  onChange,
}: {
  form: FormTemplate;
  opened: boolean;
  onClose(): void;
  onChange(form: FormTemplate): void;
}) {
  const { token } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = `Responda o formulário "${form.name}": ${form.publicUrl}`;

  const toggle = async (accepting: boolean) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.setFormAccepting(token, form.id, accepting));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Compartilhar"
      centered
      radius="sm"
      closeButtonProps={{ className: "touch-target", "aria-label": "Fechar" }}
    >
      <Stack gap="md">
        <Switch
          size="md"
          label="Aceitando respostas"
          description={
            form.acceptingResponses
              ? "Qualquer pessoa com o link pode responder, quantas vezes quiser."
              : "O link está fechado: quem abrir vê um aviso."
          }
          checked={form.acceptingResponses}
          disabled={busy}
          onChange={(e) => void toggle(e.currentTarget.checked)}
        />
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <TextInput
          label="Link do formulário"
          value={form.publicUrl}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
        />
        <Group justify="space-between" gap="xs">
          <Group gap={4}>
            <Tooltip label="Enviar por WhatsApp" withArrow>
              <ActionIcon
                component="a"
                href={`https://wa.me/?text=${encodeURIComponent(text)}`}
                target="_blank"
                rel="noopener noreferrer"
                variant="default"
                size={42}
                aria-label="Enviar por WhatsApp"
              >
                <IconBrandWhatsapp size={20} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Enviar por e-mail" withArrow>
              <ActionIcon
                component="a"
                href={`mailto:?subject=${encodeURIComponent(form.name)}&body=${encodeURIComponent(text)}`}
                variant="default"
                size={42}
                aria-label="Enviar por e-mail"
              >
                <IconMail size={20} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <CopyButton value={form.publicUrl}>
            {({ copied, copy }) => (
              <Button
                onClick={copy}
                color={copied ? "teal" : undefined}
                leftSection={
                  copied ? <IconCheck size={16} /> : <IconCopy size={16} />
                }
              >
                {copied ? "Copiado" : "Copiar link"}
              </Button>
            )}
          </CopyButton>
        </Group>
        <Text size="xs" c="dimmed">
          Para um cliente do CRM, envie pela aba Formulários da oportunidade: o
          link é só dele, vale uma resposta e ela cai na oportunidade.
        </Text>
      </Stack>
    </Modal>
  );
}
