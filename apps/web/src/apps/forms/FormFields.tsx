import { ActionIcon, Box, Button, Checkbox, FileButton, Group, Radio, Stack, Table, Text, TextInput, Textarea, Title, UnstyledButton } from '@mantine/core';
import { IconPaperclip, IconStar, IconStarFilled, IconUpload, IconX } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import {
  DEFAULT_SCALE,
  formatBytes,
  formatDocument,
  isGridField,
  isValidCnpj,
  isValidCpf,
  onlyDigits,
  type FormField,
  type PublicFormAnswer,
  type PublicFormAnswers,
  type PublicFormFile,
} from '@smarthub/shared';
import classes from './FormFields.module.css';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Grade: a resposta de cada linha como lista (múltipla escolha: 0 ou 1 coluna). */
export function gridValues(field: FormField, value: PublicFormAnswer | undefined): string[][] {
  const list = Array.isArray(value) ? value : [];
  return (field.rows ?? []).map((_, i) => {
    const item = list[i];
    return item === undefined || item === '' ? [] : Array.isArray(item) ? item : [item];
  });
}

/** Confere no navegador (o servidor confere de novo). */
export function fieldError(field: FormField, value: PublicFormAnswer | undefined): string | null {
  if (isGridField(field.type)) {
    const rows = gridValues(field, value);
    if (field.required && rows.some((r) => !r.length)) return rows.every((r) => !r.length) ? 'Campo obrigatório.' : 'Responda todas as linhas.';
    return null;
  }
  const empty = Array.isArray(value) ? !value.length : !String(value ?? '').trim();
  if (empty) return field.required ? 'Campo obrigatório.' : null;
  const text = String(value).trim();
  if (field.type === 'email' && !EMAIL.test(text)) return 'E-mail inválido.';
  if (field.type === 'phone' && (onlyDigits(text).length < 8 || onlyDigits(text).length > 15)) return 'Telefone inválido.';
  if (field.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(text)) return 'Digite só números.';
  if (field.type === 'document') {
    const digits = onlyDigits(text);
    if (!(digits.length === 11 ? isValidCpf(digits) : digits.length === 14 ? isValidCnpj(digits) : false)) return 'CPF ou CNPJ inválido.';
  }
  return null;
}

/** Erros de todas as perguntas (vazio = pode enviar). */
export function formErrors(fields: FormField[], answers: PublicFormAnswers): Record<string, string> {
  const found: Record<string, string> = {};
  for (const field of fields) {
    if (field.type === 'section') continue;
    const message = fieldError(field, answers[field.id]);
    if (message) found[field.id] = message;
  }
  return found;
}

export interface FormFieldsProps {
  fields: FormField[];
  answers: PublicFormAnswers;
  errors: Record<string, string>;
  files: Record<string, PublicFormFile[]>;
  uploading: string | null;
  onChange(id: string, value: PublicFormAnswer): void;
  onUpload(field: FormField, file: File): void;
  onRemoveFile(field: FormField, id: string): void;
}

/** Pergunta com rótulo, ajuda e erro, para os tipos que não são um input do Mantine. */
function FieldShell({ field, error, children }: { field: FormField; error?: string; children: ReactNode }) {
  return (
    <Stack gap={6} id={`campo-${field.id}`}>
      <div>
        <Text size="sm" fw={500}>
          {field.label}
          {field.required && (
            <Text span c="red">
              {' '}
              *
            </Text>
          )}
        </Text>
        {field.help && (
          <Text size="xs" c="dimmed" mt={2}>
            {field.help}
          </Text>
        )}
      </div>
      {children}
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
    </Stack>
  );
}

/** As perguntas do formulário, como o cliente vê (página pública e pré-visualização do editor). */
export function FormFields({ fields, answers, errors, files, uploading, onChange, onUpload, onRemoveFile }: FormFieldsProps) {
  return (
    <>
      {fields.map((field) => {
        const common = { id: `campo-${field.id}`, error: errors[field.id], required: field.required };
        const label = field.label;
        const description = field.help || undefined;
        const value = answers[field.id];
        const text = typeof value === 'string' ? value : '';
        switch (field.type) {
          case 'section':
            return (
              <Box key={field.id} pt="sm" className={classes.section}>
                <Title order={2} size="h4">
                  {field.label}
                </Title>
                {field.help && (
                  <Text size="sm" c="dimmed" mt={4} style={{ whiteSpace: 'pre-wrap' }}>
                    {field.help}
                  </Text>
                )}
              </Box>
            );
          case 'long':
            return (
              <Textarea
                key={field.id}
                {...common}
                label={label}
                description={description}
                autosize
                minRows={3}
                maxRows={12}
                value={text}
                onChange={(e) => onChange(field.id, e.currentTarget.value)}
              />
            );
          case 'choice':
            return (
              <Radio.Group key={field.id} {...common} label={label} description={description} value={text} onChange={(v) => onChange(field.id, v)}>
                <Stack gap="xs" mt="xs">
                  {field.options.map((option) => (
                    <Radio key={option} value={option} label={option} classNames={{ root: classes.option }} />
                  ))}
                </Stack>
              </Radio.Group>
            );
          case 'multi':
            return (
              <Checkbox.Group
                key={field.id}
                {...common}
                label={label}
                description={description}
                value={Array.isArray(value) ? (value as string[]) : []}
                onChange={(v) => onChange(field.id, v)}
              >
                <Stack gap="xs" mt="xs">
                  {field.options.map((option) => (
                    <Checkbox key={option} value={option} label={option} classNames={{ root: classes.option }} />
                  ))}
                </Stack>
              </Checkbox.Group>
            );
          case 'scale':
            return (
              <FieldShell key={field.id} field={field} error={errors[field.id]}>
                <ScaleInput field={field} value={text} onChange={(v) => onChange(field.id, v)} />
              </FieldShell>
            );
          case 'rating':
            return (
              <FieldShell key={field.id} field={field} error={errors[field.id]}>
                <RatingInput field={field} value={text} onChange={(v) => onChange(field.id, v)} />
              </FieldShell>
            );
          case 'grid':
          case 'checkgrid':
            return (
              <FieldShell key={field.id} field={field} error={errors[field.id]}>
                <GridInput
                  field={field}
                  value={gridValues(field, value)}
                  onChange={(rows) => onChange(field.id, field.type === 'grid' ? rows.map((r) => r[0] ?? '') : rows)}
                />
              </FieldShell>
            );
          case 'file': {
            const sent = files[field.id] ?? [];
            return (
              <FieldShell key={field.id} field={field} error={errors[field.id]}>
                {sent.map((file) => (
                  <Group key={file.id} gap="xs" wrap="nowrap" className={classes.file}>
                    <IconPaperclip size={16} />
                    <Text size="sm" truncate style={{ flex: 1 }}>
                      {file.name}{' '}
                      <Text span size="xs" c="dimmed">
                        {formatBytes(file.size)}
                      </Text>
                    </Text>
                    <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label={`Tirar ${file.name}`} onClick={() => onRemoveFile(field, file.id)}>
                      <IconX size={16} />
                    </ActionIcon>
                  </Group>
                ))}
                <FileButton onChange={(file) => file && onUpload(field, file)}>
                  {(props) => (
                    <Button {...props} variant="default" leftSection={<IconUpload size={16} />} loading={uploading === field.id} style={{ alignSelf: 'flex-start' }}>
                      {sent.length ? 'Enviar outro arquivo' : 'Escolher arquivo'}
                    </Button>
                  )}
                </FileButton>
              </FieldShell>
            );
          }
          default: {
            const props =
              field.type === 'email'
                ? { type: 'email', autoComplete: 'email', inputMode: 'email' as const }
                : field.type === 'phone'
                  ? { type: 'tel', autoComplete: 'tel', inputMode: 'tel' as const }
                  : field.type === 'number'
                    ? { inputMode: 'decimal' as const }
                    : field.type === 'date'
                      ? { type: 'date' }
                      : field.type === 'document'
                        ? { inputMode: 'numeric' as const }
                        : {};
            return (
              <TextInput
                key={field.id}
                {...common}
                {...props}
                label={label}
                description={description}
                value={text}
                onChange={(e) => onChange(field.id, e.currentTarget.value)}
                onBlur={
                  field.type === 'document'
                    ? () => {
                        const digits = onlyDigits(text);
                        if (digits.length === 11 || digits.length === 14) onChange(field.id, formatDocument(digits));
                      }
                    : undefined
                }
              />
            );
          }
        }
      })}
    </>
  );
}

/** Escala linear: números lado a lado (quebram de linha no celular), com os rótulos das pontas. Tocar de novo desmarca. */
function ScaleInput({ field, value, onChange }: { field: FormField; value: string; onChange(value: string): void }) {
  const { min, max, minLabel, maxLabel } = field.scale ?? DEFAULT_SCALE;
  const numbers = Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
  return (
    <div>
      <div className={classes.scale} role="group" aria-label={field.label}>
        {numbers.map((n) => (
          <UnstyledButton
            key={n}
            className={classes.scaleItem}
            aria-pressed={value === n}
            data-checked={value === n || undefined}
            onClick={() => onChange(value === n ? '' : n)}
          >
            {n}
          </UnstyledButton>
        ))}
      </div>
      {(minLabel || maxLabel) && (
        <Group justify="space-between" gap="sm" mt={6} wrap="nowrap">
          <Text size="xs" c="dimmed">
            {minLabel && `${min}: ${minLabel}`}
          </Text>
          <Text size="xs" c="dimmed" ta="right">
            {maxLabel && `${max}: ${maxLabel}`}
          </Text>
        </Group>
      )}
    </div>
  );
}

/** Classificação em estrelas (1 a `max`). Tocar na estrela marcada desmarca. */
function RatingInput({ field, value, onChange }: { field: FormField; value: string; onChange(value: string): void }) {
  const max = field.scale?.max ?? 5;
  const current = Number(value) || 0;
  return (
    <Group gap={2} role="group" aria-label={field.label}>
      {Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        const on = n <= current;
        return (
          <UnstyledButton
            key={n}
            className={classes.star}
            aria-pressed={current === n}
            aria-label={`${n} de ${max} estrela${max === 1 ? '' : 's'}`}
            data-on={on || undefined}
            onClick={() => onChange(current === n ? '' : String(n))}
          >
            {on ? <IconStarFilled size={28} /> : <IconStar size={28} />}
          </UnstyledButton>
        );
      })}
    </Group>
  );
}

/**
 * Grade: no celular, cada linha vira um bloco com as colunas como opções; a partir de 48em, uma tabela (linhas ×
 * colunas), como no Google Forms.
 */
function GridInput({ field, value, onChange }: { field: FormField; value: string[][]; onChange(rows: string[][]): void }) {
  const multi = field.type === 'checkgrid';
  const rows = field.rows ?? [];
  const toggle = (rowIndex: number, column: string) => {
    const current = value[rowIndex] ?? [];
    const nextRow = multi
      ? current.includes(column)
        ? current.filter((c) => c !== column)
        : field.options.filter((c) => c === column || current.includes(c))
      : current[0] === column
        ? []
        : [column];
    onChange(value.map((r, i) => (i === rowIndex ? nextRow : r)));
  };
  const Control = multi ? Checkbox : Radio;

  return (
    <>
      <Stack gap="sm" hiddenFrom="sm">
        {rows.map((row, i) => (
          <div key={row} className={classes.gridRowBlock}>
            <Text size="sm" fw={500} mb={6}>
              {row}
            </Text>
            <Stack gap={6}>
              {field.options.map((column) => (
                <Control
                  key={column}
                  label={column}
                  checked={(value[i] ?? []).includes(column)}
                  onChange={() => toggle(i, column)}
                  classNames={{ root: classes.option }}
                />
              ))}
            </Stack>
          </div>
        ))}
      </Stack>
      <Table.ScrollContainer minWidth={Math.min(720, 160 + field.options.length * 90)} visibleFrom="sm" type="native">
        <Table className={classes.gridTable} verticalSpacing={6} withRowBorders={false} striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th />
              {field.options.map((column) => (
                <Table.Th key={column} ta="center" fw={500} fz="sm">
                  {column}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row, i) => (
              <Table.Tr key={row}>
                <Table.Td fz="sm">{row}</Table.Td>
                {field.options.map((column) => (
                  <Table.Td key={column} ta="center">
                    <Control
                      aria-label={`${row}: ${column}`}
                      checked={(value[i] ?? []).includes(column)}
                      onChange={() => toggle(i, column)}
                      styles={{ body: { justifyContent: 'center' } }}
                    />
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </>
  );
}
