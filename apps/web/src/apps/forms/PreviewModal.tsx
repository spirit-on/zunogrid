import { Alert, Button, Modal, Stack, Text, Title } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useEffect, useState } from "react";
import type {
  FormField,
  FormTheme,
  PublicFormAnswer,
  PublicFormAnswers,
  PublicFormFile,
} from "@smarthub/shared";
import { FormCover } from "./FormChrome";
import { FormFields, formErrors } from "./FormFields";
import { themeVars } from "./theme";

/** Como o cliente vê. Nada é enviado nem guardado. */
export function PreviewModal({
  opened,
  onClose,
  title,
  description,
  fields,
  theme,
  cover,
}: {
  opened: boolean;
  onClose(): void;
  title: string;
  description: string;
  fields: FormField[];
  theme: FormTheme;
  cover: string | null;
}) {
  const desktop = useMediaQuery("(min-width: 48em)");
  const [answers, setAnswers] = useState<PublicFormAnswers>({});
  const [files, setFiles] = useState<Record<string, PublicFormFile[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!opened) return;
    setAnswers({});
    setFiles({});
    setErrors({});
    setChecked(false);
  }, [opened]);

  const set = (id: string, value: PublicFormAnswer) =>
    setAnswers((a) => ({ ...a, [id]: value }));

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      fullScreen={!desktop}
      size="lg"
      radius="sm"
      title="Pré-visualização"
      closeButtonProps={{ className: "touch-target", "aria-label": "Fechar" }}
    >
      <Stack gap="lg" style={themeVars(theme)}>
        <FormCover src={cover} />
        <div style={{ borderTop: "8px solid var(--form-accent)", paddingTop: 12 }}>
          <Title order={2} size="h3">
            {title || "Formulário sem título"}
          </Title>
          {description && (
            <Text c="dimmed" mt={4} style={{ whiteSpace: "pre-wrap" }}>
              {description}
            </Text>
          )}
        </div>
        <FormFields
          fields={fields}
          answers={answers}
          errors={errors}
          files={files}
          uploading={null}
          onChange={set}
          onUpload={(field, file) => {
            const list = [
              ...(files[field.id] ?? []),
              { id: crypto.randomUUID(), name: file.name, size: file.size },
            ];
            setFiles((f) => ({ ...f, [field.id]: list }));
            set(
              field.id,
              list.map((x) => x.id),
            );
          }}
          onRemoveFile={(field, id) => {
            const list = (files[field.id] ?? []).filter((x) => x.id !== id);
            setFiles((f) => ({ ...f, [field.id]: list }));
            set(
              field.id,
              list.map((x) => x.id),
            );
          }}
        />
        {checked && (
          <Alert
            color={Object.keys(errors).length ? "orange" : "teal"}
            variant="light"
          >
            {Object.keys(errors).length
              ? "Faltam respostas (como o cliente veria)."
              : "Tudo certo. Na pré-visualização nada é enviado."}
          </Alert>
        )}
        <Button
          size="lg"
          fullWidth
          onClick={() => {
            setErrors(formErrors(fields, answers));
            setChecked(true);
          }}
        >
          Enviar respostas
        </Button>
      </Stack>
    </Modal>
  );
}
