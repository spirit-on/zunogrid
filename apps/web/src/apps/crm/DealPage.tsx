import {
  ActionIcon,
  Alert,
  Anchor,
  Autocomplete,
  Button,
  Card,
  Divider,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  MultiSelect,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Tabs,
  TagsInput,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconArrowBackUp,
  IconBrandInstagram,
  IconBrandWhatsapp,
  IconCheck,
  IconExternalLink,
  IconMail,
  IconPhone,
  IconSettings,
  IconTrash,
  IconUserPlus,
  IconWorld,
  IconX,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  CONTACT_LIMITS,
  CRM_LIMITS,
  CRM_MEDIUMS,
  onlyDigits,
  type AttachmentInfo,
  type ContactInput,
  type ContactKind,
  type CrmStage,
  type Deal,
  type DealInput,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { AttachmentsPanel } from '../../components/attachments/AttachmentsPanel';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { NotFound, useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { useCrm } from './CrmLayout';
import { isClosed, toSummary } from './crm-utils';
import { DealHistory } from './DealHistory';
import { FlowActivityCard } from '../flow/FlowActivityCard';
import { DealTasks } from './DealTasks';
import { DealForms } from './DealForms';
import { OpenTasksModal } from './OpenTasksModal';
import { PriorityStars } from './PriorityStars';
import { StageBar } from './StageBar';
import { FieldRow } from '../../components/FieldRow';
import { LostReasonModal } from './LostReasonModal';
import classes from './crm.module.css';

interface FormValues {
  title: string;
  priority: number;
  stageId: string;
  contactId: string | null;
  /** Em reais (o NumberInput trabalha com número decimal); vira centavos ao salvar. */
  revenue: number | string;
  probability: number | string;
  owners: string[];
  expectedClose: string;
  tags: string[];
  description: string;
  campaign: string;
  medium: string;
  source: string;
  referredById: string | null;
}

/** Ficha da oportunidade (#/o/:orgKey/crm/nova e #/o/:orgKey/crm/:dealId). */
export function DealPage() {
  const { dealId } = useParams();
  const isNew = !dealId || dealId === 'nova';
  const { token } = useSession();
  const { org } = useOrg();
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; deal: Deal | null } | { status: 'error'; message: string }>(
    isNew ? { status: 'ready', deal: null } : { status: 'loading' },
  );

  useEffect(() => {
    if (isNew) return setState({ status: 'ready', deal: null });
    let active = true;
    setState({ status: 'loading' });
    api
      .getDeal(token, dealId!)
      .then((deal) => active && setState({ status: 'ready', deal }))
      .catch((err: unknown) => active && setState({ status: 'error', message: errorMessage(err) }));
    return () => {
      active = false;
    };
  }, [isNew, dealId, token]);

  if (state.status === 'loading') {
    return (
      <Center h="100dvh">
        <Loader />
      </Center>
    );
  }
  if (state.status === 'error') {
    return <NotFound title="Oportunidade não encontrada" message={state.message} to={`/o/${org.key}/crm`} action="Ver CRM" />;
  }
  return <DealForm key={state.deal?.id ?? 'nova'} initial={state.deal} />;
}

function DealForm({ initial }: { initial: Deal | null }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { token, user } = useSession();
  const { org } = useOrg();
  const crmRole = useAppRole('crm');
  /** Leitor: a ficha só mostra (campos desabilitados, sem salvar, mover nem anexar). */
  const canEdit = crmRole.can('EDITOR');
  const { board, upsertDeal, removeDeal, setBoard, contacts, reloadContacts } = useCrm();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [deal, setDeal] = useState<Deal | null>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [losing, setLosing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [creatingContact, setCreatingContact] = useState(false);
  const [tab, setTab] = useState<string | null>('descricao');

  const { stages, tags, people } = board;
  const editing = !!deal;
  const startStages = stages.filter((s) => s.kind === 'OPEN' || s.kind === 'SLEEPING');
  const requestedStage = startStages.find((s) => s.id === params.get('etapa'));

  const form = useForm<FormValues>({
    initialValues: deal
      ? {
          title: deal.title,
          priority: deal.priority,
          stageId: deal.stageId,
          contactId: deal.contactId,
          revenue: deal.expectedRevenue === null ? '' : deal.expectedRevenue / 100,
          probability: deal.probabilityIsManual ? deal.probability : '',
          owners: deal.owners,
          expectedClose: deal.expectedClose,
          tags: deal.tagIds.map((id) => tags.find((t) => t.id === id)?.name).filter((n): n is string => !!n),
          description: deal.description,
          campaign: deal.campaign,
          medium: deal.medium,
          source: deal.source,
          referredById: deal.referredById,
        }
      : {
          title: '',
          priority: 0,
          stageId: (requestedStage ?? startStages.find((s) => s.kind === 'OPEN') ?? startStages[0]!).id,
          contactId: null,
          revenue: '',
          probability: '',
          owners: [user.email],
          expectedClose: '',
          tags: [],
          description: '',
          campaign: '',
          medium: '',
          source: '',
          referredById: null,
        },
    validate: {
      title: (v) => (v.trim().length >= 2 ? null : 'Dê um nome à oportunidade'),
    },
  });
  const v = form.values;
  const stage = stages.find((s) => s.id === (deal?.stageId ?? v.stageId));
  const contactOptions = useMemo(
    () => (contacts ?? []).map((c) => ({ value: c.id, label: c.kind === 'COMPANY' ? `${c.name} (empresa)` : c.companyName ? `${c.name} · ${c.companyName}` : c.name })),
    [contacts],
  );
  const contact = contacts?.find((c) => c.id === v.contactId) ?? null;
  const peopleOptions = useMemo(() => people.map((p) => ({ value: p.email, label: p.email === user.email ? `${p.name} (você)` : p.name })), [people, user.email]);

  const toInput = (values: FormValues): DealInput => ({
    title: values.title,
    priority: values.priority,
    stageId: values.stageId,
    contactId: values.contactId,
    expectedRevenue: typeof values.revenue === 'number' ? Math.round(values.revenue * 100) : null,
    probability: typeof values.probability === 'number' ? values.probability : null,
    owners: values.owners,
    expectedClose: values.expectedClose,
    tags: values.tags,
    description: values.description,
    campaign: values.campaign,
    medium: values.medium,
    source: values.source,
    referredById: values.referredById,
  });

  const submit = form.onSubmit(async (values) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const result = editing ? await api.updateDeal(token, deal!.id, toInput(values)) : await api.createDeal(token, org.id, toInput(values));
      upsertDeal(toSummary(result));
      // Marcadores novos e valores de marketing novos aparecem nas sugestões.
      setBoard((b) => ({
        ...b,
        campaigns: values.campaign && !b.campaigns.includes(values.campaign) ? [...b.campaigns, values.campaign].sort() : b.campaigns,
        sources: values.source && !b.sources.includes(values.source) ? [...b.sources, values.source].sort() : b.sources,
      }));
      if (result.tagIds.some((id) => !tags.some((t) => t.id === id))) {
        const fresh = await api.getCrmBoard(token, org.id);
        setBoard((b) => ({ ...b, tags: fresh.tags }));
      }
      if (!editing) {
        navigate(`/o/${org.key}/crm/${result.id}`, { replace: true });
        return;
      }
      setDeal(result);
      form.resetDirty();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  });

  const applyDeal = (next: Deal) => {
    setDeal(next);
    upsertDeal(toSummary(next));
  };

  const [pendingMove, setPendingMove] = useState<CrmStage | null>(null);

  const moveTo = async (target: CrmStage, lostReason?: string, confirmed = false) => {
    if (!deal) return form.setFieldValue('stageId', target.id);
    const openTasks = deal.tasks.filter((t) => !t.doneAt).length;
    if (!confirmed && !lostReason && openTasks && target.id !== deal.stageId) return setPendingMove(target);
    if (target.kind === 'LOST' && !lostReason) return setLosing(true);
    setMoving(true);
    setError(null);
    try {
      const summary = await api.moveDeal(token, deal.id, { stageId: target.id, lostReason });
      upsertDeal(summary);
      setDeal(await api.getDeal(token, deal.id)); // histórico atualizado
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setMoving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.deleteDeal(token, deal!.id);
      removeDeal(deal!.id);
      navigate(`/o/${org.key}/crm`, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const setAttachments = (attachments: AttachmentInfo[]) => {
    // O servidor registrou no histórico: busca de novo para mostrar.
    setDeal((d) => (d ? { ...d, attachments } : d));
    api.getDeal(token, deal!.id).then(setDeal, () => undefined);
  };

  const won = stages.find((s) => s.kind === 'WON');
  const lost = stages.find((s) => s.kind === 'LOST');
  const reopenTarget = stages.find((s) => s.kind === 'OPEN');

  return (
    <GridPage
      left={<HeaderTitle back={{ to: `/o/${org.key}/crm`, label: 'CRM' }} icon={<EntityAvatar entity={org} size={28} />} title={org.name} />}
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="lg">
          {/* Barra de controle: caminho + salvar à esquerda; ganhar/perder e etapas à direita. Fica presa no topo. */}
          <div className={classes.controlBar}>
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
              <div className={classes.breadcrumb}>
                <Anchor component={Link} to={`/o/${org.key}/crm`} c="brand" fw={500} className="touch-target">
                  CRM
                </Anchor>
                <Text c="dimmed">/</Text>
                <Text fw={600} truncate>
                  {deal ? deal.title : 'Nova'}
                </Text>
              </div>
              <Group gap={6} wrap="nowrap">
                {canEdit && (
                  <Button type="submit" loading={saving} disabled={editing && !form.isDirty()}>
                    {editing ? 'Salvar' : 'Criar'}
                  </Button>
                )}
                {editing ? (
                  form.isDirty() && (
                    <Button variant="default" onClick={() => form.reset()} disabled={saving}>
                      Descartar
                    </Button>
                  )
                ) : (
                  <Button component={Link} to={`/o/${org.key}/crm`} variant="default">
                    Cancelar
                  </Button>
                )}
                {saved && !form.isDirty() && (
                  <Text size="sm" c="teal.7" role="status" style={{ whiteSpace: 'nowrap' }}>
                    <IconCheck size={14} style={{ verticalAlign: -2 }} /> Salvo
                  </Text>
                )}
                {editing && crmRole.can('ADMIN') && (
                  <Menu position="bottom-start">
                    <Menu.Target>
                      <ActionIcon variant="subtle" color="gray" size={42} aria-label="Mais ações">
                        <IconSettings size={18} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                        Excluir
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                )}
              </Group>
            </Group>

            <div className={classes.controlRight}>
              {deal &&
                canEdit &&
                (isClosed(stage) ? (
                  reopenTarget && (
                    <Button variant="default" leftSection={<IconArrowBackUp size={16} />} onClick={() => void moveTo(reopenTarget)} loading={moving}>
                      Reabrir
                    </Button>
                  )
                ) : (
                  <Group gap="xs" wrap="nowrap">
                    {won && (
                      <Button color="teal" leftSection={<IconCheck size={16} />} onClick={() => void moveTo(won)} loading={moving}>
                        Ganha
                      </Button>
                    )}
                    {lost && (
                      <Button color="red" variant="light" leftSection={<IconX size={16} />} onClick={() => setLosing(true)} disabled={moving}>
                        Perdida
                      </Button>
                    )}
                  </Group>
                ))}
              {!isClosed(stage) && (
                <StageBar
                  stages={startStages}
                  current={stage?.id ?? null}
                  onSelect={(target) => void moveTo(target)}
                  disabled={moving || !canEdit}
                />
              )}
            </div>
          </div>

          {error && (
            <Alert color="red" variant="light" role="alert" withCloseButton onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          <div className={classes.dealLayout}>
            <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }} className={classes.sheet}>
              {deal && isClosed(stage) && (
                <div className={classes.ribbon} data-kind={stage!.kind}>
                  {stage!.kind === 'WON' ? 'GANHA' : 'PERDIDA'}
                </div>
              )}
              <Stack gap="lg">
                <fieldset disabled={!canEdit} className="read-only-set">
                <Stack gap={4}>
                  <PriorityStars value={v.priority} onChange={canEdit ? (p) => form.setFieldValue('priority', p) : undefined} size={20} />
                  <Textarea
                    autosize
                    minRows={1}
                    aria-label="Nome da oportunidade"
                    placeholder="Ex.: Clínica Bem Estar — sistema de agendamento"
                    className={classes.titleInput}
                    autoFocus={!editing}
                    maxLength={CRM_LIMITS.title}
                    {...form.getInputProps('title')}
                    onKeyDown={(e) => {
                      // Nome é uma linha só: Enter salva em vez de quebrar.
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  {deal && stage?.kind === 'LOST' && deal.lostReason && (
                    <Text size="sm" c="red.7">
                      Motivo da perda: {deal.lostReason}
                    </Text>
                  )}
                </Stack>

                <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xl" verticalSpacing="md">
                  <Stack gap="sm">
                    <FieldRow label="Receita esperada" htmlFor="deal-revenue">
                      <NumberInput
                        id="deal-revenue"
                        prefix="R$ "
                        decimalScale={2}
                        fixedDecimalScale
                        thousandSeparator="."
                        decimalSeparator=","
                        allowNegative={false}
                        min={0}
                        {...form.getInputProps('revenue')}
                      />
                    </FieldRow>
                    <FieldRow label="Probabilidade" htmlFor="deal-probability" hint={v.probability === '' ? 'automática, pela etapa' : undefined}>
                      <NumberInput
                        id="deal-probability"
                        placeholder={`${stage?.probability ?? 0}%`}
                        suffix="%"
                        min={0}
                        max={100}
                        allowDecimal={false}
                        allowNegative={false}
                        clampBehavior="strict"
                        {...form.getInputProps('probability')}
                      />
                    </FieldRow>
                    <FieldRow label="Responsáveis" htmlFor="deal-owners">
                      <MultiSelect
                        id="deal-owners"
                        data={peopleOptions}
                        searchable
                        maxValues={CRM_LIMITS.owners}
                        nothingFoundMessage="Ninguém com esse nome na organização"
                        {...form.getInputProps('owners')}
                      />
                    </FieldRow>
                    <FieldRow label="Fechamento esperado" htmlFor="deal-close">
                      <TextInput id="deal-close" type="date" {...form.getInputProps('expectedClose')} />
                    </FieldRow>
                    <FieldRow label="Marcadores" htmlFor="deal-tags">
                      <TagsInput
                        id="deal-tags"
                        placeholder={v.tags.length ? '' : 'Digite e tecle Enter'}
                        data={tags.map((t) => t.name)}
                        maxTags={CRM_LIMITS.tags}
                        splitChars={[',']}
                        clearable
                        {...form.getInputProps('tags')}
                      />
                    </FieldRow>
                  </Stack>

                  <Stack gap="sm">
                    {contacts === null ? (
                      <Text size="sm" c="dimmed">
                        Instale o app Contatos para ligar pessoas e empresas às oportunidades.
                      </Text>
                    ) : (
                      <FieldRow label="Contato" htmlFor="deal-contact">
                        <Group gap="xs" wrap="nowrap">
                          <Select
                            id="deal-contact"
                            placeholder="Pessoa ou empresa"
                            data={contactOptions}
                            searchable
                            clearable
                            nothingFoundMessage="Nenhum contato com esse nome"
                            style={{ flex: 1, minWidth: 0 }}
                            {...form.getInputProps('contactId')}
                          />
                          <ActionIcon variant="default" size={42} aria-label="Novo contato" onClick={() => setCreatingContact(true)}>
                            <IconUserPlus size={18} />
                          </ActionIcon>
                        </Group>
                      </FieldRow>
                    )}
                    {contact && <ContactCard contact={contact} orgKey={org.key} />}
                  </Stack>
                </SimpleGrid>
                </fieldset>

                <Tabs value={tab} onChange={setTab} keepMounted={false} classNames={{ tab: classes.tab }}>
                  <Tabs.List grow={isMobile}>
                    <Tabs.Tab value="descricao">Descrição</Tabs.Tab>
                    <Tabs.Tab value="marketing">Marketing</Tabs.Tab>
                    <Tabs.Tab value="formularios" disabled={!deal}>
                      Formulários{deal?.forms.length ? ` (${deal.forms.length})` : ''}
                    </Tabs.Tab>
                    <Tabs.Tab value="anexos" disabled={!deal}>
                      Anexos{deal ? ` (${deal.attachments.length})` : ''}
                    </Tabs.Tab>
                  </Tabs.List>

                  <Tabs.Panel value="descricao" pt="md">
                    <fieldset disabled={!canEdit} className="read-only-set">
                    <Textarea
                      aria-label="Descrição"
                      placeholder="O que o cliente precisa, contexto, próximos passos…"
                      autosize
                      minRows={4}
                      maxRows={16}
                      maxLength={CRM_LIMITS.description}
                      {...form.getInputProps('description')}
                    />
                    </fieldset>
                  </Tabs.Panel>

                  <Tabs.Panel value="marketing" pt="md">
                    <fieldset disabled={!canEdit} className="read-only-set">
                    <Stack gap="sm">
                      <FieldRow label="Campanha" htmlFor="deal-campaign">
                        <Autocomplete id="deal-campaign" placeholder="Ex.: Black Friday 2026" data={board.campaigns} maxLength={120} {...form.getInputProps('campaign')} />
                      </FieldRow>
                      <FieldRow label="Meio" htmlFor="deal-medium">
                        <Autocomplete id="deal-medium" placeholder="Instagram, WhatsApp…" data={[...CRM_MEDIUMS]} maxLength={120} {...form.getInputProps('medium')} />
                      </FieldRow>
                      <FieldRow label="Origem" htmlFor="deal-source">
                        <Autocomplete id="deal-source" placeholder="Ex.: anúncio do feed, evento X" data={board.sources} maxLength={120} {...form.getInputProps('source')} />
                      </FieldRow>
                      {contacts !== null && (
                        <FieldRow label="Indicado por" htmlFor="deal-referred">
                          <Select
                            id="deal-referred"
                            placeholder="Contato que indicou"
                            data={contactOptions}
                            searchable
                            clearable
                            nothingFoundMessage="Nenhum contato com esse nome"
                            {...form.getInputProps('referredById')}
                          />
                        </FieldRow>
                      )}
                    </Stack>
                    </fieldset>
                  </Tabs.Panel>

                  {deal ? (
                    <Tabs.Panel value="formularios" pt="md">
                      <DealForms deal={deal} contact={contact} onChange={applyDeal} />
                    </Tabs.Panel>
                  ) : null}
                  {deal ? (
                    <Tabs.Panel value="anexos" pt="md">
                      <AttachmentsPanel owner="crm" recordId={deal.id} items={deal.attachments} onChange={setAttachments} canManage={crmRole.can('ADMIN')} canEdit={canEdit} />
                    </Tabs.Panel>
                  ) : null}
                </Tabs>
              </Stack>
            </Card>

            {/* Tarefas e histórico: coluna à direita em telas largas; embaixo nas menores. */}
            <Card withBorder radius="sm" p={{ base: 'md', sm: 'lg' }} className={`${classes.chatter} soft-scroll`} component="aside" aria-label="Tarefas e histórico">
              {deal ? (
                <Stack gap="lg">
                  <FlowActivityCard dealId={deal.id} />
                  <DealTasks deal={deal} onChange={applyDeal} />
                  <Divider />
                  <div>
                    <Text fw={600} mb="sm">
                      Histórico
                    </Text>
                    <DealHistory deal={deal} onChange={setDeal} />
                  </div>
                </Stack>
              ) : (
                <Text size="sm" c="dimmed">
                  Tarefas, notas e mudanças de etapa aparecem aqui depois de criar a oportunidade.
                </Text>
              )}
            </Card>
          </div>
        </Stack>
      </form>

      <OpenTasksModal
        pending={
          pendingMove && deal ? { title: deal.title, count: deal.tasks.filter((t) => !t.doneAt).length, stage: pendingMove.name } : null
        }
        onCancel={() => setPendingMove(null)}
        onConfirm={() => {
          const target = pendingMove!;
          setPendingMove(null);
          void moveTo(target, undefined, true);
        }}
      />

      <LostReasonModal
        opened={losing}
        dealTitle={v.title || 'a oportunidade'}
        onClose={() => setLosing(false)}
        onConfirm={async (reason) => {
          setLosing(false);
          if (lost) await moveTo(lost, reason);
        }}
      />

      <QuickContactModal
        opened={creatingContact}
        onClose={() => setCreatingContact(false)}
        onCreated={async (id) => {
          await reloadContacts();
          form.setFieldValue('contactId', id);
          setCreatingContact(false);
        }}
      />

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir oportunidade?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">
            {deal?.title} será excluída com o histórico e os anexos. Isso não pode ser desfeito.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Cancelar
            </Button>
            <Button color="red" onClick={remove} loading={deleting}>
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}

/** Dados do contato ligados, com atalhos (e-mail, ligar, WhatsApp, Instagram) e link para a ficha. */
function ContactCard({ contact, orgKey }: { contact: NonNullable<ReturnType<typeof useCrm>['contacts']>[number]; orgKey: string }) {
  const whatsapp = (phone: string) => {
    const digits = onlyDigits(phone);
    return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
  };
  const phones = [{ label: 'Principal', number: contact.phone }, ...contact.extraPhones].filter((p) => p.number);
  return (
    <Stack gap={2} className={classes.contactCard}>
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text fw={600} truncate>
          {contact.name}
        </Text>
        <Anchor component={Link} to={`/o/${orgKey}/contatos/${contact.id}`} size="sm" className={`${classes.contactLink} ${classes.noShrink}`}>
          Abrir ficha <IconExternalLink size={14} />
        </Anchor>
      </Group>
      {(contact.jobTitle || contact.companyName) && (
        <Text size="sm" c="dimmed">
          {[contact.jobTitle, contact.companyName].filter(Boolean).join(' · ')}
        </Text>
      )}
      {contact.email && (
        <Anchor href={`mailto:${contact.email}`} target="_blank" className={classes.contactLink}>
          <IconMail size={16} /> {contact.email}
        </Anchor>
      )}
      {phones.map((phone) => (
        <Group key={`${phone.label}${phone.number}`} gap="md" wrap="nowrap">
          <Anchor href={`tel:${phone.number.replace(/[^\d+]/g, '')}`} target="_blank" className={classes.contactLink}>
            <IconPhone size={16} /> {phone.number}
            {phone.label && phone.label !== 'Principal' && (
              <Text span size="xs" c="dimmed">
                {phone.label}
              </Text>
            )}
          </Anchor>
          <Anchor href={whatsapp(phone.number)} target="_blank" rel="noopener" className={`${classes.contactLink} ${classes.iconLink}`} aria-label={`WhatsApp ${phone.number}`} c="green.7">
            <IconBrandWhatsapp size={18} />
          </Anchor>
        </Group>
      ))}
      {contact.instagram && (
        <Anchor href={`https://instagram.com/${contact.instagram}`} target="_blank" rel="noopener" className={classes.contactLink}>
          <IconBrandInstagram size={16} /> @{contact.instagram}
          {contact.followers !== null && (
            <Text span size="xs" c="dimmed">
              {contact.followers.toLocaleString('pt-BR')} seguidores
            </Text>
          )}
        </Anchor>
      )}
      {safeWebUrl(contact.website) && (
        <Anchor href={safeWebUrl(contact.website)!} target="_blank" rel="noopener noreferrer" className={classes.contactLink}>
          <IconWorld size={16} /> {contact.website.replace(/^https?:\/\//, '')}
        </Anchor>
      )}
    </Stack>
  );
}

const BLANK_CONTACT: ContactInput = {
  kind: 'PERSON',
  name: '',
  email: '',
  phone: '',
  extraPhones: [],
  instagram: '',
  followers: null,
  companyId: null,
  jobTitle: '',
  document: '',
  stateRegistration: '',
  municipalRegistration: '',
  website: '',
  zip: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
  country: 'Brasil',
  tags: [],
  notes: '',
  photo: null,
};

/** Cria um contato sem sair da oportunidade (o resto da ficha se completa depois, no app Contatos). */
function QuickContactModal({ opened, onClose, onCreated }: { opened: boolean; onClose(): void; onCreated(id: string): Promise<void> }) {
  const { token } = useSession();
  const { org } = useOrg();
  const [kind, setKind] = useState<ContactKind>('COMPANY');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [instagram, setInstagram] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setName('');
    setEmail('');
    setPhone('');
    setInstagram('');
    setError(null);
  }, [opened]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const contact = await api.createContact(token, org.id, { ...BLANK_CONTACT, kind, name, email, phone, instagram });
      await onCreated(contact.id);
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
      title="Novo contato"
      centered
      radius="sm"
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="sm">
        {error && (
          <Alert color="red" variant="light" role="alert">
            {error}
          </Alert>
        )}
        <SegmentedControl
          value={kind}
          onChange={(k) => setKind(k as ContactKind)}
          aria-label="Tipo de contato"
          data={[
            { value: 'COMPANY', label: 'Empresa' },
            { value: 'PERSON', label: 'Pessoa' },
          ]}
        />
        <TextInput label="Nome" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={CONTACT_LIMITS.name} data-autofocus />
        <TextInput label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
        <TextInput label="Telefone" type="tel" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} maxLength={CONTACT_LIMITS.phone} />
        <TextInput label="Instagram" leftSection={<IconBrandInstagram size={16} />} value={instagram} onChange={(e) => setInstagram(e.currentTarget.value)} />
        <Text size="xs" c="dimmed">
          Endereço, documentos e o resto você completa depois na ficha do contato.
        </Text>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={create} loading={busy} disabled={name.trim().length < 2}>
            Criar contato
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Só http(s): o dado pode ter sido gravado por outro caminho (ex.: "javascript:..."). */
function safeWebUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}
