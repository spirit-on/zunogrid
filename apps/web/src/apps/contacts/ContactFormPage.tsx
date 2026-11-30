import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  FileButton,
  Group,
  Loader,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAt, IconBrandInstagram, IconMapPin, IconPhone, IconPlus, IconTrash, IconUserPlus, IconWorld, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { FlowActivityCard } from '../flow/FlowActivityCard';
import {
  BRAZIL_STATES,
  CONTACT_LIMITS,
  INSTAGRAM_PATTERN,
  cleanInstagram,
  documentError,
  formatCep,
  formatDocument,
  onlyDigits,
  type Contact,
  type ContactInput,
  type ContactKind,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { prepareLogo } from '../../entities/logo';
import { NotFound, useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { lookupCep } from './cep';
import { ContactAvatar } from './ContactAvatar';
import { toSummary, useContacts } from './ContactsLayout';
import classes from './contacts.module.css';

type FormValues = Omit<ContactInput, 'photo' | 'companyId' | 'followers'> & { companyId: string | null; followers: number | string };

const EMPTY: FormValues = {
  kind: 'PERSON',
  name: '',
  email: '',
  phone: '',
  extraPhones: [],
  instagram: '',
  followers: '',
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
};

/** Ficha do contato (#/o/:orgKey/contatos/novo e #/o/:orgKey/contatos/:contactId). */
export function ContactFormPage() {
  const { contactId } = useParams();
  const isNew = !contactId || contactId === 'novo';
  const { token } = useSession();
  const [loaded, setLoaded] = useState<{ status: 'loading' } | { status: 'ready'; contact: Contact | null } | { status: 'error'; message: string }>(
    isNew ? { status: 'ready', contact: null } : { status: 'loading' },
  );

  useEffect(() => {
    if (isNew) {
      setLoaded({ status: 'ready', contact: null });
      return;
    }
    let active = true;
    setLoaded({ status: 'loading' });
    api
      .getContact(token, contactId!)
      .then((contact) => active && setLoaded({ status: 'ready', contact }))
      .catch((err: unknown) => active && setLoaded({ status: 'error', message: errorMessage(err) }));
    return () => {
      active = false;
    };
  }, [isNew, contactId, token]);

  const { org } = useOrg();
  const { tags } = useContacts();
  // A ficha mostra os marcadores pelo nome: espera a lista de marcadores também.
  if (loaded.status === 'loading' || tags.state.status === 'loading') {
    return (
      <Center h="100dvh">
        <Loader />
      </Center>
    );
  }
  if (loaded.status === 'error') {
    return <NotFound title="Contato não encontrado" message={loaded.message} to={`/o/${org.key}/contatos`} action="Ver contatos" />;
  }
  return <ContactForm key={loaded.contact?.id ?? 'novo'} contact={loaded.contact} />;
}

function ContactForm({ contact }: { contact: Contact | null }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { token } = useSession();
  const { org } = useOrg();
  const role = useAppRole('contatos');
  /** Leitor: a ficha só mostra. */
  const canEdit = role.can('EDITOR');
  const { contacts, tags } = useContacts();
  const editing = !!contact;

  const [photo, setPhoto] = useState<string | null>(contact?.photo ?? null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [cepState, setCepState] = useState<'idle' | 'loading' | 'notfound'>('idle');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const tagList = tags.state.status === 'ready' ? tags.state.data : [];
  const all = contacts.state.status === 'ready' ? contacts.state.data : [];

  const form = useForm<FormValues>({
    initialValues: contact
      ? {
          ...EMPTY,
          ...contact,
          followers: contact.followers ?? '',
          document: contact.document ? formatDocument(contact.document) : '',
          zip: contact.zip ? formatCep(contact.zip) : '',
          tags: contact.tagIds.map((id) => tagList.find((t) => t.id === id)?.name).filter((n): n is string => !!n),
        }
      : { ...EMPTY, companyId: params.get('empresa') },
    validate: {
      name: (v) => (v.trim().length >= CONTACT_LIMITS.nameMin ? null : 'Informe o nome'),
      instagram: (v) => (!v.trim() || INSTAGRAM_PATTERN.test(cleanInstagram(v)) ? null : 'Use só o nome de usuário'),
      email: (v) => (!v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'E-mail inválido'),
      document: (v, values) => documentError(values.kind, v),
      zip: (v) => (!onlyDigits(v) || onlyDigits(v).length === 8 ? null : 'CEP deve ter 8 dígitos'),
      notes: (v) => (v.length <= CONTACT_LIMITS.notes ? null : `No máximo ${CONTACT_LIMITS.notes} caracteres`),
    },
  });
  const v = form.values;
  const isPerson = v.kind === 'PERSON';

  const companies = useMemo(
    () => all.filter((c) => c.kind === 'COMPANY' && c.id !== contact?.id).map((c) => ({ value: c.id, label: c.name })),
    [all, contact?.id],
  );
  const people = useMemo(() => (contact ? all.filter((c) => c.companyId === contact.id) : []), [all, contact]);

  const handleZip = async (value: string) => {
    const digits = onlyDigits(value).slice(0, 8);
    const masked = digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
    form.setFieldValue('zip', masked);
    setCepState('idle');
    if (digits.length !== 8) return;
    setCepState('loading');
    const address = await lookupCep(digits);
    if (!address) {
      setCepState('notfound');
      return;
    }
    setCepState('idle');
    form.setValues({
      street: address.street || form.getValues().street,
      district: address.district || form.getValues().district,
      city: address.city,
      state: address.state,
      country: 'Brasil',
    });
  };

  const handleDocument = (value: string) => {
    const digits = onlyDigits(value).slice(0, isPerson ? 11 : 14);
    form.setFieldValue('document', digits.length === (isPerson ? 11 : 14) ? formatDocument(digits) : digits);
  };

  const handlePhoto = async (file: File | null) => {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      setPhoto(await prepareLogo(file));
    } catch (err) {
      setPhotoError(errorMessage(err));
    } finally {
      setPhotoBusy(false);
    }
  };

  const submit = form.onSubmit(async (values) => {
    setSaving(true);
    setError(null);
    try {
      const input: ContactInput = {
        ...values,
        followers: typeof values.followers === 'number' ? values.followers : null,
        extraPhones: values.extraPhones.filter((p) => p.number.trim()),
        companyId: values.kind === 'PERSON' ? values.companyId : null,
        photo,
      };
      const saved = editing ? await api.updateContact(token, contact!.id, input) : await api.createContact(token, org.id, input);
      contacts.upsert(toSummary(saved));
      tags.reload(); // pode ter criado marcadores novos
      navigate(`/o/${org.key}/contatos`);
    } catch (err) {
      setError(errorMessage(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  });

  const remove = async () => {
    setDeleting(true);
    try {
      await api.deleteContact(token, contact!.id);
      contacts.reload(); // pessoas da empresa ficam sem empresa
      navigate(`/o/${org.key}/contatos`, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const changeKind = (kind: ContactKind) => {
    form.setFieldValue('kind', kind);
    form.setFieldValue('document', '');
    form.clearFieldError('document');
  };

  return (
    <GridPage
      left={
        <HeaderTitle
          back={{ to: `/o/${org.key}/contatos`, label: 'Contatos' }}
          icon={<EntityAvatar entity={org} size={28} />}
          title={org.name}
        />
      }
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          {error && (
            <Alert color="red" variant="light" role="alert">
              {error}
            </Alert>
          )}

          <fieldset disabled={!canEdit} className="read-only-set">
          <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
            <Stack gap="lg">
              {/* Identificação */}
              <Group align="flex-start" gap="md" wrap="nowrap">
                <Stack gap={4} align="center">
                  <FileButton onChange={handlePhoto} accept="image/png,image/jpeg,image/webp,image/svg+xml">
                    {(props) => (
                      <UnstyledButton {...props} className={classes.photo} aria-label={photo ? 'Trocar foto' : 'Adicionar foto'}>
                        {photoBusy ? (
                          <Center w={80} h={80}>
                            <Loader size="sm" />
                          </Center>
                        ) : (
                          <ContactAvatar contact={{ name: v.name, kind: v.kind }} photo={photo} size={80} />
                        )}
                        <span className={classes.photoHint}>{photo ? 'Trocar' : 'Foto'}</span>
                      </UnstyledButton>
                    )}
                  </FileButton>
                  {photo && (
                    <Anchor component="button" type="button" size="xs" c="red" onClick={() => setPhoto(null)} className="touch-target">
                      Remover
                    </Anchor>
                  )}
                </Stack>
                <Stack gap="sm" style={{ flex: 1, minWidth: 0 }}>
                  <SegmentedControl
                    value={v.kind}
                    onChange={(k) => changeKind(k as ContactKind)}
                    aria-label="Tipo de contato"
                    data={[
                      { value: 'PERSON', label: 'Pessoa' },
                      { value: 'COMPANY', label: 'Empresa' },
                    ]}
                    style={{ alignSelf: 'flex-start' }}
                  />
                  <TextInput
                    aria-label="Nome"
                    placeholder={isPerson ? 'Nome da pessoa' : 'Nome da empresa'}
                    size="lg"
                    autoFocus={!editing}
                    maxLength={CONTACT_LIMITS.name}
                    {...form.getInputProps('name')}
                  />
                </Stack>
              </Group>
              {photoError && (
                <Text size="sm" c="red">
                  {photoError}
                </Text>
              )}

              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <TextInput
                  label="E-mail"
                  type="email"
                  leftSection={<IconAt size={16} />}
                  placeholder="nome@empresa.com"
                  {...form.getInputProps('email')}
                />
                <TextInput
                  label="Telefone"
                  type="tel"
                  leftSection={<IconPhone size={16} />}
                  placeholder="+55 81 99999-0000"
                  maxLength={CONTACT_LIMITS.phone}
                  {...form.getInputProps('phone')}
                />
              </SimpleGrid>

              {v.extraPhones.map((_, index) => (
                <Group key={index} gap="sm" align="flex-end" wrap="nowrap">
                  <TextInput
                    label={index === 0 ? 'Rótulo' : undefined}
                    aria-label={`Rótulo do telefone ${index + 2}`}
                    placeholder="WhatsApp, Fixo…"
                    maxLength={CONTACT_LIMITS.phoneLabel}
                    style={{ flex: 2, minWidth: 0 }}
                    {...form.getInputProps(`extraPhones.${index}.label`)}
                  />
                  <TextInput
                    label={index === 0 ? 'Outro telefone' : undefined}
                    aria-label={`Telefone ${index + 2}`}
                    type="tel"
                    placeholder="+55 81 3333-0000"
                    maxLength={CONTACT_LIMITS.phone}
                    style={{ flex: 3, minWidth: 0 }}
                    {...form.getInputProps(`extraPhones.${index}.number`)}
                  />
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={42}
                    aria-label={`Remover telefone ${index + 2}`}
                    onClick={() => form.removeListItem('extraPhones', index)}
                  >
                    <IconX size={18} />
                  </ActionIcon>
                </Group>
              ))}
              {v.extraPhones.length < CONTACT_LIMITS.extraPhones && (
                <Button
                  variant="subtle"
                  leftSection={<IconPlus size={16} />}
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => form.insertListItem('extraPhones', { label: '', number: '' })}
                >
                  Adicionar telefone
                </Button>
              )}

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl" verticalSpacing="lg">
                {/* Coluna da esquerda: vínculo e documentos */}
                <Stack gap="sm">
                  <Text className={classes.section}>{isPerson ? 'Trabalho e documentos' : 'Documentos'}</Text>
                  {isPerson && (
                    <>
                      <Select
                        label="Empresa"
                        placeholder={companies.length ? 'Escolha a empresa' : 'Cadastre a empresa como contato primeiro'}
                        data={companies}
                        searchable
                        clearable
                        nothingFoundMessage="Nenhuma empresa com esse nome"
                        disabled={!companies.length && !v.companyId}
                        {...form.getInputProps('companyId')}
                      />
                      <TextInput label="Cargo" placeholder="Ex.: Diretora de Vendas" {...form.getInputProps('jobTitle')} />
                    </>
                  )}
                  <TextInput
                    label={isPerson ? 'CPF' : 'CNPJ'}
                    inputMode="numeric"
                    placeholder={isPerson ? '000.000.000-00' : '00.000.000/0000-00'}
                    {...form.getInputProps('document')}
                    onChange={(e) => handleDocument(e.currentTarget.value)}
                  />
                  {!isPerson && (
                    <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
                      <TextInput label="Inscrição estadual" {...form.getInputProps('stateRegistration')} />
                      <TextInput label="Inscrição municipal" {...form.getInputProps('municipalRegistration')} />
                    </SimpleGrid>
                  )}
                  <TextInput
                    label="Site"
                    leftSection={<IconWorld size={16} />}
                    placeholder="www.exemplo.com.br"
                    {...form.getInputProps('website')}
                  />
                  <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
                    <TextInput
                      label="Instagram"
                      leftSection={<IconBrandInstagram size={16} />}
                      placeholder="usuario"
                      {...form.getInputProps('instagram')}
                      onBlur={() => form.setFieldValue('instagram', cleanInstagram(form.getValues().instagram))}
                    />
                    <NumberInput
                      label="Seguidores"
                      min={0}
                      allowDecimal={false}
                      allowNegative={false}
                      thousandSeparator="."
                      decimalSeparator=","
                      {...form.getInputProps('followers')}
                    />
                  </SimpleGrid>
                  <TagsInput
                    label="Marcadores"
                    description="Escolha ou digite e tecle Enter para criar."
                    placeholder={v.tags.length ? '' : 'Ex.: Cliente, VIP, Fornecedor'}
                    data={tagList.map((t) => t.name)}
                    maxTags={CONTACT_LIMITS.tagsPerContact}
                    splitChars={[',']}
                    clearable
                    {...form.getInputProps('tags')}
                  />
                </Stack>

                {/* Coluna da direita: endereço */}
                <Stack gap="sm">
                  <Text className={classes.section}>Endereço</Text>
                  <TextInput
                    label="CEP"
                    inputMode="numeric"
                    placeholder="00000-000"
                    leftSection={<IconMapPin size={16} />}
                    rightSection={cepState === 'loading' ? <Loader size={16} /> : null}
                    description={cepState === 'notfound' ? 'CEP não encontrado. Preencha o endereço à mão.' : 'Preenche o endereço sozinho.'}
                    {...form.getInputProps('zip')}
                    onChange={(e) => handleZip(e.currentTarget.value)}
                  />
                  <TextInput label="Logradouro" placeholder="Rua, avenida…" {...form.getInputProps('street')} />
                  <SimpleGrid cols={2} spacing="sm">
                    <TextInput label="Número" {...form.getInputProps('number')} />
                    <TextInput label="Complemento" placeholder="Sala, apto…" {...form.getInputProps('complement')} />
                  </SimpleGrid>
                  <TextInput label="Bairro" {...form.getInputProps('district')} />
                  <Group gap="sm" grow wrap="nowrap" align="flex-start">
                    <TextInput label="Cidade" {...form.getInputProps('city')} style={{ flex: 3 }} />
                    <Select
                      label="UF"
                      data={[...BRAZIL_STATES]}
                      searchable
                      clearable
                      style={{ flex: 1, minWidth: 90 }}
                      {...form.getInputProps('state')}
                      value={v.state || null}
                      onChange={(s) => form.setFieldValue('state', s ?? '')}
                    />
                  </Group>
                  <TextInput label="País" {...form.getInputProps('country')} />
                </Stack>
              </SimpleGrid>

              <Textarea label="Notas" autosize minRows={3} maxRows={10} placeholder="Observações internas" {...form.getInputProps('notes')} />
            </Stack>
          </Card>
          </fieldset>

          {editing && contact && <FlowActivityCard contactId={contact.id} card />}

          {editing && !isPerson && (
            <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
              <Stack gap="sm">
                <Group justify="space-between" gap="sm">
                  <Text fw={600}>Pessoas de {contact!.name}</Text>
                  {canEdit && (
                    <Button
                      component={Link}
                      to={`/o/${org.key}/contatos/novo?empresa=${contact!.id}`}
                      variant="default"
                      leftSection={<IconUserPlus size={16} />}
                    >
                      Adicionar pessoa
                    </Button>
                  )}
                </Group>
                {people.length === 0 && (
                  <Text size="sm" c="dimmed">
                    Ninguém ligado a esta empresa ainda.
                  </Text>
                )}
                {people.map((p) => (
                  <UnstyledButton key={p.id} component={Link} to={`/o/${org.key}/contatos/${p.id}`} className={classes.mobileCard}>
                    <ContactAvatar contact={p} size={36} />
                    <div style={{ minWidth: 0 }}>
                      <Text fw={500} truncate>
                        {p.name}
                      </Text>
                      <Text size="sm" c="dimmed" truncate>
                        {[p.jobTitle, p.email || p.phone].filter(Boolean).join(' · ') || ' '}
                      </Text>
                    </div>
                  </UnstyledButton>
                ))}
              </Stack>
            </Card>
          )}

          <Group justify="space-between" gap="sm">
            {editing && role.can('ADMIN') ? (
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>
                Excluir
              </Button>
            ) : (
              <span />
            )}
            {canEdit ? (
              <Group gap="sm">
                <Button component={Link} to={`/o/${org.key}/contatos`} variant="default">
                  Descartar
                </Button>
                <Button type="submit" loading={saving} disabled={photoBusy}>
                  Salvar
                </Button>
              </Group>
            ) : (
              <Button component={Link} to={`/o/${org.key}/contatos`} variant="default">
                Voltar
              </Button>
            )}
          </Group>
        </Stack>
      </form>

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir contato?"
        centered
        radius="sm"
        closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
      >
        <Stack gap="md">
          <Text size="sm">
            {contact?.name} será excluído de {org.name}. Isso não pode ser desfeito.
            {people.length > 0 && ` As ${people.length} pessoa(s) ligadas a esta empresa ficam sem empresa.`}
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
