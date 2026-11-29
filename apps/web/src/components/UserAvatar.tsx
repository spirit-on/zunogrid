import { Avatar, type AvatarProps } from '@mantine/core';
import { useAvatar } from '../lib/avatars';
import { colorFor } from './EntityAvatar';
import { initials } from './UserMenu';

/** Foto de perfil da pessoa, ou as iniciais numa cor estável pelo e-mail. */
export function UserAvatar({ email, name, size = 36, ...rest }: { email: string | null | undefined; name: string } & Omit<AvatarProps, 'src' | 'children'>) {
  const photo = useAvatar(email);
  return (
    <Avatar src={photo} size={size} radius={size} color={email ? colorFor(email) : 'gray'} variant="filled" alt={photo ? name : undefined} {...rest}>
      {initials(name || email || '?') || '?'}
    </Avatar>
  );
}
