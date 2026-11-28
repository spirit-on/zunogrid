import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Modal,
  Progress,
  SegmentedControl,
  Stack,
  Switch,
  Table,
  Text,
  Title,
} from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconPaperclip,
  IconTrash,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import type {
  FormAnswer,
  FormAnswerFile,
  FormField,
  FormResponse,
  FormTemplate,
} from "@smarthub/shared";
import { api, errorMessage } from "../../api";
import { useSession } from "../../auth/useAuth";
import { saveBlob, saveToDevice } from "../../components/attachments/files";
import { useOrg } from "../../orgs/OrgLayout";
import { useAppRole } from "../../orgs/useAppRole";
import { DEFAULT_SCALE, isGridField } from "@smarthub/shared";
import { hasOptions } from "./QuestionCard";
import classes from "./forms.module.css";

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split("-").reverse().join("/")
    : value;

/** Perguntas para o resumo e o CSV: as atuais e, no fim, as que só existem em respostas antigas. */
function columnsOf(
  fields: FormField[],
  responses: FormResponse[],
): { id: string; label: string; field: FormField | null }[] {
  const columns = fields
    .filter((f) => f.type !== "section")
    .map((f) => ({ id: f.id, label: f.label, field: f as FormField | null }));
  const known = new Set(columns.map((c) => c.id));
  for (const r of responses) {
    for (const a of r.answers) {
      if (!known.has(a.fieldId)) {
        known.add(a.fieldId);
        columns.push({ id: a.fieldId, label: a.label, field: null });
      }
    }
  }
  return columns;
}

const answerOf = (r: FormResponse, id: string): FormAnswer | undefined =>
  r.answers.find((a) => a.fieldId === id);
const display = (a: FormAnswer | undefined) =>
  a ? (a.type === "date" ? dateOnly(a.value) : a.value) : "";

function toCsv(
  columns: { id: string; label: string }[],
  responses: FormResponse[],
): string {
  // Respostas vêm de gente anônima: texto começando com = + - @ viraria fórmula no Excel. O apóstrofo neutraliza.
  const cell = (raw: string) => {
    const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const head = ["Enviado em", "Origem", ...columns.map((c) => c.label)];
  const rows = responses.map((r) => [
    dateTime.format(new Date(r.submittedAt)),
    r.deal ? `Oportunidade: ${r.deal.title}` : "Link aberto",
    ...columns.map((c) => display(answerOf(r, c.id))),
  ]);
  // Ponto e vírgula e BOM: o Excel em português abre direto, com acentos.
  return (
    "﻿" + [head, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")
  );
}

/** Aba Respostas do formulário: resumo (gráficos) ou uma a uma, e o CSV. */
export function FormResponsesView({
  form,
  onFormChange,
}: {
  form: FormTemplate;
  onFormChange(form: FormTemplate): void;
}) {
  const { token } = useSession();
  const { org } = useOrg();
  const forms = useAppRole('formularios');
  const [responses, setResponses] = useState<FormResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"summary" | "single">("summary");
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api
      .listFormResponses(token, form.id)
      .then(setResponses, (err) => setError(errorMessage(err)));
  }, [token, form.id]);

  const columns = useMemo(
    () => columnsOf(form.fields, responses ?? []),
    [form.fields, responses],
  );

  const toggle = async (accepting: boolean) => {
    setBusy(true);
    try {
      onFormChange(await api.setFormAccepting(token, form.id, accepting));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const download = async (file: FormAnswerFile) => {
    try {
      const data = await api.downloadAttachment(token, file.id);
      saveToDevice(data.name, data.mimeType, data.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const remove = async (response: FormResponse) => {
    setBusy(true);
    try {
      await api.deleteFormResponse(token, response.id);
      const next = (responses ?? []).filter((r) => r.id !== response.id);
      setResponses(next);
      setIndex((i) => Math.min(i, Math.max(0, next.length - 1)));
      onFormChange({ ...form, responseCount: next.length });
      setConfirming(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const fileList = (files: FormAnswerFile[]) => (
    <Group gap="xs">
      {files.map((file) => (
        <Button
          key={file.id}
          variant="default"
          leftSection={<IconPaperclip size={16} />}
          onClick={() => void download(file)}
        >
          {file.name}
        </Button>
      ))}
    </Group>
  );

  if (responses === null) {
    return error ? (
      <Alert color="red" variant="light">
        {error}
      </Alert>
    ) : (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  const current = responses[index];

  return (
    <Stack gap="md">
      <Card withBorder radius="sm">
        <Stack gap="sm">
          <Group justify="space-between" gap="sm">
            <Title order={2} size="h3">
              {responses.length} resposta{responses.length === 1 ? "" : "s"}
            </Title>
            <Button
              variant="default"
              leftSection={<IconDownload size={16} />}
              disabled={!responses.length}
              onClick={() =>
                saveBlob(
                  `${form.name} - respostas.csv`,
                  new Blob([toCsv(columns, responses)], {
                    type: "text/csv;charset=utf-8",
                  }),
                )
              }
            >
              Baixar CSV
            </Button>
          </Group>
          <Switch
            size="md"
            label="Aceitando respostas pelo link aberto"
            checked={form.acceptingResponses}
            disabled={busy || !forms.can('EDITOR')}
            onChange={(e) => void toggle(e.currentTarget.checked)}
          />
          {responses.length > 0 && (
            <SegmentedControl
              fullWidth
              value={view}
              onChange={(v) => setView(v as "summary" | "single")}
              data={[
                { value: "summary", label: "Resumo" },
                { value: "single", label: "Uma a uma" },
              ]}
            />
          )}
        </Stack>
      </Card>
      {error && (
        <Alert
          color="red"
          variant="light"
          withCloseButton
          onClose={() => setError(null)}
        >
          {error}
        </Alert>
      )}

      {responses.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Nenhuma resposta ainda.{" "}
          {form.acceptingResponses
            ? "Compartilhe o link para começar."
            : "Abra o link em Compartilhar para receber respostas."}
        </Text>
      )}

      {responses.length > 0 && view === "summary" && (
        <div className={classes.summaryGrid}>
          {columns.map((column) => {
            const answers = responses
              .map((r) => answerOf(r, column.id))
              .filter((a): a is FormAnswer => !!a && !!a.value);
            const field = column.field;
            return (
              <Card
                key={column.id}
                withBorder
                radius="sm"
                data-summary={column.label}
              >
                <Text fw={600}>{column.label}</Text>
                <Text size="xs" c="dimmed" mb="sm">
                  {answers.length} resposta{answers.length === 1 ? "" : "s"}
                </Text>
                {field && (field.type === "scale" || field.type === "rating") && answers.length ? (
                  <ScaleSummary field={field} answers={answers} />
                ) : field && isGridField(field.type) && answers.length ? (
                  <GridSummary field={field} answers={answers} />
                ) : field && hasOptions(field.type) && !isGridField(field.type) ? (
                  <div className={classes.bars}>
                    {field.options.map((option) => {
                      const count = answers.filter((a) =>
                        field.type === "multi"
                          ? a.value.split(", ").includes(option)
                          : a.value === option,
                      ).length;
                      const pct = answers.length
                        ? Math.round((count / answers.length) * 100)
                        : 0;
                      return (
                        <div key={option}>
                          <Group justify="space-between" gap="xs" wrap="nowrap">
                            <Text size="sm" truncate>
                              {option}
                            </Text>
                            <Text size="sm" c="dimmed" style={{ flex: "none" }}>
                              {count} · {pct}%
                            </Text>
                          </Group>
                          <Progress color="var(--mantine-primary-color-filled)"
                            value={pct}
                            size="lg"
                            radius="sm"
                            aria-label={`${option}: ${pct}%`}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : answers.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Ninguém respondeu.
                  </Text>
                ) : answers[0]!.type === "file" ? (
                  fileList(answers.flatMap((a) => a.files ?? []).slice(0, 10))
                ) : (
                  <ul className={classes.answerList}>
                    {answers.slice(0, 8).map((a, i) => (
                      <li key={i}>{display(a)}</li>
                    ))}
                    {answers.length > 8 && (
                      <Text
                        size="xs"
                        c="dimmed"
                        component="li"
                        style={{ background: "none" }}
                      >
                        e mais {answers.length - 8}. Veja todas em "Uma a uma"
                        ou no CSV.
                      </Text>
                    )}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {current && view === "single" && (
        <Card withBorder radius="sm">
          <Group justify="space-between" gap="xs" mb="md" wrap="nowrap">
            <Group gap={4} wrap="nowrap">
              <ActionIcon
                variant="default"
                size={42}
                aria-label="Resposta anterior"
                disabled={index === 0}
                onClick={() => setIndex(index - 1)}
              >
                <IconChevronLeft size={18} />
              </ActionIcon>
              <Text size="sm" px="xs" style={{ whiteSpace: "nowrap" }}>
                {index + 1} de {responses.length}
              </Text>
              <ActionIcon
                variant="default"
                size={42}
                aria-label="Próxima resposta"
                disabled={index === responses.length - 1}
                onClick={() => setIndex(index + 1)}
              >
                <IconChevronRight size={18} />
              </ActionIcon>
            </Group>
            {forms.can('ADMIN') && (
              <ActionIcon
                variant="subtle"
                color="red"
                size={42}
                aria-label="Excluir esta resposta"
                onClick={() => setConfirming(true)}
              >
                <IconTrash size={18} />
              </ActionIcon>
            )}
          </Group>
          <Group gap="xs" mb="md">
            <Text size="sm" c="dimmed">
              {dateTime.format(new Date(current.submittedAt))}
            </Text>
            {current.deal ? (
              <Badge
                variant="light"
                color="grape"
                component={Link}
                to={`/o/${org.key}/crm/${current.deal.id}`}
                style={{ cursor: "pointer" }}
              >
                CRM: {current.deal.title}
              </Badge>
            ) : (
              <Badge variant="light" color="gray">
                Link aberto
              </Badge>
            )}
          </Group>
          <dl className={classes.answers} data-wide>
            {columns.map((column) => {
              const answer = answerOf(current, column.id);
              return (
                <div key={column.id}>
                  <dt>{column.label}</dt>
                  <dd>
                    {answer?.files?.length
                      ? fileList(answer.files)
                      : display(answer) || (
                          <Text span c="dimmed">
                            —
                          </Text>
                        )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {current.deal && (
            <Anchor
              component={Link}
              to={`/o/${org.key}/crm/${current.deal.id}`}
              size="sm"
              mt="md"
              display="inline-block"
            >
              Abrir a oportunidade
            </Anchor>
          )}
        </Card>
      )}

      <Modal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title="Excluir resposta?"
        centered
        radius="sm"
        closeButtonProps={{ className: "touch-target", "aria-label": "Fechar" }}
      >
        <Stack gap="md">
          <Text size="sm">
            {current?.deal
              ? "Ela sai daqui; na oportunidade do CRM continua registrada."
              : "A resposta e os arquivos enviados com ela são apagados. Não dá para desfazer."}
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button
              color="red"
              loading={busy}
              onClick={() => current && void remove(current)}
            >
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

/** Escala e classificação: média e uma barra por nota. */
function ScaleSummary({ field, answers }: { field: FormField; answers: FormAnswer[] }) {
  const { min, max } = field.type === "rating" ? { min: 1, max: field.scale?.max ?? 5 } : (field.scale ?? DEFAULT_SCALE);
  const values = answers.map((a) => Number(a.value)).filter((n) => Number.isFinite(n));
  const average = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  return (
    <Stack gap={6}>
      <Text size="sm">
        Média <b>{average.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</b>{" "}
        <Text span c="dimmed" size="sm">
          de {max}
        </Text>
      </Text>
      <div className={classes.bars}>
        {Array.from({ length: max - min + 1 }, (_, i) => {
          const n = min + i;
          const count = values.filter((v) => v === n).length;
          const pct = values.length ? Math.round((count / values.length) * 100) : 0;
          return (
            <div key={n}>
              <Group justify="space-between" gap="xs" wrap="nowrap">
                <Text size="sm">{field.type === "rating" ? `${n} ★` : n}</Text>
                <Text size="sm" c="dimmed">
                  {count} · {pct}%
                </Text>
              </Group>
              <Progress value={pct} color="var(--mantine-primary-color-filled)" size="lg" radius="sm" aria-label={`${n}: ${pct}%`} />
            </div>
          );
        })}
      </div>
    </Stack>
  );
}

/** Grades: quantas vezes cada coluna foi marcada em cada linha (célula mais escura = mais marcada). */
function GridSummary({ field, answers }: { field: FormField; answers: FormAnswer[] }) {
  const rows = field.rows ?? [];
  const count = (row: string, column: string) =>
    answers.filter((a) => a.grid?.some((g) => g.row === row && g.values.includes(column))).length;
  const top = Math.max(1, ...rows.flatMap((r) => field.options.map((c) => count(r, c))));
  return (
    <Table.ScrollContainer minWidth={160 + field.options.length * 70} type="native">
      <Table fz="sm" verticalSpacing={4} withTableBorder withColumnBorders>
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {field.options.map((c) => (
              <Table.Th key={c} ta="center" fw={500}>
                {c}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r}>
              <Table.Td>{r}</Table.Td>
              {field.options.map((c) => {
                const n = count(r, c);
                return (
                  <Table.Td
                    key={c}
                    ta="center"
                    style={{ background: n ? `color-mix(in srgb, var(--mantine-primary-color-filled) ${Math.round((n / top) * 45)}%, transparent)` : undefined }}
                  >
                    {n}
                  </Table.Td>
                );
              })}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
