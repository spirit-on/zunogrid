import { Alert, Anchor, Badge, Button, Card, Center, Group, Loader, Progress, SimpleGrid, Stack, Tabs, Text, Title } from '@mantine/core';
import { IconBrandGithub, IconBrandInstagram, IconBrandLinkedin, IconLink, IconPencil, IconTrash, IconWorld } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  HR_ABSENCE_STATUS,
  HR_CONTRACTS,
  HR_DEGREES,
  HR_LINK_KINDS,
  HR_SKILL_LEVELS,
  hrAbsenceLabel,
  hrDays,
  hrYearsOfService,
  type HrLinkKind,
  type HrPersonDetail,
  type UserProfile,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { AttachmentsPanel } from '../../components/attachments/AttachmentsPanel';
import { PronunciationButton } from '../../components/profile/ProfileCard';
import { UserAvatar } from '../../components/UserAvatar';
import { useOrg } from '../../orgs/OrgLayout';
import { br, Field, PersonLine, useHr } from './bits';
import { PerformanceTab } from './PerformanceTab';
import classes from './hr.module.css';
import { canUseApp } from '../../orgs/useAppRole';

const LINK_ICON: Record<HrLinkKind, ReactNode> = {
  LINKEDIN: <IconBrandLinkedin size={16} />,
  GITHUB: <IconBrandGithub size={16} />,
  INSTAGRAM: <IconBrandInstagram size={16} />,
  PORTFOLIO: <IconWorld size={16} />,
  LATTES: <IconLink size={16} />,
  OUTRO: <IconLink size={16} />,
};
const period = (start: string, end: string) => [start ? br(start) : '', end ? br(end) : 'atual'].filter(Boolean).join(' – ');

/** #/o/:org/rh/pessoas/:personId: a ficha inteira (visão geral, perfil profissional, projetos, ausências, desempenho). */
export function HrPersonPage() {
  const { personId = '' } = useParams();
  const { org, projects } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const { data, base, byId, catalogById, departmentOf, branchOf, reload, today } = useHr();
  const [person, setPerson] = useState<HrPersonDetail | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<string | null>('geral');

  useEffect(() => {
    setPerson(null);
    setProfile(null);
    api.getHrPerson(token, personId).then(
      (p) => {
        setPerson(p);
        if (p.email) api.getUserProfile(token, org.id, p.email).then(setProfile, () => undefined);
      },
      (e) => setError(errorMessage(e)),
    );
  }, [token, personId, org.id]);

  if (error)
    return (
      <Alert color="red" variant="light">
        {error}
      </Alert>
    );
  if (!person)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );

  const manager = person.managerId ? byId.get(person.managerId) : null;
  const team = data.people.filter((p) => p.managerId === person.id && p.active);
  const absences = data.absences.filter((a) => a.personId === person.id).sort((a, b) => b.start.localeCompare(a.start));
  const projectList = projects.state.status === 'ready' ? projects.state.data : [];
  const allocations = person.allocations.map((a) => ({ ...a, project: projectList.find((p) => p.id === a.projectId) })).filter((a) => a.project);
  const totalPercent = allocations.reduce((n, a) => n + (a.percent ?? 0), 0);
  const isMe = person.id === data.meId;
  const pro = person.professional;
  const department = person.departmentId ? catalogById.get(person.departmentId) : null;
  const remove = async () => {
    if (!window.confirm(`Excluir a ficha de ${person.name}? As ausências e os arquivos dela saem junto.`)) return;
    setBusy(true);
    try {
      await api.deleteHrPerson(token, person.id);
      await reload();
      navigate(base);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Stack gap="md">
      <Card withBorder radius="sm" padding="lg">
        <div className={classes.personHeader}>
          <UserAvatar email={person.email} name={person.name} size={112} />
          <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
            <Group gap={6} justify="inherit">
              <Title order={2} size="h3">
                {person.name}
              </Title>
              {profile?.hasPronunciation && person.email && <PronunciationButton orgId={org.id} email={person.email} name={person.name} />}
              {profile?.pronouns && <Badge variant="light">{profile.pronouns}</Badge>}
            </Group>
            <Text c="dimmed">{[person.jobTitle, departmentOf(person), branchOf(person)].filter(Boolean).join(' · ') || 'Sem cargo definido'}</Text>
            {profile?.bio && (
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {profile.bio}
              </Text>
            )}
            <Group gap={6}>
              {!person.active && <Badge color="gray">Desligado{person.endDate ? ` em ${br(person.endDate)}` : ''}</Badge>}
              {isMe && <Badge variant="light">Você</Badge>}
              {pro.links.map((l, i) => (
                <Anchor key={i} href={l.url} target="_blank" rel="noopener noreferrer" size="sm">
                  <Group gap={4} wrap="nowrap">
                    {LINK_ICON[l.kind]}
                    {HR_LINK_KINDS.find((k) => k.value === l.kind)?.label}
                  </Group>
                </Anchor>
              ))}
            </Group>
          </Stack>
          <Stack gap="xs">
            {person.canEditSelf && (
              <Button component={Link} to={`${base}/pessoas/${person.id}/editar`} leftSection={<IconPencil size={16} />}>
                {data.canManage ? 'Editar ficha' : 'Editar meu perfil'}
              </Button>
            )}
            {data.canManage && (
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} loading={busy} onClick={() => void remove()}>
                Excluir
              </Button>
            )}
          </Stack>
        </div>
      </Card>

      <Tabs value={tab} onChange={setTab}>
        <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }} className="soft-scroll">
          <Tabs.Tab value="geral">Visão geral</Tabs.Tab>
          <Tabs.Tab value="perfil">Perfil profissional</Tabs.Tab>
          <Tabs.Tab value="projetos">Projetos{allocations.length ? ` (${allocations.length})` : ''}</Tabs.Tab>
          <Tabs.Tab value="ausencias">Ausências</Tabs.Tab>
          {canUseApp(org, 'desempenho') && <Tabs.Tab value="desempenho">Desempenho</Tabs.Tab>}
        </Tabs.List>

        <Tabs.Panel value="geral" pt="md">
          <div className={classes.personGrid}>
            <Stack gap="md">
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb="sm">
                  Trabalho
                </Title>
                <SimpleGrid cols={{ base: 1, xs: 2, lg: 3 }} spacing="sm">
                  <Field label="Cargo">{person.jobTitle}</Field>
                  <Field label="Departamento">{departmentOf(person)}</Field>
                  <Field label="Filial">{branchOf(person)}</Field>
                  <Field label="Gestor">{manager ? <Link to={`${base}/pessoas/${manager.id}`}>{manager.name}</Link> : ''}</Field>
                  <Field label="Admissão">{person.startDate ? `${br(person.startDate)} (${hrYearsOfService(person.startDate, today)} anos de casa)` : ''}</Field>
                  <Field label="Aniversário">{person.birthday ? `${person.birthday.slice(3)}/${person.birthday.slice(0, 2)}` : ''}</Field>
                  <Field label="E-mail">{person.email ? <Anchor href={`mailto:${person.email}`}>{person.email}</Anchor> : ''}</Field>
                  <Field label="Telefone">{person.phone ? <Anchor href={`tel:${person.phone.replace(/[^\d+]/g, '')}`}>{person.phone}</Anchor> : ''}</Field>
                  {person.contract && <Field label="Contrato">{HR_CONTRACTS.find((c) => c.value === person.contract)?.label}</Field>}
                </SimpleGrid>
              </Card>
              {person.personal && (
                <Card withBorder radius="sm" padding="md">
                  <Title order={3} size="h5" mb={4}>
                    Dados pessoais
                  </Title>
                  <Text size="xs" c="dimmed" mb="sm">
                    Só você{isMe ? '' : ' (a pessoa)'} e o Administrador do RH veem.
                  </Text>
                  <SimpleGrid cols={{ base: 1, xs: 2, lg: 3 }} spacing="sm">
                    <Field label="E-mail pessoal">{person.personal.personalEmail}</Field>
                    <Field label="Telefone pessoal">{person.personal.personalPhone}</Field>
                    <Field label="Endereço">
                      {[
                        [person.personal.address.street, person.personal.address.number].filter(Boolean).join(', '),
                        person.personal.address.complement,
                        person.personal.address.district,
                        [person.personal.address.city, person.personal.address.state].filter(Boolean).join('/'),
                        person.personal.address.zip && `CEP ${person.personal.address.zip.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Field>
                    <Field label="Contato de emergência">
                      {[person.personal.emergencyName, person.personal.emergencyRelation && `(${person.personal.emergencyRelation})`, person.personal.emergencyPhone].filter(Boolean).join(' ')}
                    </Field>
                  </SimpleGrid>
                </Card>
              )}
            </Stack>
            <Stack gap="md">
              {department?.headId && byId.get(department.headId) && (
                <Card withBorder radius="sm" padding="md">
                  <Text size="xs" c="dimmed" mb={6}>
                    Liderança de {department.name}
                  </Text>
                  <Link to={`${base}/pessoas/${department.headId}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                    <PersonLine person={byId.get(department.headId)!} size={32} />
                  </Link>
                </Card>
              )}
              <Card withBorder radius="sm" padding="md">
                <Text size="xs" c="dimmed" mb={6}>
                  Equipe ({team.length})
                </Text>
                {team.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Ninguém responde a esta pessoa.
                  </Text>
                ) : (
                  <Stack gap={6}>
                    {team.map((p) => (
                      <Link key={p.id} to={`${base}/pessoas/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                        <PersonLine person={p} size={32} />
                      </Link>
                    ))}
                  </Stack>
                )}
              </Card>
            </Stack>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="perfil" pt="md">
          <div className={classes.personGrid}>
            <Stack gap="md">
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb="xs">
                  Sobre
                </Title>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }} c={pro.about ? undefined : 'dimmed'}>
                  {pro.about || 'Ainda sem resumo.'}
                </Text>
              </Card>
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb="sm">
                  Experiência
                </Title>
                {pro.experience.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Nada informado.
                  </Text>
                ) : (
                  <Stack gap="sm" className={classes.timeline}>
                    {pro.experience.map((e, i) => (
                      <div key={i}>
                        <Text fw={600} size="sm">
                          {e.role || 'Cargo'} · {e.company}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {period(e.start, e.end)}
                        </Text>
                        {e.description && (
                          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                            {e.description}
                          </Text>
                        )}
                      </div>
                    ))}
                  </Stack>
                )}
              </Card>
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb="sm">
                  Formação
                </Title>
                {pro.education.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Nada informado.
                  </Text>
                ) : (
                  <Stack gap="sm" className={classes.timeline}>
                    {pro.education.map((e, i) => (
                      <div key={i}>
                        <Text fw={600} size="sm">
                          {e.course || HR_DEGREES.find((d) => d.value === e.degree)?.label}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {[HR_DEGREES.find((d) => d.value === e.degree)?.label, e.institution, period(e.start, e.end)].filter(Boolean).join(' · ')}
                        </Text>
                      </div>
                    ))}
                  </Stack>
                )}
              </Card>
            </Stack>
            <Stack gap="md">
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb="sm">
                  Skills
                </Title>
                {pro.skills.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    Nenhuma ainda.
                  </Text>
                ) : (
                  <Stack gap={8}>
                    {pro.skills.map((s) => (
                      <div key={s.name}>
                        <Group justify="space-between" gap={4}>
                          <Text size="sm">{s.name}</Text>
                          <Text size="xs" c="dimmed">
                            {HR_SKILL_LEVELS.find((l) => l.value === s.level)?.label}
                          </Text>
                        </Group>
                        <Progress value={s.level * 25} size="sm" />
                      </div>
                    ))}
                  </Stack>
                )}
              </Card>
              <Card withBorder radius="sm" padding="md">
                <Title order={3} size="h5" mb={4}>
                  Currículo e documentos
                </Title>
                {person.files === null ? (
                  <Text size="sm" c="dimmed">
                    Só a pessoa, os gestores acima dela e o Administrador do RH veem.
                  </Text>
                ) : (
                  <AttachmentsPanel owner="rh" recordId={person.id} items={person.files} onChange={(files) => setPerson((p) => (p ? { ...p, files } : p))} canManage={person.canEditSelf} canEdit={person.canEditSelf} />
                )}
              </Card>
            </Stack>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="projetos" pt="md">
          {allocations.length === 0 ? (
            <Text size="sm" c="dimmed">
              Sem projetos. {data.canManage ? 'Ligue a pessoa aos projetos do Kanban em "Editar ficha".' : ''}
            </Text>
          ) : (
            <Stack gap="sm">
              {totalPercent > 0 && (
                <Text size="sm" c={totalPercent > 100 ? 'red' : 'dimmed'}>
                  Dedicação somada: {totalPercent}%{totalPercent > 100 ? ' (acima de 100%)' : ''}
                </Text>
              )}
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                {allocations.map((a) => (
                  <Card key={a.projectId} withBorder radius="sm" padding="sm" component={Link} to={`/o/${org.key}/projetos/${a.project!.key}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                    <Text fw={600}>{a.project!.name}</Text>
                    <Text size="sm" c="dimmed">
                      {[a.role, a.percent !== null ? `${a.percent}%` : ''].filter(Boolean).join(' · ') || 'Sem papel definido'}
                    </Text>
                    {a.percent !== null && <Progress value={a.percent} size="sm" mt={6} />}
                  </Card>
                ))}
              </SimpleGrid>
            </Stack>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="ausencias" pt="md">
          {absences.length === 0 ? (
            <Text size="sm" c="dimmed">
              Nenhuma ausência visível neste ano.
            </Text>
          ) : (
            <Stack gap="xs">
              {absences.map((a) => (
                <Card key={a.id} withBorder radius="sm" padding="sm">
                  <Group justify="space-between" gap="xs">
                    <div>
                      <Text size="sm" fw={600}>
                        {hrAbsenceLabel(a.type)}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {br(a.start)} a {br(a.end)} · {hrDays(a.start, a.end)} dias{a.note ? ` · ${a.note}` : ''}
                      </Text>
                    </div>
                    <Badge size="sm" variant="light" color={HR_ABSENCE_STATUS[a.status].color}>
                      {HR_ABSENCE_STATUS[a.status].label}
                    </Badge>
                  </Group>
                </Card>
              ))}
            </Stack>
          )}
        </Tabs.Panel>

        {canUseApp(org, 'desempenho') && (
          <Tabs.Panel value="desempenho" pt="md">
            {tab === 'desempenho' && <PerformanceTab person={person} isMe={isMe} />}
          </Tabs.Panel>
        )}
      </Tabs>
    </Stack>
  );
}
