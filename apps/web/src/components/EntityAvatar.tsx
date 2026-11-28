import { Avatar, type MantineColor } from '@mantine/core';

const COLORS: MantineColor[] = ['brand', 'grape', 'violet', 'indigo', 'blue', 'cyan', 'teal', 'green', 'orange', 'pink'];

/** Cor estável por chave: a mesma org/projeto sempre tem a mesma cor de fundo quando não tem logo. */
export function colorFor(key: string): MantineColor {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}

export interface AvatarEntity {
  key: string;
  name: string;
  logo: string | null;
}

/** Logo da organização/projeto, ou as 2 primeiras letras da chave num quadrado colorido. */
export function EntityAvatar({ entity, size = 64 }: { entity: AvatarEntity; size?: number }) {
  const radius = Math.round(size * 0.18);
  return (
    <Avatar
      src={entity.logo}
      alt={entity.logo ? `Logo de ${entity.name}` : undefined}
      size={size}
      radius={radius}
      color={colorFor(entity.key || entity.name)}
      variant="filled"
      styles={{ placeholder: { fontSize: size * 0.34, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1 } }}
    >
      {(entity.key || entity.name).slice(0, 2).toUpperCase()}
    </Avatar>
  );
}
