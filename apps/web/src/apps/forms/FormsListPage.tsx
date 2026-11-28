import {
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconPlus, IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import type { FormTemplate } from "@smarthub/shared";
import { api, errorMessage } from "../../api";
import { useSession } from "../../auth/useAuth";
import { GridPage } from "../../components/GridPage";
import { HeaderTitle } from "../../components/HeaderTitle";
import { useOrg } from "../../orgs/OrgLayout";
import { useAppRole } from "../../orgs/useAppRole";
import { AppIcon } from "../AppIcon";
import classes from "./forms.module.css";

const when = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
});
const normalize = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** App Formulários (#/o/:orgKey/formularios): todos os formulários da org. */
export function FormsListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  const canCreate = useAppRole('formularios').can('EDITOR');
  const [forms, setForms] = useState<FormTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    api
      .listFormTemplates(token, org.id)
      .then(setForms, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  const shown = useMemo(() => {
    const q = normalize(query.trim());
    return (forms ?? []).filter(
      (f) => !q || normalize(`${f.name} ${f.description}`).includes(q),
    );
  }, [forms, query]);

  return (
    <GridPage
      left={
        <HeaderTitle
          back={{ to: `/o/${org.key}`, label: org.name }}
          icon={<AppIcon app="formularios" size={28} />}
          title="Formulários"
        />
      }
    >
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: "1 1 260px" }}>
            <Title order={2} size="h3">
              Formulários
            </Title>
            <Text size="sm" c="dimmed">
              Monte as perguntas, compartilhe o link e acompanhe as respostas.
            </Text>
          </div>
          {canCreate && (
            <Button
              component={Link}
              to={`/o/${org.key}/formularios/novo`}
              leftSection={<IconPlus size={18} />}
            >
              Novo formulário
            </Button>
          )}
        </Group>
        {forms && forms.length > 4 && (
          <TextInput
            leftSection={<IconSearch size={16} />}
            placeholder="Buscar formulário"
            aria-label="Buscar formulário"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {forms === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : shown.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            {query
              ? "Nenhum formulário encontrado."
              : "Nenhum formulário ainda."}
          </Text>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
            {shown.map((form) => {
              const questions = form.fields.filter(
                (f) => f.type !== "section",
              ).length;
              return (
                <Card
                  key={form.id}
                  withBorder
                  radius="sm"
                  component={Link}
                  to={`/o/${org.key}/formularios/${form.id}`}
                  className={classes.formCard}
                  aria-label={`Abrir ${form.name}`}
                  style={{ ["--form-accent" as string]: `var(--mantine-color-${form.theme.color}-6)` }}
                >
                  {form.cover && (
                    <Card.Section mb="sm">
                      <img src={form.cover} alt="" style={{ display: "block", width: "100%", aspectRatio: "4 / 1", objectFit: "cover" }} />
                    </Card.Section>
                  )}
                  <Stack gap={6} h="100%">
                    <Text fw={600} lineClamp={2}>
                      {form.name}
                    </Text>
                    <Text
                      size="sm"
                      c="dimmed"
                      lineClamp={2}
                      style={{ flex: 1 }}
                    >
                      {form.description ||
                        `${questions} pergunta${questions === 1 ? "" : "s"}`}
                    </Text>
                    <Group gap="xs" justify="space-between" mt="xs">
                      <Badge
                        variant="light"
                        color={form.acceptingResponses ? "teal" : "gray"}
                      >
                        {form.acceptingResponses
                          ? "Link aberto"
                          : "Link fechado"}
                      </Badge>
                      <Text size="xs" c="dimmed">
                        {form.responseCount} resposta
                        {form.responseCount === 1 ? "" : "s"} ·{" "}
                        {when.format(new Date(form.updatedAt))}
                      </Text>
                    </Group>
                  </Stack>
                </Card>
              );
            })}
          </SimpleGrid>
        )}
      </Stack>
    </GridPage>
  );
}
