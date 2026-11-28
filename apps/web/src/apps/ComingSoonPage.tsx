import { Box, Stack, Text, Title } from '@mantine/core';
import { useParams } from 'react-router';
import { APPS } from '@smarthub/shared';
import { EntityAvatar } from '../components/EntityAvatar';
import { GridPage } from '../components/GridPage';
import { HeaderTitle } from '../components/HeaderTitle';
import { useOrg } from '../orgs/OrgLayout';
import { AppGate } from './AppGate';
import { AppIcon } from './AppIcon';
import { SoonBadge } from './SoonBadge';
import classes from './apps.module.css';

/** Apps ainda não construídos (#/o/:orgKey/:appId). */
export function ComingSoonPage() {
  const { appId = '' } = useParams();
  const { org } = useOrg();
  const app = APPS.find((a) => a.id === appId);

  return (
    <AppGate app={appId}>
      {app && (
        <GridPage
          left={
            <HeaderTitle
              back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }}
              icon={<EntityAvatar entity={org} size={28} />}
              title={org.name}
            />
          }
        >
          <Stack align="center" ta="center" gap="sm" py={48} maw={420} mx="auto">
            <Box className={`${classes.tileIcon} ${classes.soonIcon}`}>
              <AppIcon app={app.id} size={64} />
            </Box>
            <Title order={2} mt="sm">
              {app.name}
            </Title>
            <SoonBadge />
            <Text c="dimmed">{app.description}</Text>
            <Text c="dimmed" size="sm">
              Este app ainda está sendo construído. Ele vai aparecer aqui quando estiver pronto.
            </Text>
          </Stack>
        </GridPage>
      )}
    </AppGate>
  );
}
