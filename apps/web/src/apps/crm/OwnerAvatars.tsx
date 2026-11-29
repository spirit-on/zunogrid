import { Avatar, Tooltip } from '@mantine/core';
import type { CrmPerson } from '@smarthub/shared';
import { UserAvatar } from '../../components/UserAvatar';
import { personName } from './crm-utils';

/** Iniciais dos responsáveis, sobrepostas. */
export function OwnerAvatars({ emails, people, size = 26 }: { emails: string[]; people: CrmPerson[]; size?: number }) {
  if (!emails.length) return null;
  const names = emails.map((email) => personName(people, email));
  return (
    <Tooltip label={names.join(', ')} withArrow>
      <Avatar.Group spacing={size / 3} aria-label={`Responsáveis: ${names.join(', ')}`}>
        {names.slice(0, 3).map((name, i) => (
          <UserAvatar key={emails[i]} email={emails[i]} name={name} size={size} />
        ))}
        {names.length > 3 && (
          <Avatar size={size} radius="xl">
            +{names.length - 3}
          </Avatar>
        )}
      </Avatar.Group>
    </Tooltip>
  );
}
