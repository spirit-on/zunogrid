import {
  ActionIcon,
  Button,
  Card,
  Group,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Tooltip,
} from "@mantine/core";
import {
  IconAdjustmentsHorizontal,
  IconAlignLeft,
  IconGridDots,
  IconLayoutGrid,
  IconStar,
  IconArrowDown,
  IconArrowUp,
  IconAt,
  IconCalendar,
  IconCircleDot,
  IconCopy,
  IconFileUpload,
  IconHash,
  IconId,
  IconLetterT,
  IconPhone,
  IconPlus,
  IconSeparatorHorizontal,
  IconSquareCheck,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import {
  DEFAULT_SCALE,
  FORM_FIELD_TYPES,
  FORM_LIMITS,
  hasFormOptions,
  isGridField,
  type FormField,
  type FormFieldType,
} from "@smarthub/shared";
import classes from "./forms.module.css";

export const TYPE_ICONS: Record<FormFieldType, ReactNode> = {
  short: <IconLetterT size={16} />,
  long: <IconAlignLeft size={16} />,
  email: <IconAt size={16} />,
  phone: <IconPhone size={16} />,
  number: <IconHash size={16} />,
  date: <IconCalendar size={16} />,
  document: <IconId size={16} />,
  choice: <IconCircleDot size={16} />,
  multi: <IconSquareCheck size={16} />,
  scale: <IconAdjustmentsHorizontal size={16} />,
  rating: <IconStar size={16} />,
  grid: <IconGridDots size={16} />,
  checkgrid: <IconLayoutGrid size={16} />,
  file: <IconFileUpload size={16} />,
  section: <IconSeparatorHorizontal size={16} />,
};

export const hasOptions = hasFormOptions;

/** Campos extras ao trocar o tipo (o que não serve para o tipo novo sai ao salvar). */
export function retype(field: FormField, type: FormFieldType): Partial<FormField> {
  const change: Partial<FormField> = { type, required: type === "section" ? false : field.required };
  if (hasOptions(type) && !field.options.length) change.options = isGridField(type) ? ["Coluna 1", "Coluna 2"] : ["Opção 1"];
  if (isGridField(type) && !field.rows?.length) change.rows = ["Linha 1"];
  if (type === "scale") change.scale = { ...DEFAULT_SCALE, ...field.scale, min: field.scale?.min === 0 ? 0 : 1 };
  if (type === "rating") change.scale = { ...DEFAULT_SCALE, max: Math.max(3, field.scale?.max ?? 5) };
  return change;
}

/** Problema que impede salvar (o servidor confere de novo). */
export function questionProblem(field: FormField): string | null {
  if (!field.label.trim())
    return field.type === "section"
      ? "Dê um título à seção."
      : "Escreva a pergunta.";
  if (isGridField(field.type)) {
    if (!(field.rows ?? []).some((r) => r.trim())) return "Coloque pelo menos 1 linha.";
    if (field.options.filter((o) => o.trim()).length < 2) return "Coloque pelo menos 2 colunas.";
    return null;
  }
  if (
    hasOptions(field.type) &&
    field.options.filter((o) => o.trim()).length < 2
  )
    return "Coloque pelo menos 2 opções.";
  return null;
}

const PLACEHOLDER: Partial<Record<FormFieldType, string>> = {
  short: "Resposta curta",
  long: "Resposta longa",
  email: "nome@empresa.com",
  phone: "(00) 00000-0000",
  number: "Número",
  date: "dd/mm/aaaa",
  document: "CPF ou CNPJ",
  file: "O cliente envia um arquivo (até 10 MB)",
};

interface QuestionCardProps {
  field: FormField;
  index: number;
  total: number;
  active: boolean;
  showErrors: boolean;
  onActivate(): void;
  onChange(change: Partial<FormField>): void;
  onMove(delta: number): void;
  onDuplicate(): void;
  onRemove(): void;
}

export function QuestionCard({
  field,
  index,
  total,
  active,
  showErrors,
  onActivate,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: QuestionCardProps) {
  const n = index + 1;
  const problem = questionProblem(field);
  const isSection = field.type === "section";

  if (!active) {
    return (
      <Card
        withBorder
        radius="sm"
        className={classes.question}
        data-invalid={showErrors && problem ? true : undefined}
        data-field={n}
        onClick={onActivate}
        onKeyDown={(e) =>
          (e.key === "Enter" || e.key === " ") &&
          (e.preventDefault(), onActivate())
        }
        role="button"
        tabIndex={0}
        aria-label={`Editar ${isSection ? "seção" : "pergunta"} ${n}: ${field.label || "sem título"}`}
      >
        <Stack gap={8}>
          <Text fw={isSection ? 700 : 500} size={isSection ? "lg" : undefined}>
            {field.label || (
              <Text span c="dimmed">
                {isSection ? "Seção sem título" : "Pergunta sem título"}
              </Text>
            )}
            {field.required && (
              <Text span c="red">
                {" "}
                *
              </Text>
            )}
          </Text>
          {field.help && (
            <Text size="sm" c="dimmed" lineClamp={2}>
              {field.help}
            </Text>
          )}
          {field.type === "scale" || field.type === "rating" ? (
            <ScalePreview field={field} />
          ) : isGridField(field.type) ? (
            <Text size="sm" c="dimmed">
              Grade: {(field.rows ?? []).length} linha{(field.rows ?? []).length === 1 ? "" : "s"} × {field.options.length} coluna
              {field.options.length === 1 ? "" : "s"}
            </Text>
          ) : hasOptions(field.type) ? (
            <Stack gap={6}>
              {field.options.map((option, i) => (
                <Group key={i} gap="xs" wrap="nowrap">
                  <span
                    className={classes.optionMark}
                    data-square={field.type === "multi" || undefined}
                  />
                  <Text size="sm">
                    {option || (
                      <Text span c="dimmed">
                        Opção {i + 1}
                      </Text>
                    )}
                  </Text>
                </Group>
              ))}
            </Stack>
          ) : (
            !isSection && (
              <Text
                size="sm"
                c="dimmed"
                style={{
                  borderBottom: "1px dotted var(--mantine-color-gray-4)",
                  paddingBottom: 4,
                  maxWidth: 320,
                }}
              >
                {PLACEHOLDER[field.type]}
              </Text>
            )
          )}
          {showErrors && problem && (
            <Text size="sm" c="red">
              {problem}
            </Text>
          )}
        </Stack>
      </Card>
    );
  }

  const setOption = (i: number, value: string) =>
    onChange({ options: field.options.map((o, j) => (j === i ? value : o)) });

  return (
    <Card
      withBorder
      radius="sm"
      shadow="sm"
      className={classes.question}
      data-active
      data-field={n}
    >
      <Stack gap="sm">
        <Group gap="sm" align="flex-start" wrap="wrap">
          <Textarea
            aria-label={`${isSection ? "Título da seção" : "Pergunta"} ${n}`}
            placeholder={isSection ? "Título da seção" : "Pergunta"}
            variant="filled"
            autosize
            minRows={1}
            maxLength={FORM_LIMITS.label}
            value={field.label}
            onChange={(e) => onChange({ label: e.currentTarget.value })}
            error={
              showErrors && !field.label.trim()
                ? isSection
                  ? "Dê um título à seção."
                  : "Escreva a pergunta."
                : undefined
            }
            style={{ flex: "1 1 260px" }}
            data-autofocus
          />
          <Select
            aria-label={`Tipo da pergunta ${n}`}
            data={FORM_FIELD_TYPES.map((t) => ({
              value: t.value,
              label: t.label,
            }))}
            value={field.type}
            allowDeselect={false}
            leftSection={TYPE_ICONS[field.type]}
            renderOption={({ option }) => (
              <Group gap="xs" wrap="nowrap">
                {TYPE_ICONS[option.value as FormFieldType]}
                {option.label}
              </Group>
            )}
            onChange={(type) => type && onChange(retype(field, type as FormFieldType))}
            style={{ flex: "1 1 200px", maxWidth: 260 }}
            comboboxProps={{ withinPortal: true }}
          />
        </Group>
        <TextInput
          aria-label={`${isSection ? "Texto da seção" : "Ajuda da pergunta"} ${n}`}
          placeholder={
            isSection
              ? "Texto da seção (opcional)"
              : "Descrição ou dica (opcional)"
          }
          maxLength={FORM_LIMITS.help}
          value={field.help}
          onChange={(e) => onChange({ help: e.currentTarget.value })}
        />

        {field.type === "scale" && (
          <ScaleSettings field={field} n={n} onChange={onChange} />
        )}
        {field.type === "rating" && (
          <Group gap="sm" align="center">
            <Select
              label="Estrelas"
              data={["3", "4", "5", "6", "7", "8", "9", "10"]}
              value={String(field.scale?.max ?? 5)}
              allowDeselect={false}
              onChange={(v) => v && onChange({ scale: { ...DEFAULT_SCALE, max: Number(v) } })}
              w={120}
              comboboxProps={{ withinPortal: true }}
            />
            <ScalePreview field={field} />
          </Group>
        )}
        {isGridField(field.type) && (
          <div className={classes.gridEditor}>
            <ListEditor
              title="Linhas"
              items={field.rows ?? []}
              max={FORM_LIMITS.gridRows}
              placeholder={(i) => `Linha ${i + 1}`}
              ariaLabel={(i) => `Linha ${i + 1} da pergunta ${n}`}
              onChange={(rows) => onChange({ rows })}
            />
            <ListEditor
              title="Colunas"
              items={field.options}
              max={FORM_LIMITS.gridColumns}
              mark={field.type === "checkgrid" ? "square" : "circle"}
              placeholder={(i) => `Coluna ${i + 1}`}
              ariaLabel={(i) => `Coluna ${i + 1} da pergunta ${n}`}
              onChange={(options) => onChange({ options })}
            />
            {showErrors && problem && (
              <Text size="sm" c="red">
                {problem}
              </Text>
            )}
          </div>
        )}
        {hasOptions(field.type) && !isGridField(field.type) && (
          <Stack gap={6}>
            {field.options.map((option, i) => (
              <Group key={i} gap="xs" wrap="nowrap">
                <span
                  className={classes.optionMark}
                  data-square={field.type === "multi" || undefined}
                />
                <TextInput
                  aria-label={`Opção ${i + 1} da pergunta ${n}`}
                  placeholder={`Opção ${i + 1}`}
                  maxLength={FORM_LIMITS.option}
                  value={option}
                  onChange={(e) => setOption(i, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      field.options.length < FORM_LIMITS.options
                    ) {
                      e.preventDefault();
                      onChange({
                        options: [
                          ...field.options.slice(0, i + 1),
                          "",
                          ...field.options.slice(i + 1),
                        ],
                      });
                    }
                  }}
                  style={{ flex: 1 }}
                />
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size={42}
                  aria-label={`Tirar opção ${i + 1} da pergunta ${n}`}
                  disabled={field.options.length <= 1}
                  onClick={() =>
                    onChange({
                      options: field.options.filter((_, j) => j !== i),
                    })
                  }
                >
                  <IconX size={18} />
                </ActionIcon>
              </Group>
            ))}
            <Button
              variant="subtle"
              leftSection={<IconPlus size={16} />}
              style={{ alignSelf: "flex-start" }}
              disabled={field.options.length >= FORM_LIMITS.options}
              onClick={() => onChange({ options: [...field.options, ""] })}
            >
              Adicionar opção
            </Button>
            {showErrors && problem && (
              <Text size="sm" c="red">
                {problem}
              </Text>
            )}
          </Stack>
        )}
        {field.type === "file" && (
          <Text size="sm" c="dimmed">
            PDF, imagens, documentos e planilhas, até 10 MB cada.
          </Text>
        )}

        <Group
          justify="flex-end"
          gap={4}
          pt="xs"
          style={{ borderTop: "1px solid var(--mantine-color-default-border)" }}
        >
          <Tooltip label="Subir" withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={42}
              aria-label={`Subir pergunta ${n}`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <IconArrowUp size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Descer" withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={42}
              aria-label={`Descer pergunta ${n}`}
              disabled={index === total - 1}
              onClick={() => onMove(1)}
            >
              <IconArrowDown size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Duplicar" withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={42}
              aria-label={`Duplicar pergunta ${n}`}
              onClick={onDuplicate}
            >
              <IconCopy size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Excluir" withArrow>
            <ActionIcon
              variant="subtle"
              color="red"
              size={42}
              aria-label={`Excluir pergunta ${n}`}
              disabled={total <= 1}
              onClick={onRemove}
            >
              <IconTrash size={18} />
            </ActionIcon>
          </Tooltip>
          {!isSection && (
            <Switch
              label="Obrigatória"
              labelPosition="left"
              ml="sm"
              size="md"
              checked={field.required}
              onChange={(e) => onChange({ required: e.currentTarget.checked })}
            />
          )}
        </Group>
      </Stack>
    </Card>
  );
}

/** Miniatura da escala (números) ou da classificação (estrelas), no cartão fechado. */
function ScalePreview({ field }: { field: FormField }) {
  const { min, max, minLabel, maxLabel } = field.scale ?? DEFAULT_SCALE;
  if (field.type === "rating") {
    return (
      <Group gap={2} c="dimmed" aria-label={`${max} estrelas`}>
        {Array.from({ length: max }, (_, i) => (
          <IconStar key={i} size={20} />
        ))}
      </Group>
    );
  }
  return (
    <Group gap="xs" wrap="wrap" c="dimmed">
      {minLabel && <Text size="sm">{minLabel}</Text>}
      {Array.from({ length: max - min + 1 }, (_, i) => (
        <span key={i} className={classes.scaleDot}>
          {min + i}
        </span>
      ))}
      {maxLabel && <Text size="sm">{maxLabel}</Text>}
    </Group>
  );
}

function ScaleSettings({ field, n, onChange }: { field: FormField; n: number; onChange(change: Partial<FormField>): void }) {
  const scale = field.scale ?? DEFAULT_SCALE;
  const set = (change: Partial<typeof scale>) => onChange({ scale: { ...scale, ...change } });
  return (
    <Stack gap="sm">
      <Group gap="xs" align="flex-end">
        <Select
          label="De"
          aria-label={`Início da escala da pergunta ${n}`}
          data={["0", "1"]}
          value={String(scale.min)}
          allowDeselect={false}
          onChange={(v) => v && set({ min: Number(v) })}
          w={90}
          comboboxProps={{ withinPortal: true }}
        />
        <Text pb={10}>a</Text>
        <Select
          label="Até"
          aria-label={`Fim da escala da pergunta ${n}`}
          data={["2", "3", "4", "5", "6", "7", "8", "9", "10"]}
          value={String(scale.max)}
          allowDeselect={false}
          onChange={(v) => v && set({ max: Number(v) })}
          w={90}
          comboboxProps={{ withinPortal: true }}
        />
      </Group>
      <Group gap="sm" grow preventGrowOverflow={false} wrap="wrap">
        <TextInput
          label={`Rótulo do ${scale.min} (opcional)`}
          placeholder="Ex.: Nada provável"
          maxLength={FORM_LIMITS.scaleLabel}
          value={scale.minLabel}
          onChange={(e) => set({ minLabel: e.currentTarget.value })}
          style={{ flex: "1 1 200px" }}
        />
        <TextInput
          label={`Rótulo do ${scale.max} (opcional)`}
          placeholder="Ex.: Muito provável"
          maxLength={FORM_LIMITS.scaleLabel}
          value={scale.maxLabel}
          onChange={(e) => set({ maxLabel: e.currentTarget.value })}
          style={{ flex: "1 1 200px" }}
        />
      </Group>
    </Stack>
  );
}

/** Lista editável (linhas ou colunas da grade): Enter cria a próxima, X tira. */
function ListEditor({
  title,
  items,
  max,
  mark,
  placeholder,
  ariaLabel,
  onChange,
}: {
  title: string;
  items: string[];
  max: number;
  mark?: "circle" | "square";
  placeholder(i: number): string;
  ariaLabel(i: number): string;
  onChange(items: string[]): void;
}) {
  return (
    <Stack gap={6}>
      <Text size="sm" fw={600}>
        {title}
      </Text>
      {items.map((item, i) => (
        <Group key={i} gap="xs" wrap="nowrap">
          {mark ? (
            <span className={classes.optionMark} data-square={mark === "square" || undefined} />
          ) : (
            <Text size="sm" c="dimmed" w={18} ta="right">
              {i + 1}.
            </Text>
          )}
          <TextInput
            aria-label={ariaLabel(i)}
            placeholder={placeholder(i)}
            maxLength={FORM_LIMITS.option}
            value={item}
            onChange={(e) => onChange(items.map((o, j) => (j === i ? e.currentTarget.value : o)))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && items.length < max) {
                e.preventDefault();
                onChange([...items.slice(0, i + 1), "", ...items.slice(i + 1)]);
              }
            }}
            style={{ flex: 1 }}
          />
          <ActionIcon
            variant="subtle"
            color="gray"
            size={42}
            aria-label={`Tirar ${ariaLabel(i).toLowerCase()}`}
            disabled={items.length <= 1}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <IconX size={18} />
          </ActionIcon>
        </Group>
      ))}
      <Button
        variant="subtle"
        leftSection={<IconPlus size={16} />}
        style={{ alignSelf: "flex-start" }}
        disabled={items.length >= max}
        onClick={() => onChange([...items, ""])}
      >
        Adicionar {title === "Linhas" ? "linha" : "coluna"}
      </Button>
    </Stack>
  );
}
