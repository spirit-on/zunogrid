import { Badge, Button, Card, Group, SimpleGrid, Stack, Switch, Text, TextInput, Select } from '@mantine/core';
import { IconCake, IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { UserAvatar } from '../../components/UserAvatar';
import { MONTHS, PersonLine, useHr } from './bits';
import classes from './hr.module.css';

/** #/o/:org/rh: diretório (busca, departamento, filial, skill), aniversariantes e tempo de casa do mês. */
export function HrPeoplePage() {
  const { data, today, base, byId, departmentOf, branchOf } = useHr();
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState<string | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [skill, setSkill] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const departments = [...new Set(data.people.map(departmentOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const branches = [...new Set(data.people.map(branchOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const skills = [...new Set(data.people.flatMap((p) => p.skills))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const q = query.trim().toLowerCase();
  const list = data.people.filter(
    (p) =>
      (showInactive || p.active) &&
      (!department || departmentOf(p) === department) &&
      (!branch || branchOf(p) === branch) &&
      (!skill || p.skills.includes(skill)) &&
      (!q || `${p.name} ${p.jobTitle} ${departmentOf(p)} ${branchOf(p)} ${p.email ?? ''} ${p.skills.join(' ')}`.toLowerCase().includes(q)),
  );
  const month = today.slice(5, 7);
  const active = data.people.filter((p) => p.active);
  const birthdays = active.filter((p) => p.birthday?.startsWith(month)).sort((a, b) => a.birthday!.localeCompare(b.birthday!));
  const anniversaries = active.filter((p) => p.startDate && p.startDate.slice(5, 7) === month && Number(today.slice(0, 4)) > Number(p.startDate.slice(0, 4)));

  return (
    <Stack gap="md">
      {(birthdays.length > 0 || anniversaries.length > 0) && (
        <Card withBorder radius="sm" padding="sm">
          <Stack gap="xs">
            <Group gap={6}>
              <IconCake size={18} />
              <Text fw={600}>Em {MONTHS[Number(month) - 1]}</Text>
            </Group>
            <Group gap="lg" align="flex-start">
              {birthdays.map((p) => (
                <Link key={p.id} to={`${base}/pessoas/${p.id}`} className={classes.celebrate}>
                  <UserAvatar email={p.email} name={p.name} size={44} />
                  <Text size="xs" fw={600} truncate maw={96}>
                    {p.name.split(' ')[0]}
                  </Text>
                  <Text size="xs" c="dimmed">
                    🎂 {p.birthday!.slice(3)}/{p.birthday!.slice(0, 2)}
                  </Text>
                </Link>
              ))}
              {anniversaries.map((p) => {
                const years = Number(today.slice(0, 4)) - Number(p.startDate!.slice(0, 4));
                return (
                  <Link key={`a${p.id}`} to={`${base}/pessoas/${p.id}`} className={classes.celebrate}>
                    <UserAvatar email={p.email} name={p.name} size={44} />
                    <Text size="xs" fw={600} truncate maw={96}>
                      {p.name.split(' ')[0]}
                    </Text>
                    <Text size="xs" c="dimmed">
                      🎉 {years} {years === 1 ? 'ano' : 'anos'}
                    </Text>
                  </Link>
                );
              })}
            </Group>
          </Stack>
        </Card>
      )}
      <div className={classes.toolbar}>
        <TextInput placeholder="Buscar por nome, cargo, área ou skill" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar pessoas" />
        {departments.length > 0 && <Select placeholder="Departamento" clearable searchable data={departments} value={department} onChange={setDepartment} aria-label="Departamento" />}
        {branches.length > 0 && <Select placeholder="Filial" clearable data={branches} value={branch} onChange={setBranch} aria-label="Filial" />}
        {skills.length > 0 && <Select placeholder="Skill" clearable searchable data={skills} value={skill} onChange={setSkill} aria-label="Skill" />}
        {data.canManage && <Switch label="Desligados" checked={showInactive} onChange={(e) => setShowInactive(e.currentTarget.checked)} />}
        {data.canManage && (
          <Button component={Link} to={`${base}/pessoas/novo`} leftSection={<IconPlus size={16} />}>
            Pessoa
          </Button>
        )}
      </div>
      {data.meId && (
        <Text size="sm">
          <Link to={`${base}/pessoas/${data.meId}`}>Ver a minha ficha</Link> (você pode completar o seu perfil profissional e os dados pessoais)
        </Text>
      )}
      {data.people.length === 0 && (
        <Text size="sm" c="dimmed">
          {data.canManage ? 'Nenhuma pessoa cadastrada ainda. Comece pela liderança e use o campo "Gestor" para montar o organograma.' : 'O Administrador do app ainda não cadastrou as pessoas.'}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {list.length} {list.length === 1 ? 'pessoa' : 'pessoas'}
      </Text>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }} spacing="sm">
        {list.map((p) => (
          <Card key={p.id} withBorder radius="sm" padding="sm" component={Link} to={`${base}/pessoas/${p.id}`} className={classes.personCard} data-inactive={!p.active || undefined}>
            <PersonLine
              person={p}
              extra={
                <>
                  {p.managerId && byId.get(p.managerId) && (
                    <Text size="xs" c="dimmed" truncate>
                      Gestor: {byId.get(p.managerId)!.name}
                    </Text>
                  )}
                  <Group gap={4} mt={4}>
                    {p.id === data.meId && (
                      <Badge size="xs" variant="light">
                        Você
                      </Badge>
                    )}
                    {branchOf(p) && (
                      <Badge size="xs" variant="outline" color="gray">
                        {branchOf(p)}
                      </Badge>
                    )}
                    {!p.active && (
                      <Badge size="xs" color="gray">
                        Desligado
                      </Badge>
                    )}
                  </Group>
                </>
              }
            />
          </Card>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
