import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  CopyButton,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconChevronDown, IconCopy, IconForms, IconMail, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { FORM_LIMITS, type ContactSummary, type Deal, type DealFormLink, type DealFormStatus, type FormTemplate } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import classes from './crm.module.css';
import { canUseApp } from '../../orgs/useAppRole';

const STATUS: Record<DealFormStatus, { label: string; color: string }> = {
  OPEN: { label: 'Aguardando', color: 'blue' },
  ANSWERED: { label: 'Respondido', color: 'teal' },
  CANCELED: { label: 'Cancelado', color: 'gray' },
  EXPIRED: { label: 'Expirado', color: 'orange' },
};

const dateTime = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

/** Mensagem pronta para mandar o link ao cliente. */
const message = (link: DealFormLink, orgName: string) =>
  `Olá! Para seguirmos, preencha o formulário ${link.templateName} da ${orgName}: ${link.url}`;

const waNumber = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.length <= 11 ? `55${digits}` : digits;
};

/** Links de formulário da oportunidade: gerar, copiar/enviar, cancelar e ver as respostas. */
export function DealForms({ deal, contact, onChange }: { deal: Deal; contact: ContactSummary | null; onChange(deal: Deal): void }) {
  const { token } = useSession();
  const { org } = useOrg();
  const canEdit = useAppRole('crm').can('EDITOR');
  /** Os modelos vêm do app Formulários: sem ele, os links já enviados continuam aqui, mas não dá para enviar novos. */
  const formsInstalled = canUseApp(org, 'formularios');
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<FormTemplate[] | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [days, setDays] = useState<number>(FORM_LIMITS.defaultDays);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<DealFormLink | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (!creating || templates) return;
    api.listFormTemplates(token, org.id).then(
      (list) => {
        setTemplates(list);
        setTemplateId((id) => id ?? list[0]?.id ?? null);
      },
      (err) => setError(errorMessage(err)),
    );
  }, [creating, templates, token, org.id]);

  const create = async () => {
    if (!templateId) return;
    setBusy('create');
    setError(null);
    try {
      const next = await api.createDealFormLink(token, deal.id, templateId, days);
      onChange(next);
      setCreating(false);
      setCreated(next.forms[0] ?? null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (link: DealFormLink) => {
    setBusy(link.id);
    setError(null);
    try {
      onChange(await api.cancelDealFormLink(token, link.id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const shareButtons = (link: DealFormLink) => (
    <Group gap={4} wrap="nowrap">
      <CopyButton value={link.url} timeout={2000}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? 'Copiado' : 'Copiar link'} withArrow>
            <ActionIcon variant="subtle" color={copied ? 'teal' : 'gray'} size={36} className="touch-target" aria-label={`Copiar link de ${link.templateName}`} onClick={copy}>
              {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
      <Tooltip label={contact?.phone ? `WhatsApp de ${contact.name}` : 'Enviar por WhatsApp'} withArrow>
        <ActionIcon
          component="a"
          href={`https://wa.me/${contact?.phone ? waNumber(contact.phone) : ''}?text=${encodeURIComponent(message(link, org.name))}`}
          target="_blank"
          rel="noopener noreferrer"
          variant="subtle"
          color="gray"
          size={36}
          className="touch-target"
          aria-label={`Enviar ${link.templateName} por WhatsApp`}
        >
          <IconBrandWhatsapp size={18} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Enviar por e-mail" withArrow>
        <ActionIcon
          component="a"
          href={`mailto:${contact?.email ?? ''}?subject=${encodeURIComponent(`Formulário ${link.templateName}`)}&body=${encodeURIComponent(message(link, org.name))}`}
          variant="subtle"
          color="gray"
          size={36}
          className="touch-target"
          aria-label={`Enviar ${link.templateName} por e-mail`}
        >
          <IconMail size={18} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );

  return (
    <Stack gap="sm">
      <Group justify="space-between" gap="sm">
        <Text size="sm" c="dimmed" style={{ flex: '1 1 240px' }}>
          {formsInstalled
            ? 'Gere um link para o cliente preencher sem login. As respostas e os arquivos chegam aqui.'
            : 'Instale o app Formulários para enviar formulários pelas oportunidades.'}
        </Text>
        {canEdit && formsInstalled && (
          <Button leftSection={<IconForms size={16} />} onClick={() => setCreating(true)}>
            Enviar formulário
          </Button>
        )}
      </Group>
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {deal.forms.length === 0 && (
        <Text size="sm" c="dimmed" ta="center" py="md">
          Nenhum formulário enviado ainda.
        </Text>
      )}
      {deal.forms.map((link) => {
        const status = STATUS[link.status];
        const open = expanded === link.id;
        return (
          <div key={link.id} className={classes.formLink} data-form={link.templateName}>
            <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
              <Stack gap={2} style={{ minWidth: 0 }}>
                <Group gap="xs">
                  <Text fw={600}>{link.templateName}</Text>
                  <Badge variant="light" color={status.color}>
                    {status.label}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  {link.status === 'ANSWERED'
                    ? `Respondido em ${dateTime.format(new Date(link.answeredAt))}`
                    : `Enviado por ${link.createdByName} · ${link.status === 'OPEN' ? 'vale até' : 'valia até'} ${day.format(new Date(link.expiresAt))}`}
                </Text>
              </Stack>
              {link.status === 'OPEN' && shareButtons(link)}
            </Group>
            {link.status === 'OPEN' && (
              <Group gap="xs" mt="xs">
                <TextInput value={link.url} readOnly aria-label={`Link de ${link.templateName}`} style={{ flex: '1 1 200px' }} onFocus={(e) => e.currentTarget.select()} />
                {canEdit && (
                  <Button variant="subtle" color="red" leftSection={<IconX size={16} />} loading={busy === link.id} onClick={() => void cancel(link)}>
                    Cancelar link
                  </Button>
                )}
              </Group>
            )}
            {link.status === 'ANSWERED' && (
              <>
                <UnstyledButton className={`${classes.doneToggle} touch-target`} onClick={() => setExpanded(open ? null : link.id)} aria-expanded={open} mt={4}>
                  <IconChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
                  {open ? 'Esconder respostas' : 'Ver respostas'}
                </UnstyledButton>
                {open && (
                  <dl className={classes.answers}>
                    {link.answers.map((answer) => (
                      <div key={answer.fieldId}>
                        <dt>{answer.label}</dt>
                        <dd>{answer.value || <Text span c="dimmed">—</Text>}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            )}
          </div>
        );
      })}

      <Modal
        opened={creating}
        onClose={() => setCreating(false)}
        title="Enviar formulário"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Select
            label="Formulário"
            data={(templates ?? []).map((t) => ({ value: t.id, label: t.name }))}
            value={templateId}
            onChange={setTemplateId}
            allowDeselect={false}
            placeholder={templates ? 'Escolha o formulário' : 'Carregando…'}
            nothingFoundMessage="Nenhum formulário. Crie no app Formulários."
          />
          <NumberInput label="Validade do link" suffix=" dias" min={1} max={FORM_LIMITS.maxDays} allowDecimal={false} value={days} onChange={(v) => setDays(typeof v === 'number' ? v : FORM_LIMITS.defaultDays)} />
          <Text size="xs" c="dimmed">
            O link é só deste cliente e vale uma resposta. Editar o formulário depois não muda links já enviados.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button onClick={create} loading={busy === 'create'} disabled={!templateId}>
              Gerar link
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={!!created}
        onClose={() => setCreated(null)}
        title="Link pronto"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        {created && (
          <Stack gap="md">
            <Text size="sm">Mande o link de {created.templateName} para o cliente:</Text>
            <TextInput value={created.url} readOnly aria-label="Link gerado" onFocus={(e) => e.currentTarget.select()} />
            <Group justify="space-between">
              {shareButtons(created)}
              <CopyButton value={created.url}>
                {({ copied, copy }) => (
                  <Button onClick={copy} color={copied ? 'teal' : undefined} leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}>
                    {copied ? 'Copiado' : 'Copiar link'}
                  </Button>
                )}
              </CopyButton>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
