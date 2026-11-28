import {
  Badge,
  Button,
  Card,
  CopyButton,
  Group,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconCheck, IconCopy, IconSend } from "@tabler/icons-react";
import type { FormField, FormTemplate } from "@smarthub/shared";
import { TYPE_ICONS } from "./QuestionCard";
import classes from "./forms.module.css";

/** Painel lateral do editor (telas largas): estrutura do formulário e situação do link. */
export function EditorAside({
  fields,
  active,
  form,
  dirty,
  onPick,
  onShare,
}: {
  fields: FormField[];
  active: string | null;
  form: FormTemplate | null;
  dirty: boolean;
  onPick(id: string): void;
  onShare(): void;
}) {
  const questions = fields.filter((f) => f.type !== "section").length;
  return (
    <aside className={classes.aside}>
      <Stack gap="md">
        <Card withBorder radius="sm" p="md">
          <Group justify="space-between" mb="xs">
            <Text fw={600} size="sm">
              Link aberto
            </Text>
            <Badge
              variant="light"
              color={form?.acceptingResponses ? "teal" : "gray"}
            >
              {form?.acceptingResponses ? "Aceitando" : "Fechado"}
            </Badge>
          </Group>
          {form ? (
            <Stack gap="xs">
              <Text size="xs" c="dimmed">
                {form.responseCount} resposta
                {form.responseCount === 1 ? "" : "s"}
              </Text>
              <Group gap="xs" grow>
                <CopyButton value={form.publicUrl}>
                  {({ copied, copy }) => (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={copy}
                      leftSection={
                        copied ? (
                          <IconCheck size={14} />
                        ) : (
                          <IconCopy size={14} />
                        )
                      }
                    >
                      {copied ? "Copiado" : "Copiar link"}
                    </Button>
                  )}
                </CopyButton>
                <Button
                  variant="light"
                  size="sm"
                  onClick={onShare}
                  disabled={dirty}
                  leftSection={<IconSend size={14} />}
                >
                  Compartilhar
                </Button>
              </Group>
            </Stack>
          ) : (
            <Text size="xs" c="dimmed">
              Salve o formulário para ter o link.
            </Text>
          )}
        </Card>
        <Card withBorder radius="sm" p="md">
          <Text fw={600} size="sm" mb="xs">
            Estrutura · {questions} pergunta{questions === 1 ? "" : "s"}
          </Text>
          <Stack
            gap={2}
            mah="50vh"
            style={{ overflowY: "auto" }}
            className="soft-scroll"
          >
            {fields.map((field, i) => (
              <UnstyledButton
                key={field.id}
                className={classes.outlineItem}
                data-active={active === field.id || undefined}
                data-section={field.type === "section" || undefined}
                onClick={() => onPick(field.id)}
              >
                {TYPE_ICONS[field.type]}
                <Text span size="sm" truncate style={{ flex: 1 }} inherit>
                  {field.label ||
                    (field.type === "section"
                      ? "Seção sem título"
                      : `Pergunta ${i + 1}`)}
                </Text>
                {field.required && (
                  <Text span c="red" size="sm">
                    *
                  </Text>
                )}
              </UnstyledButton>
            ))}
          </Stack>
        </Card>
      </Stack>
    </aside>
  );
}
