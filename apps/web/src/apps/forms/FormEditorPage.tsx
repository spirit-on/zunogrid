import {
  ActionIcon,
  Alert,
  AppShell,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Menu,
  Modal,
  Stack,
  Tabs,
  Text,
  Textarea,
  Tooltip,
} from "@mantine/core";
import {
  IconDots,
  IconEye,
  IconPalette,
  IconPhoto,
  IconPlus,
  IconSend,
  IconSeparatorHorizontal,
  IconTrash,
} from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router";
import {
  DEFAULT_FORM_THEME,
  FORM_LIMITS,
  isGridField,
  type FormField,
  type FormTemplate,
  type FormTemplateInput,
} from "@smarthub/shared";
import { api, errorMessage } from "../../api";
import { useSession } from "../../auth/useAuth";
import { AppHeader } from "../../components/AppHeader";
import { HeaderTitle } from "../../components/HeaderTitle";
import { useOrg } from "../../orgs/OrgLayout";
import { useAppRole } from "../../orgs/useAppRole";
import { AppIcon } from "../AppIcon";
import { FormResponsesView } from "./FormResponsesView";
import { PreviewModal } from "./PreviewModal";
import { QuestionCard, hasOptions, questionProblem } from "./QuestionCard";
import { ShareModal } from "./ShareModal";
import { EditorAside } from "./EditorAside";
import { FormCover } from "./FormChrome";
import { themeVars } from "./theme";
import { ThemeDrawer } from "./ThemeDrawer";
import classes from "./forms.module.css";
import { AppFooter } from "../../components/legal/AppFooter";

/** Id novo de pergunta (começa com letra, como o servidor exige). */
const newFieldId = () =>
  `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const blankQuestion = (): FormField => ({
  id: newFieldId(),
  type: "short",
  label: "",
  help: "",
  required: false,
  options: [],
});
const blankSection = (): FormField => ({ ...blankQuestion(), type: "section" });
const BLANK: FormTemplateInput = { name: "", description: "", fields: [], theme: DEFAULT_FORM_THEME, cover: null };
const inputOf = (t: FormTemplate): FormTemplateInput => ({
  name: t.name,
  description: t.description,
  fields: t.fields,
  theme: t.theme,
  cover: t.cover,
});
/** Deixa no campo só o que vale para o tipo dele (trocar de tipo no editor guarda o resto até salvar). */
function cleanField(f: FormField): FormField {
  const clean = (list: string[]) => [...new Set(list.map((o) => o.trim()).filter(Boolean))];
  const out: FormField = {
    id: f.id,
    type: f.type,
    label: f.label.trim(),
    help: f.help.trim(),
    required: f.type === "section" ? false : f.required,
    options: hasOptions(f.type) ? clean(f.options) : [],
  };
  if (isGridField(f.type)) out.rows = clean(f.rows ?? []);
  if ((f.type === "scale" || f.type === "rating") && f.scale) {
    out.scale = { ...f.scale, minLabel: f.scale.minLabel.trim(), maxLabel: f.scale.maxLabel.trim() };
  }
  return out;
}
const sameInput = (a: FormTemplateInput, b: FormTemplateInput) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Editor (#/o/:orgKey/formularios/:formId; "novo" = criar), no jeito do Google Forms. */
export function FormEditorPage() {
  const { formId = "novo" } = useParams();
  const navigate = useNavigate();
  const { token } = useSession();
  const { org } = useOrg();
  /** Leitor: vê as perguntas (campos desabilitados) e as respostas, sem salvar nem mudar tema ou link. */
  const canEdit = useAppRole('formularios').can('EDITOR');
  const isNew = formId === "novo";
  const list = `/o/${org.key}/formularios`;

  const [form, setForm] = useState<FormTemplate | null>(null);
  const [saved, setSaved] = useState<FormTemplateInput | null>(
    isNew ? BLANK : null,
  );
  const [value, setValue] = useState<FormTemplateInput | null>(() =>
    isNew ? { ...BLANK, fields: [blankQuestion()] } : null,
  );
  const [active, setActive] = useState<string | null>(null);
  const [tab, setTab] = useState<string>("perguntas");
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [theming, setTheming] = useState(false);

  useEffect(() => {
    if (isNew) {
      setActive((id) => id ?? value?.fields[0]?.id ?? null);
      return;
    }
    api.listFormTemplates(token, org.id).then(
      (all) => {
        const found = all.find((t) => t.id === formId);
        if (!found) return setError("Formulário não encontrado.");
        const input = inputOf(found);
        setForm(found);
        setSaved(input);
        setValue(input);
      },
      (err) => setError(errorMessage(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, formId, token, org.id]);

  const dirty = !!value && !!saved && !sameInput(value, saved);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
      [],
    ),
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const fields = value?.fields ?? [];
  const patch = (change: Partial<FormTemplateInput>) =>
    setValue((v) => v && { ...v, ...change });
  const patchField = (id: string, change: Partial<FormField>) =>
    patch({
      fields: fields.map((f) => (f.id === id ? { ...f, ...change } : f)),
    });
  const insertAfterActive = (field: FormField) => {
    const at = fields.findIndex((f) => f.id === active);
    const next = [...fields];
    next.splice(at < 0 ? next.length : at + 1, 0, field);
    patch({ fields: next });
    setActive(field.id);
    requestAnimationFrame(() =>
      document
        .querySelector("[data-active]")
        ?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  };
  const move = (index: number, delta: number) => {
    const next = [...fields];
    const target = index + delta;
    if (!next[target]) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    patch({ fields: next });
  };

  const save = async () => {
    if (!value) return;
    const invalid =
      value.name.trim().length < 2 ||
      fields.some((f) => questionProblem(f)) ||
      !fields.some((f) => f.type !== "section");
    if (invalid) {
      setShowErrors(true);
      setError(
        value.name.trim().length < 2
          ? "Dê um título ao formulário."
          : !fields.some((f) => f.type !== "section")
            ? "O formulário precisa de pelo menos uma pergunta."
            : "Algumas perguntas estão incompletas (marcadas em vermelho).",
      );
      const bad = fields.find((f) => questionProblem(f));
      if (bad) setActive(bad.id);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input: FormTemplateInput = {
        name: value.name.trim(),
        description: value.description.trim(),
        fields: fields.map(cleanField),
        theme: value.theme,
        cover: value.cover,
      };
      const result = await api.saveFormTemplate(
        token,
        org.id,
        isNew ? null : formId,
        input,
      );
      const stored = inputOf(result);
      setForm(result);
      setSaved(stored);
      setValue(stored);
      setShowErrors(false);
      dirtyRef.current = false;
      if (isNew) navigate(`${list}/${result.id}`, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await api.deleteFormTemplate(token, formId);
      dirtyRef.current = false;
      navigate(list);
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    } finally {
      setSaving(false);
    }
  };

  const title =
    value?.name.trim() || (isNew ? "Novo formulário" : "Formulário");

  return (
    <AppShell header={{ height: 56 }} padding={0}>
      <AppShell.Header>
        <AppHeader
          left={
            <HeaderTitle
              back={{ to: list, label: "Formulários" }}
              icon={<AppIcon app="formularios" size={28} />}
              title={title}
            />
          }
        />
      </AppShell.Header>
      <AppShell.Main
        className={classes.canvas}
        style={themeVars(value?.theme ?? DEFAULT_FORM_THEME)}
        data-tint={value?.theme.background === "tint" || undefined}
      >
        <div className={classes.bar}>
          <Container fluid px={{ base: "xs", sm: "md", lg: "xl" }}>
            <Group justify="space-between" gap="xs" py={4} style={{ rowGap: 4 }}>
              <Tabs
                value={tab}
                onChange={(v) => v && setTab(v)}
                classNames={{ tab: classes.tab, list: classes.tabList }}
              >
                <Tabs.List>
                  <Tabs.Tab value="perguntas">Perguntas</Tabs.Tab>
                  <Tabs.Tab value="respostas" disabled={!form}>
                    Respostas
                    {form?.responseCount ? ` (${form.responseCount})` : ""}
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs>
              <Group gap={4} wrap="nowrap" ml="auto">
                <Tooltip label="Tema e capa" withArrow>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={42}
                    aria-label="Tema e capa"
                    onClick={() => setTheming(true)}
                    disabled={!value || !canEdit}
                  >
                    <IconPalette size={20} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Visualizar" withArrow>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={42}
                    aria-label="Visualizar"
                    onClick={() => setPreviewing(true)}
                    disabled={!value}
                  >
                    <IconEye size={20} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip
                  label={
                    dirty || !form
                      ? "Salve antes de compartilhar"
                      : "Compartilhar"
                  }
                  withArrow
                >
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={42}
                    aria-label="Compartilhar"
                    onClick={() => setSharing(true)}
                    disabled={!form || dirty || !canEdit}
                  >
                    <IconSend size={20} />
                  </ActionIcon>
                </Tooltip>
                {form?.canDelete && (
                  <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={42}
                        aria-label="Mais ações"
                      >
                        <IconDots size={20} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item
                        color="red"
                        leftSection={<IconTrash size={16} />}
                        onClick={() => setConfirmDelete(true)}
                      >
                        Excluir formulário
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                )}
                {canEdit && (
                  <Button
                    onClick={save}
                    loading={saving}
                    disabled={!dirty && !isNew}
                    ml={4}
                  >
                    Salvar
                  </Button>
                )}
              </Group>
            </Group>
          </Container>
        </div>

        <Container fluid px={{ base: "xs", sm: "md", lg: "xl" }} py="lg">
          <div className={classes.editorGrid} data-aside={(!!value && tab === 'perguntas') || undefined}>
            <Stack gap="md" style={{ minWidth: 0 }}>
              {error && (
                <Alert
                  color="red"
                  variant="light"
                  role="alert"
                  withCloseButton
                  onClose={() => setError(null)}
                >
                  {error}
                </Alert>
              )}
              {!value ? (
                !error && (
                  <Center py="xl">
                    <Loader />
                  </Center>
                )
              ) : tab === "respostas" && form ? (
                <FormResponsesView form={form} onFormChange={setForm} />
              ) : (
                <fieldset disabled={!canEdit} className="read-only-set">
                  {value.cover ? (
                    <UnstyledCover src={value.cover} onEdit={() => setTheming(true)} />
                  ) : null}
                  <Card
                    withBorder
                    radius="sm"
                    className={classes.headCard}
                    onClick={() => setActive(null)}
                  >
                    <Stack gap="xs">
                      <Textarea
                        aria-label="Título do formulário"
                        placeholder="Título do formulário"
                        variant="unstyled"
                        autosize
                        minRows={1}
                        className={classes.title}
                        maxLength={FORM_LIMITS.name}
                        value={value.name}
                        error={
                          showErrors && value.name.trim().length < 2
                            ? "Dê um título ao formulário."
                            : undefined
                        }
                        onChange={(e) =>
                          patch({
                            name: e.currentTarget.value.replace(/\n/g, " "),
                          })
                        }
                      />
                      <Textarea
                        aria-label="Descrição do formulário"
                        placeholder="Descrição (aparece no topo, para quem responde)"
                        variant="unstyled"
                        autosize
                        minRows={1}
                        maxLength={FORM_LIMITS.description}
                        value={value.description}
                        onChange={(e) =>
                          patch({ description: e.currentTarget.value })
                        }
                      />
                      {!value.cover && (
                        <Button
                          variant="subtle"
                          color="gray"
                          size="compact-sm"
                          leftSection={<IconPhoto size={16} />}
                          style={{ alignSelf: "flex-start" }}
                          className="touch-target"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTheming(true);
                          }}
                        >
                          Adicionar capa
                        </Button>
                      )}
                    </Stack>
                  </Card>

                  {fields.map((field, index) => (
                    <QuestionCard
                      key={field.id}
                      field={field}
                      index={index}
                      total={fields.length}
                      active={active === field.id}
                      showErrors={showErrors}
                      onActivate={() => setActive(field.id)}
                      onChange={(change) => patchField(field.id, change)}
                      onMove={(delta) => move(index, delta)}
                      onDuplicate={() =>
                        insertAfterActive({
                          ...field,
                          id: newFieldId(),
                          options: [...field.options],
                          ...(field.rows ? { rows: [...field.rows] } : {}),
                          ...(field.scale ? { scale: { ...field.scale } } : {}),
                        })
                      }
                      onRemove={() => {
                        patch({
                          fields: fields.filter((f) => f.id !== field.id),
                        });
                        setActive(
                          fields[index + 1]?.id ??
                            fields[index - 1]?.id ??
                            null,
                        );
                      }}
                    />
                  ))}

                  <Group gap="sm">
                    <Button
                      variant="light"
                      color="var(--mantine-primary-color-filled)"
                      leftSection={<IconPlus size={18} />}
                      disabled={fields.length >= FORM_LIMITS.fields}
                      onClick={() => insertAfterActive(blankQuestion())}
                    >
                      Pergunta
                    </Button>
                    <Button
                      variant="subtle"
                      color="var(--mantine-primary-color-filled)"
                      leftSection={<IconSeparatorHorizontal size={18} />}
                      disabled={fields.length >= FORM_LIMITS.fields}
                      onClick={() => insertAfterActive(blankSection())}
                    >
                      Seção
                    </Button>
                    {form && (
                      <Text size="xs" c="dimmed" ml="auto">
                        {dirty
                          ? "Alterações não salvas"
                          : `Salvo${form.updatedByName ? ` por ${form.updatedByName}` : ""}`}
                      </Text>
                    )}
                  </Group>
                </fieldset>
              )}
            </Stack>
            {value && tab === "perguntas" && canEdit && (
              <EditorAside
                fields={fields}
                active={active}
                form={form}
                dirty={dirty}
                onPick={(id) => {
                  setActive(id);
                  requestAnimationFrame(() =>
                    document
                      .querySelector("[data-active]")
                      ?.scrollIntoView({ behavior: "smooth", block: "center" }),
                  );
                }}
                onShare={() => setSharing(true)}
              />
            )}
          </div>
        </Container>
        <AppFooter />
      </AppShell.Main>

      {value && (
        <PreviewModal
          opened={previewing}
          onClose={() => setPreviewing(false)}
          title={value.name}
          description={value.description}
          fields={value.fields}
          theme={value.theme}
          cover={value.cover}
        />
      )}
      {value && (
        <ThemeDrawer
          opened={theming}
          onClose={() => setTheming(false)}
          theme={value.theme}
          cover={value.cover}
          onTheme={(theme) => patch({ theme })}
          onCover={(cover) => patch({ cover })}
        />
      )}
      {form && (
        <ShareModal
          form={form}
          opened={sharing}
          onClose={() => setSharing(false)}
          onChange={setForm}
        />
      )}

      <Modal
        opened={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir formulário?"
        centered
        radius="sm"
        closeButtonProps={{ className: "touch-target", "aria-label": "Fechar" }}
      >
        <Stack gap="md">
          <Text size="sm">
            O formulário e as respostas do link aberto são apagados. Links já
            enviados pelo CRM continuam funcionando e as respostas deles ficam
            nas oportunidades.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </Button>
            <Button color="red" onClick={remove} loading={saving}>
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        title="Sair sem salvar?"
        centered
        radius="sm"
        closeButtonProps={{ className: "touch-target", "aria-label": "Fechar" }}
      >
        <Stack gap="md">
          <Text size="sm">
            As alterações neste formulário ainda não foram salvas.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => blocker.proceed?.()}>
              Sair sem salvar
            </Button>
            <Button onClick={() => blocker.reset?.()}>
              Continuar editando
            </Button>
          </Group>
        </Stack>
      </Modal>
    </AppShell>
  );
}

/** Capa no editor: tocar abre o painel de tema. */
function UnstyledCover({ src, onEdit }: { src: string; onEdit(): void }) {
  return (
    <Tooltip label="Trocar capa" withArrow>
      <button type="button" onClick={onEdit} aria-label="Trocar capa" style={{ all: "unset", cursor: "pointer", display: "block" }}>
        <FormCover src={src} />
      </button>
    </Tooltip>
  );
}
