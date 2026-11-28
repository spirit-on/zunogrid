import { Alert, Button, Center, Container, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  ATTACHMENT_MAX_BYTES,
  DEFAULT_FORM_THEME,
  formatBytes,
  isAllowedAttachment,
  type FormField,
  type PublicForm,
  type PublicFormAnswer,
  type PublicFormAnswers,
  type PublicFormFile,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { FormFields, formErrors } from '../../apps/forms/FormFields';
import { readBase64 } from '../../components/attachments/files';
import { EntityAvatar } from '../../components/EntityAvatar';
import { FormCover, FormFooter, FormPage, headCardClass } from '../../apps/forms/FormChrome';
import { AppFooter } from '../../components/legal/AppFooter';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; form: PublicForm } | { status: 'sent'; form: PublicForm };

/**
 * Formulário público (#/formulario/:token): o cliente abre pelo link, sem login. Mostra só o nome e o logo da
 * organização e as perguntas do modelo.
 */
export function PublicFormPage() {
  const { token = '' } = useParams();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [answers, setAnswers] = useState<PublicFormAnswers>({});
  const [files, setFiles] = useState<Record<string, PublicFormFile[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getPublicForm(token).then(
      (form) => setState({ status: 'ready', form }),
      (err) => setState({ status: 'error', message: errorMessage(err) }),
    );
  }, [token]);

  if (state.status === 'loading') {
    return (
      <Center mih="100dvh">
        <Loader />
      </Center>
    );
  }
  if (state.status === 'error') return <Shell>{<Message icon="error" title="Formulário indisponível" text={state.message} />}</Shell>;

  const { form } = state;
  function again() {
    setAnswers({});
    setFiles({});
    setErrors({});
    setState({ status: 'ready', form });
  }

  if (state.status === 'sent' || form.status === 'ANSWERED') {
    return (
      <Shell form={form}>
        <Message icon="ok" title="Obrigado!" text={`Recebemos suas respostas. A equipe da ${form.organizationName} vai seguir daqui.`} />
        {state.status === 'sent' && form.reusable && (
          <Center>
            <Button variant="subtle" onClick={again}>
              Enviar outra resposta
            </Button>
          </Center>
        )}
      </Shell>
    );
  }
  if (form.status !== 'OPEN') {
    const text =
      form.status === 'CLOSED'
        ? 'Este formulário não está aceitando respostas agora.'
        : `${form.status === 'EXPIRED' ? 'Este link expirou.' : 'Este link foi cancelado.'} Peça um novo a quem enviou.`;
    return (
      <Shell form={form}>
        <Message icon="error" title="Formulário fechado" text={text} />
      </Shell>
    );
  }

  const set = (id: string, value: PublicFormAnswer) => {
    setAnswers((a) => ({ ...a, [id]: value }));
    if (errors[id]) setErrors(({ [id]: _, ...rest }) => (void _, rest));
  };

  const upload = async (field: FormField, file: File) => {
    setError(null);
    if (!isAllowedAttachment(file.name)) return setErrors((e) => ({ ...e, [field.id]: `${file.name}: tipo de arquivo não aceito.` }));
    if (file.size > ATTACHMENT_MAX_BYTES) return setErrors((e) => ({ ...e, [field.id]: `${file.name} passa de ${formatBytes(ATTACHMENT_MAX_BYTES)}.` }));
    setUploading(field.id);
    try {
      const sent = await api.uploadPublicFormFile(token, { fieldId: field.id, name: file.name, mimeType: file.type || 'application/octet-stream', data: await readBase64(file) });
      const list = [...(files[field.id] ?? []), sent];
      setFiles((f) => ({ ...f, [field.id]: list }));
      set(field.id, list.map((x) => x.id));
    } catch (err) {
      setErrors((e) => ({ ...e, [field.id]: errorMessage(err) }));
    } finally {
      setUploading(null);
    }
  };

  const removeFile = (field: FormField, id: string) => {
    const list = (files[field.id] ?? []).filter((x) => x.id !== id);
    setFiles((f) => ({ ...f, [field.id]: list }));
    set(field.id, list.map((x) => x.id));
  };

  const submit = async () => {
    const found = formErrors(form.fields, answers);
    setErrors(found);
    const first = form.fields.find((f) => found[f.id]);
    if (first) {
      document.getElementById(`campo-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSending(true);
    setError(null);
    try {
      await api.submitPublicForm(token, answers);
      setState({ status: 'sent', form });
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <Shell form={form}>
      <Stack gap="lg">
        {form.description && <Text c="dimmed">{form.description}</Text>}
        <FormFields
          fields={form.fields}
          answers={answers}
          errors={errors}
          files={files}
          uploading={uploading}
          onChange={set}
          onUpload={(field, file) => void upload(field, file)}
          onRemoveFile={removeFile}
        />
        {error && (
          <Alert color="red" variant="light" role="alert">
            {error}
          </Alert>
        )}
        <Button size="lg" onClick={submit} loading={sending} disabled={!!uploading} fullWidth>
          Enviar respostas
        </Button>
        <Text size="xs" c="dimmed" ta="center">
          Suas respostas vão só para a {form.organizationName}.
          {form.expiresAt && ` Este link vale até ${new Date(form.expiresAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })}.`}
        </Text>
      </Stack>
    </Shell>
  );
}

/** Página no tema do formulário: capa, cartão com a faixa colorida e o rodapé (estreita, para leitura). */
function Shell({ form, children }: { form?: PublicForm; children: ReactNode }) {
  return (
    <FormPage theme={form?.theme ?? DEFAULT_FORM_THEME}>
      <Container size={680} px={{ base: 'sm', sm: 'md' }} py={{ base: 'md', sm: 40 }}>
        {form?.cover && (
          <div style={{ marginBottom: 12 }}>
            <FormCover src={form.cover} />
          </div>
        )}
        <Paper radius="sm" p={{ base: 'md', sm: 'xl' }} withBorder className={headCardClass}>
          {form && (
            <Group gap="sm" wrap="nowrap" mb="lg">
              <EntityAvatar entity={{ key: form.organizationName, name: form.organizationName, logo: form.organizationLogo }} size={44} />
              <div style={{ minWidth: 0 }}>
                <Text size="sm" c="dimmed" truncate>
                  {form.organizationName}
                </Text>
                <Title order={1} size="h3">
                  {form.title}
                </Title>
              </div>
            </Group>
          )}
          {children}
        </Paper>
        {form ? <FormFooter organizationName={form.organizationName} reportRef={form.title} /> : <AppFooter />}
      </Container>
    </FormPage>
  );
}

function Message({ icon, title, text }: { icon: 'ok' | 'error'; title: string; text: string }) {
  return (
    <Stack align="center" gap="sm" py="xl" ta="center">
      {icon === 'ok' ? <IconCircleCheck size={48} color="var(--mantine-color-teal-6)" /> : <IconAlertTriangle size={48} color="var(--mantine-color-orange-6)" />}
      <Title order={2} size="h3">
        {title}
      </Title>
      <Text c="dimmed">{text}</Text>
    </Stack>
  );
}
