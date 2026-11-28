import { Alert, Badge, Button, Card, Center, Group, Loader, Modal, Select, SimpleGrid, Stack, Text, Textarea, Title } from '@mantine/core';
import { IconChecklist, IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { RETRO_LIMITS, RETRO_PHASES, RETRO_TEMPLATES, type RetroPhase, type RetroSettings, type RetroSummary } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppIcon } from '../AppIcon';
import { RetroSettingsFields } from './RetroBoardPage';
import classes from './retro.module.css';

const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
const longDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const PHASE_COLORS: Record<RetroPhase, string> = { write: 'blue', vote: 'orange', discuss: 'grape', done: 'gray' };
const phaseLabel = (phase: RetroPhase) => RETRO_PHASES.find((p) => p.value === phase)!.label;

/** App Retrospectiva (#/o/:orgKey/retro): as retrospectivas da org, da mais nova para a mais antiga. */
export function RetroListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  /** Leitor participa, mas não cria. */
  const canCreate = useAppRole('retro').can('EDITOR');
  const [retros, setRetros] = useState<RetroSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.listRetros(token, org.id).then(setRetros, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  const openActions = (retros ?? []).reduce((sum, r) => sum + r.openActions, 0);

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="retro" size={28} />} title="Retrospectiva" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Retrospectivas
            </Title>
            <Text size="sm" c="dimmed">
              O time escreve, vota no que mais importa e sai com ações combinadas.
            </Text>
          </div>
          <Group gap="sm">
            <Button variant="default" component={Link} to={`/o/${org.key}/retro/acoes`} leftSection={<IconChecklist size={18} />}>
              Ações{openActions > 0 && ` (${openActions})`}
            </Button>
            {canCreate && (
              <Button leftSection={<IconPlus size={18} />} onClick={() => setCreating(true)}>
                Nova retrospectiva
              </Button>
            )}
          </Group>
        </Group>
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {retros === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : retros.length === 0 ? (
          <Stack align="center" gap="xs" py="xl">
            <AppIcon app="retro" size={72} />
            <Text fw={600}>Nenhuma retrospectiva ainda</Text>
            <Text size="sm" c="dimmed" ta="center" maw={380}>
              Crie a primeira e mande o link para o time: todo mundo escreve no mesmo quadro, ao mesmo tempo.
            </Text>
          </Stack>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
            {retros.map((retro) => (
              <Card key={retro.id} withBorder radius="sm" component={Link} to={`/o/${org.key}/retro/${retro.id}`} className={classes.summaryCard} aria-label={`Abrir ${retro.title}`}>
                <Stack gap={6} h="100%">
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                    <Text fw={600} lineClamp={2}>
                      {retro.title}
                    </Text>
                    <Badge variant="light" color={PHASE_COLORS[retro.phase]} style={{ flex: 'none' }}>
                      {phaseLabel(retro.phase)}
                    </Badge>
                  </Group>
                  <Text size="sm" c="dimmed" lineClamp={1} style={{ flex: 1 }}>
                    {retro.columns.join(' · ')}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {retro.cardCount} {retro.cardCount === 1 ? 'cartão' : 'cartões'}
                    {retro.openActions > 0 && ` · ${retro.openActions} ${retro.openActions === 1 ? 'ação em aberto' : 'ações em aberto'}`}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {longDay.format(new Date(retro.createdAt))} · {retro.facilitatorName}
                  </Text>
                </Stack>
              </Card>
            ))}
          </SimpleGrid>
        )}
      </Stack>
      <NewRetroModal opened={creating} onClose={() => setCreating(false)} openActions={openActions} />
    </GridPage>
  );
}

function NewRetroModal({ opened, onClose, openActions }: { opened: boolean; onClose(): void; openActions: number }) {
  const { token } = useSession();
  const { org } = useOrg();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<RetroSettings>({ title: '', votesPerPerson: 5, hidden: true, anonymous: false });
  const [template, setTemplate] = useState<string | null>(RETRO_TEMPLATES[0]!.id);
  const [columns, setColumns] = useState(RETRO_TEMPLATES[0]!.columns.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setSettings((s) => ({ ...s, title: `Retrospectiva ${day.format(new Date())}` }));
    setError(null);
  }, [opened]);

  const columnList = columns
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean);
  const columnsError =
    columnList.length > RETRO_LIMITS.columns
      ? `No máximo ${RETRO_LIMITS.columns} colunas.`
      : columnList.some((c) => c.length > RETRO_LIMITS.columnName)
        ? `Cada coluna pode ter até ${RETRO_LIMITS.columnName} caracteres.`
        : null;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const retro = await api.createRetro(token, org.id, { ...settings, columns: columnList });
      navigate(`/o/${org.key}/retro/${retro.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Nova retrospectiva" centered radius="sm" closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}>
      <Stack gap="md">
        <Select
          label="Modelo"
          data={[...RETRO_TEMPLATES.map((t) => ({ value: t.id, label: t.name })), { value: 'livre', label: 'Do meu jeito' }]}
          value={template}
          allowDeselect={false}
          onChange={(v) => {
            setTemplate(v);
            const chosen = RETRO_TEMPLATES.find((t) => t.id === v);
            if (chosen) setColumns(chosen.columns.join('\n'));
          }}
        />
        <Textarea
          label="Colunas"
          description="Uma por linha."
          autosize
          minRows={3}
          value={columns}
          onChange={(e) => {
            setColumns(e.currentTarget.value);
            setTemplate('livre');
          }}
          error={columnsError}
        />
        <RetroSettingsFields value={settings} onChange={setSettings} />
        {openActions > 0 && (
          <Alert variant="light" color="brand" icon={<IconChecklist size={18} />}>
            {openActions === 1 ? 'A ação em aberto' : `As ${openActions} ações em aberto`} das retrospectivas anteriores {openActions === 1 ? 'aparece' : 'aparecem'} no
            quadro novo para o time revisar.
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void create()} loading={busy} disabled={!settings.title.trim() || !columnList.length || !!columnsError}>
            Criar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
