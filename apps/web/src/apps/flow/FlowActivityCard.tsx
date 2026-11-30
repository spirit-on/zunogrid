import { Anchor, Badge, Card, Group, Paper, Stack, Text } from '@mantine/core';
import { IconRoute } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { FLOW_LEAD_STATES, type FlowActivity } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { canUseApp } from '../../orgs/useAppRole';

/** Bloco "Flow" na ficha do contato ou da oportunidade: em quais fluxos a pessoa está e o que respondeu. */
export function FlowActivityCard({ contactId, dealId, card }: { contactId?: string; dealId?: string; card?: boolean }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [list, setList] = useState<FlowActivity[]>([]);
  const enabled = canUseApp(org, 'flow') && !!(contactId || dealId);
  useEffect(() => {
    if (!enabled) return;
    api.getFlowActivity(token, org.id, { contactId, dealId }).then(setList, () => setList([]));
  }, [enabled, token, org.id, contactId, dealId]);
  if (!enabled || !list.length) return null;
  const body = (
    <Stack gap={6}>
      <Group gap={6}>
        <IconRoute size={16} />
        <Text fw={600}>Flow</Text>
      </Group>
      {list.map((a) => (
        <Paper key={a.leadId} withBorder radius="sm" p="xs">
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Anchor component={Link} to={`/o/${org.key}/flow/${a.flowId}?pessoa=${a.leadId}`} size="sm" fw={600} truncate>
              {a.flowName}
            </Anchor>
            <Badge size="sm" variant="light" color={FLOW_LEAD_STATES[a.state].color} style={{ flex: 'none' }}>
              {FLOW_LEAD_STATES[a.state].label}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            {a.sent ? `${a.sent} ${a.sent === 1 ? 'mensagem enviada' : 'mensagens enviadas'}` : 'Na fila'}
            {a.lastSentAt ? ` · última em ${new Date(a.lastSentAt).toLocaleDateString('pt-BR')}` : ''}
          </Text>
          {a.reply && (
            <Text size="sm" mt={4} lineClamp={3}>
              💬 {a.reply}
            </Text>
          )}
        </Paper>
      ))}
    </Stack>
  );
  return card ? (
    <Card withBorder radius="sm" p={{ base: 'md', sm: 'xl' }}>
      {body}
    </Card>
  ) : (
    body
  );
}
