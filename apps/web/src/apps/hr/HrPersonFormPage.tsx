import { ActionIcon, Alert, Autocomplete, Button, Card, Center, Group, Loader, NumberInput, Select, SimpleGrid, Stack, Switch, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  HR_CONTRACTS,
  HR_DEGREES,
  HR_LIMITS,
  HR_LINK_KINDS,
  HR_SKILL_LEVELS,
  emptyHrPersonal,
  emptyHrProfessional,
  type HrPersonal,
  type HrPersonInput,
  type HrProfessional,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { lookupCep } from '../contacts/cep';
import { MONTHS, useHr } from './bits';
import classes from './hr.module.css';

const emptyWork = (): HrPersonInput => ({
  id: null,
  name: '',
  email: null,
  jobTitle: '',
  department: '',
  departmentId: null,
  branchId: null,
  managerId: null,
  startDate: null,
  birthday: null,
  phone: '',
  location: '',
  contract: 'CLT',
  active: true,
  endDate: null,
  allocations: [],
  personal: null,
  professional: null,
});

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card withBorder radius="sm" padding="md" className={classes.section}>
      <Title order={3} size="h4">
        {title}
      </Title>
      {description && (
        <Text size="sm" c="dimmed" mb="sm">
          {description}
        </Text>
      )}
      <Stack gap="sm" mt={description ? 0 : 'sm'}>
        {children}
      </Stack>
    </Card>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <ActionIcon variant="subtle" color="red" onClick={onClick} aria-label={label} className="touch-target">
      <IconTrash size={18} />
    </ActionIcon>
  );
}

/** Mês/ano (AAAA-MM) com o seletor nativo. */
function MonthInput({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return <TextInput label={label} type="month" value={value} onChange={(e) => onChange(e.currentTarget.value)} />;
}

/**
 * #/o/:org/rh/pessoas/novo e …/:personId/editar: o formulário inteiro da ficha. O Administrador do app edita tudo;
 * a própria pessoa edita só o perfil profissional e os dados pessoais.
 */
export function HrPersonFormPage() {
  const { personId } = useParams();
  const { org, projects } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const { data, base, reload } = useHr();
  const admin = data.canManage;
  const [work, setWork] = useState<HrPersonInput | null>(personId ? null : emptyWork());
  const [personal, setPersonal] = useState<HrPersonal>(emptyHrPersonal());
  const [pro, setPro] = useState<HrProfessional>(emptyHrProfessional());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cepBusy, setCepBusy] = useState(false);

  useEffect(() => {
    if (!personId) return;
    api.getHrPerson(token, personId).then(
      (p) => {
        if (!p.canEditSelf) {
          navigate(`${base}/pessoas/${p.id}`, { replace: true });
          return;
        }
        setWork({ ...p, contract: p.contract ?? 'CLT', personal: null, professional: null });
        setPersonal(p.personal ?? emptyHrPersonal());
        setPro(p.professional);
      },
      (e) => setError(errorMessage(e)),
    );
  }, [token, personId, base, navigate]);

  if (!admin && !personId) return <Alert color="yellow">Só o Administrador do app cadastra pessoas.</Alert>;
  if (error && !work)
    return (
      <Alert color="red" variant="light">
        {error}
      </Alert>
    );
  if (!work)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );

  const set = (patch: Partial<HrPersonInput>) => setWork((w) => (w ? { ...w, ...patch } : w));
  const setAddress = (patch: Partial<HrPersonal['address']>) => setPersonal((p) => ({ ...p, address: { ...p.address, ...patch } }));
  const departments = data.catalog.filter((c) => c.kind === 'DEPARTMENT').map((c) => ({ value: c.id, label: c.name }));
  const branches = data.catalog.filter((c) => c.kind === 'BRANCH').map((c) => ({ value: c.id, label: c.detail ? `${c.name} (${c.detail})` : c.name }));
  const skillSuggestions = [...new Set([...data.catalog.filter((c) => c.kind === 'SKILL').map((c) => c.name), ...data.people.flatMap((p) => p.skills)])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const projectList = projects.state.status === 'ready' ? projects.state.data : [];
  const update = <K extends keyof HrProfessional>(key: K, index: number, patch: Partial<HrProfessional[K][number]>) =>
    setPro((p) => ({ ...p, [key]: (p[key] as unknown[]).map((x, i) => (i === index ? { ...(x as object), ...patch } : x)) }));
  const drop = (key: 'skills' | 'education' | 'experience' | 'links', index: number) => setPro((p) => ({ ...p, [key]: (p[key] as unknown[]).filter((_, i) => i !== index) }));

  const fillCep = async () => {
    setCepBusy(true);
    const found = await lookupCep(personal.address.zip);
    setCepBusy(false);
    if (found) setAddress({ street: found.street || personal.address.street, district: found.district || personal.address.district, city: found.city, state: found.state });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      let id = work.id;
      if (admin) id = (await api.saveHrPerson(token, org.id, { ...work, personal, professional: pro })).id;
      else await api.saveHrSelf(token, work.id!, { personal, professional: pro });
      await reload();
      navigate(`${base}/pessoas/${id}`);
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Stack gap="md">
        <Group justify="space-between" align="flex-end">
          <div>
            <Title order={2} size="h3">
              {work.id ? (admin ? `Editar ficha: ${work.name}` : 'Editar meu perfil') : 'Nova pessoa'}
            </Title>
            {!admin && (
              <Text size="sm" c="dimmed">
                Cargo, gestor e os dados do contrato são do Administrador do RH. Aqui você completa o seu perfil e os dados pessoais.
              </Text>
            )}
          </div>
        </Group>

        {admin && (
          <Section title="Trabalho">
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
              <TextInput label="Nome completo" value={work.name} onChange={(e) => set({ name: e.currentTarget.value })} maxLength={HR_LIMITS.name} required data-autofocus />
              <TextInput label="E-mail de login" description="Liga a ficha à conta no Zunogrid." type="email" value={work.email ?? ''} onChange={(e) => set({ email: e.currentTarget.value || null })} />
              <TextInput label="Cargo" value={work.jobTitle} onChange={(e) => set({ jobTitle: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <Select
                label="Departamento"
                clearable
                searchable
                data={departments}
                value={work.departmentId}
                onChange={(v) => set({ departmentId: v })}
                placeholder={departments.length ? 'Escolha' : 'Crie em Estrutura'}
                description={!work.departmentId && work.department ? `Antes: ${work.department}` : undefined}
              />
              <Select label="Filial" clearable searchable data={branches} value={work.branchId} onChange={(v) => set({ branchId: v })} placeholder={branches.length ? 'Escolha' : 'Crie em Estrutura'} />
              <Select
                label="Gestor"
                clearable
                searchable
                data={data.people.filter((p) => p.id !== work.id && p.active).map((p) => ({ value: p.id, label: p.name }))}
                value={work.managerId}
                onChange={(v) => set({ managerId: v })}
              />
              <TextInput label="Telefone de trabalho" value={work.phone} onChange={(e) => set({ phone: e.currentTarget.value })} maxLength={HR_LIMITS.phone} />
              <TextInput label="Local / modelo" placeholder="Remoto, híbrido…" value={work.location} onChange={(e) => set({ location: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="Admissão" type="date" value={work.startDate ?? ''} onChange={(e) => set({ startDate: e.currentTarget.value || null })} />
              <Group grow gap="xs" align="flex-end">
                <Select
                  label="Aniversário (dia)"
                  clearable
                  data={Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'))}
                  value={work.birthday?.slice(3) ?? null}
                  onChange={(d) => set({ birthday: d ? `${work.birthday?.slice(0, 2) ?? '01'}-${d}` : null })}
                />
                <Select
                  label="Mês"
                  clearable
                  data={MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }))}
                  value={work.birthday?.slice(0, 2) ?? null}
                  onChange={(m) => set({ birthday: m ? `${m}-${work.birthday?.slice(3) ?? '01'}` : null })}
                />
              </Group>
              <Select label="Contrato" data={HR_CONTRACTS} value={work.contract} onChange={(v) => v && set({ contract: v as HrPersonInput['contract'] })} allowDeselect={false} />
            </SimpleGrid>
            <Group gap="md" align="flex-end">
              <Switch label="Ativo" checked={work.active} onChange={(e) => set({ active: e.currentTarget.checked })} />
              {!work.active && <TextInput label="Desligamento" type="date" value={work.endDate ?? ''} onChange={(e) => set({ endDate: e.currentTarget.value || null })} />}
            </Group>
          </Section>
        )}

        {admin && (
          <Section title="Projetos" description={org.apps.includes('projetos') ? 'Os projetos do Kanban em que a pessoa trabalha (aparecem na ficha e na aba Projetos do RH).' : 'Instale o app Kanban para ligar pessoas a projetos.'}>
            {work.allocations.map((a, i) => (
              <div key={i} className={classes.formRow}>
                <Select
                  label="Projeto"
                  searchable
                  data={projectList.filter((p) => p.id === a.projectId || !work.allocations.some((x) => x.projectId === p.id)).map((p) => ({ value: p.id, label: p.name }))}
                  value={a.projectId}
                  onChange={(v) => v && set({ allocations: work.allocations.map((x, j) => (j === i ? { ...x, projectId: v } : x)) })}
                  allowDeselect={false}
                />
                <Group gap="xs" align="flex-end" wrap="nowrap">
                  <TextInput style={{ flex: 1 }} label="Papel" placeholder="ex.: Dev, PO" value={a.role} onChange={(e) => set({ allocations: work.allocations.map((x, j) => (j === i ? { ...x, role: e.currentTarget.value } : x)) })} maxLength={HR_LIMITS.text} />
                  <NumberInput w={110} label="Dedicação" suffix="%" min={0} max={100} value={a.percent ?? ''} onChange={(v) => set({ allocations: work.allocations.map((x, j) => (j === i ? { ...x, percent: v === '' ? null : Number(v) } : x)) })} />
                  <RemoveButton label="Tirar projeto" onClick={() => set({ allocations: work.allocations.filter((_, j) => j !== i) })} />
                </Group>
              </div>
            ))}
            {projectList.some((p) => !work.allocations.some((a) => a.projectId === p.id)) && (
              <Button
                variant="light"
                w="fit-content"
                leftSection={<IconPlus size={16} />}
                onClick={() => set({ allocations: [...work.allocations, { projectId: projectList.find((p) => !work.allocations.some((a) => a.projectId === p.id))!.id, role: '', percent: null }] })}
              >
                Adicionar projeto
              </Button>
            )}
          </Section>
        )}

        <Section title="Perfil profissional" description="Visível para todos da organização.">
          <Textarea label="Sobre" placeholder="Resumo profissional" autosize minRows={3} value={pro.about} onChange={(e) => setPro({ ...pro, about: e.currentTarget.value })} maxLength={HR_LIMITS.about} />
          <Text fw={600} size="sm">
            Skills
          </Text>
          {pro.skills.map((s, i) => (
            <Group key={i} gap="xs" align="flex-end" wrap="nowrap">
              <Autocomplete style={{ flex: 1 }} label={i === 0 ? 'Skill' : undefined} aria-label="Skill" data={skillSuggestions} value={s.name} onChange={(v) => update('skills', i, { name: v })} maxLength={HR_LIMITS.text} />
              <Select w={150} label={i === 0 ? 'Nível' : undefined} aria-label="Nível" data={HR_SKILL_LEVELS.map((l) => ({ value: String(l.value), label: l.label }))} value={String(s.level)} onChange={(v) => v && update('skills', i, { level: Number(v) as 1 | 2 | 3 | 4 })} allowDeselect={false} />
              <RemoveButton label="Tirar skill" onClick={() => drop('skills', i)} />
            </Group>
          ))}
          <Button variant="light" w="fit-content" leftSection={<IconPlus size={16} />} onClick={() => setPro({ ...pro, skills: [...pro.skills, { name: '', level: 2 }] })} disabled={pro.skills.length >= HR_LIMITS.skills}>
            Adicionar skill
          </Button>

          <Text fw={600} size="sm" mt="sm">
            Experiência
          </Text>
          {pro.experience.map((e, i) => (
            <div key={i} className={classes.formRow}>
              <TextInput label="Empresa" value={e.company} onChange={(ev) => update('experience', i, { company: ev.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="Cargo" value={e.role} onChange={(ev) => update('experience', i, { role: ev.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <MonthInput label="Início" value={e.start} onChange={(v) => update('experience', i, { start: v })} />
              <MonthInput label="Fim (vazio = atual)" value={e.end} onChange={(v) => update('experience', i, { end: v })} />
              <Textarea label="O que fazia" autosize minRows={2} value={e.description} onChange={(ev) => update('experience', i, { description: ev.currentTarget.value })} maxLength={HR_LIMITS.description} style={{ gridColumn: '1 / -1' }} />
              <Group justify="flex-end" style={{ gridColumn: '1 / -1' }}>
                <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => drop('experience', i)}>
                  Tirar
                </Button>
              </Group>
            </div>
          ))}
          <Button variant="light" w="fit-content" leftSection={<IconPlus size={16} />} onClick={() => setPro({ ...pro, experience: [...pro.experience, { company: '', role: '', start: '', end: '', description: '' }] })} disabled={pro.experience.length >= HR_LIMITS.experience}>
            Adicionar experiência
          </Button>

          <Text fw={600} size="sm" mt="sm">
            Formação e certificações
          </Text>
          {pro.education.map((e, i) => (
            <div key={i} className={classes.formRow}>
              <Select label="Tipo" data={HR_DEGREES} value={e.degree} onChange={(v) => v && update('education', i, { degree: v as typeof e.degree })} allowDeselect={false} />
              <TextInput label="Curso" value={e.course} onChange={(ev) => update('education', i, { course: ev.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="Instituição" value={e.institution} onChange={(ev) => update('education', i, { institution: ev.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <MonthInput label="Início" value={e.start} onChange={(v) => update('education', i, { start: v })} />
              <MonthInput label="Conclusão" value={e.end} onChange={(v) => update('education', i, { end: v })} />
              <Group justify="flex-end" style={{ gridColumn: '1 / -1' }}>
                <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => drop('education', i)}>
                  Tirar
                </Button>
              </Group>
            </div>
          ))}
          <Button variant="light" w="fit-content" leftSection={<IconPlus size={16} />} onClick={() => setPro({ ...pro, education: [...pro.education, { institution: '', course: '', degree: 'GRADUACAO', start: '', end: '' }] })} disabled={pro.education.length >= HR_LIMITS.education}>
            Adicionar formação
          </Button>

          <Text fw={600} size="sm" mt="sm">
            Links e redes sociais
          </Text>
          {pro.links.map((l, i) => (
            <Group key={i} gap="xs" align="flex-end" wrap="nowrap">
              <Select w={140} aria-label="Tipo de link" data={HR_LINK_KINDS} value={l.kind} onChange={(v) => v && update('links', i, { kind: v as typeof l.kind })} allowDeselect={false} />
              <TextInput style={{ flex: 1 }} aria-label="Endereço" placeholder="https://" type="url" value={l.url} onChange={(e) => update('links', i, { url: e.currentTarget.value })} maxLength={HR_LIMITS.url} />
              <RemoveButton label="Tirar link" onClick={() => drop('links', i)} />
            </Group>
          ))}
          <Button variant="light" w="fit-content" leftSection={<IconPlus size={16} />} onClick={() => setPro({ ...pro, links: [...pro.links, { kind: 'LINKEDIN', url: 'https://' }] })} disabled={pro.links.length >= HR_LIMITS.links}>
            Adicionar link
          </Button>
          <Text size="xs" c="dimmed">
            O currículo em arquivo (PDF, Word) é enviado na aba "Perfil profissional" da ficha.
          </Text>
        </Section>

        <Section title="Dados pessoais" description="Só a pessoa e o Administrador do RH veem.">
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
            <TextInput label="E-mail pessoal" type="email" value={personal.personalEmail} onChange={(e) => setPersonal({ ...personal, personalEmail: e.currentTarget.value })} />
            <TextInput label="Telefone pessoal" type="tel" value={personal.personalPhone} onChange={(e) => setPersonal({ ...personal, personalPhone: e.currentTarget.value })} maxLength={HR_LIMITS.phone} />
          </SimpleGrid>
          <Text fw={600} size="sm">
            Endereço
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
            <TextInput
              label="CEP"
              inputMode="numeric"
              value={personal.address.zip}
              onChange={(e) => setAddress({ zip: e.currentTarget.value })}
              onBlur={() => void fillCep()}
              rightSection={cepBusy ? <Loader size="xs" /> : null}
              maxLength={9}
            />
            <TextInput label="Rua" value={personal.address.street} onChange={(e) => setAddress({ street: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
            <TextInput label="Número" value={personal.address.number} onChange={(e) => setAddress({ number: e.currentTarget.value })} maxLength={20} />
            <TextInput label="Complemento" value={personal.address.complement} onChange={(e) => setAddress({ complement: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
            <TextInput label="Bairro" value={personal.address.district} onChange={(e) => setAddress({ district: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
            <Group grow gap="xs" align="flex-end">
              <TextInput label="Cidade" value={personal.address.city} onChange={(e) => setAddress({ city: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="UF" value={personal.address.state} onChange={(e) => setAddress({ state: e.currentTarget.value.toUpperCase() })} maxLength={2} maw={80} />
            </Group>
          </SimpleGrid>
          <Text fw={600} size="sm">
            Contato de emergência
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
            <TextInput label="Nome" value={personal.emergencyName} onChange={(e) => setPersonal({ ...personal, emergencyName: e.currentTarget.value })} maxLength={HR_LIMITS.name} />
            <TextInput label="Parentesco" value={personal.emergencyRelation} onChange={(e) => setPersonal({ ...personal, emergencyRelation: e.currentTarget.value })} maxLength={40} />
            <TextInput label="Telefone" type="tel" value={personal.emergencyPhone} onChange={(e) => setPersonal({ ...personal, emergencyPhone: e.currentTarget.value })} maxLength={HR_LIMITS.phone} />
          </SimpleGrid>
        </Section>

        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" className={classes.formActions}>
          <Button variant="default" onClick={() => navigate(work.id ? `${base}/pessoas/${work.id}` : base)}>
            Cancelar
          </Button>
          <Button type="submit" loading={saving} disabled={admin && !work.name.trim()}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
