import { Alert, Badge, Card, Group, Progress, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useOrg } from '../../orgs/OrgLayout';
import { PersonLine, useHr } from './bits';

/**
 * #/o/:org/rh/projetos: quem está em cada projeto do Kanban (pela ficha), com papel e dedicação, e quem passa de
 * 100% somando os projetos.
 */
export function HrProjectsPage() {
  const { org, projects } = useOrg();
  const { data, base } = useHr();
  const [query, setQuery] = useState('');
  if (!org.apps.includes('projetos'))
    return (
      <Alert color="yellow" variant="light">
        Instale o app Kanban para ligar as pessoas aos projetos.
      </Alert>
    );
  const list = projects.state.status === 'ready' ? projects.state.data : [];
  const people = data.people.filter((p) => p.active);
  const q = query.trim().toLowerCase();
  const over = people.filter((p) => p.allocations.reduce((n, a) => n + (a.percent ?? 0), 0) > 100);
  const free = people.filter((p) => p.allocations.length === 0);
  const shown = list.filter((pr) => !q || pr.name.toLowerCase().includes(q) || people.some((p) => p.allocations.some((a) => a.projectId === pr.id) && p.name.toLowerCase().includes(q)));

  return (
    <Stack gap="md">
      <TextInput placeholder="Buscar projeto ou pessoa" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar projeto ou pessoa" maw={420} />
      {over.length > 0 && (
        <Alert color="red" variant="light" title="Acima de 100% de dedicação">
          {over.map((p) => `${p.name} (${p.allocations.reduce((n, a) => n + (a.percent ?? 0), 0)}%)`).join(', ')}
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, xl: 3 }} spacing="md">
        {shown.map((pr) => {
          const team = people
            .map((p) => ({ p, a: p.allocations.find((a) => a.projectId === pr.id) }))
            .filter((x) => x.a)
            .sort((a, b) => (b.a!.percent ?? 0) - (a.a!.percent ?? 0) || a.p.name.localeCompare(b.p.name, 'pt-BR'));
          const fte = team.reduce((n, x) => n + (x.a!.percent ?? 0), 0) / 100;
          return (
            <Card key={pr.id} withBorder radius="sm" padding="md">
              <Group justify="space-between" mb="sm" wrap="nowrap">
                <Text fw={700} truncate component={Link} to={`/o/${org.key}/projetos/${pr.key}`} style={{ color: 'inherit' }}>
                  {pr.name}
                </Text>
                <Group gap={4} wrap="nowrap">
                  <Badge variant="light">{team.length} {team.length === 1 ? 'pessoa' : 'pessoas'}</Badge>
                  {fte > 0 && <Badge variant="outline">{fte.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} FTE</Badge>}
                </Group>
              </Group>
              {team.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Ninguém ligado a este projeto.
                </Text>
              ) : (
                <Stack gap="sm">
                  {team.map(({ p, a }) => (
                    <Link key={p.id} to={`${base}/pessoas/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                      <PersonLine
                        person={p}
                        size={32}
                        extra={
                          <Text size="xs" c="dimmed">
                            {[a!.role, a!.percent !== null ? `${a!.percent}%` : ''].filter(Boolean).join(' · ')}
                          </Text>
                        }
                      />
                      {a!.percent !== null && <Progress value={a!.percent} size="xs" mt={4} />}
                    </Link>
                  ))}
                </Stack>
              )}
            </Card>
          );
        })}
      </SimpleGrid>
      {list.length === 0 && (
        <Text size="sm" c="dimmed">
          Nenhum projeto no Kanban ainda.
        </Text>
      )}
      {free.length > 0 && (
        <Text size="sm" c="dimmed">
          Sem projeto: {free.map((p) => p.name).join(', ')}
        </Text>
      )}
    </Stack>
  );
}
