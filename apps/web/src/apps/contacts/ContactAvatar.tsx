import { Avatar } from '@mantine/core';
import { IconBuilding } from '@tabler/icons-react';
import type { ContactKind } from '@smarthub/shared';
import { colorFor } from '../../components/EntityAvatar';
import { initials } from '../../components/UserMenu';

/** Foto do contato, ou iniciais (pessoa: círculo; empresa: quadrado com prédio quando não há nome). */
export function ContactAvatar({
  contact,
  photo,
  size = 36,
}: {
  contact: { name: string; kind: ContactKind };
  photo?: string | null;
  size?: number;
}) {
  const company = contact.kind === 'COMPANY';
  return (
    <Avatar
      src={photo || null}
      alt={photo ? `Foto de ${contact.name}` : undefined}
      size={size}
      radius={company ? Math.round(size * 0.18) : 'xl'}
      color={colorFor(contact.name || '?')}
      variant="light"
    >
      {contact.name.trim() ? initials(contact.name) : <IconBuilding size={size * 0.5} />}
    </Avatar>
  );
}
