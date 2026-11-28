import { Badge, Group } from '@mantine/core';
import type { TagColor } from '@smarthub/shared';

export interface TagLike {
  id: string;
  name: string;
  color: TagColor;
}

/** Marcadores coloridos (contatos, CRM...). Mostra até `max` e um "+n". */
export function TagBadges({ ids, tags, max = 3 }: { ids: string[]; tags: TagLike[]; max?: number }) {
  const list = ids.map((id) => tags.find((t) => t.id === id)).filter((t): t is TagLike => !!t);
  if (!list.length) return null;
  return (
    <Group gap={4} wrap="wrap">
      {list.slice(0, max).map((tag) => (
        <Badge key={tag.id} color={tag.color} variant="light" radius="sm" size="sm" tt="none">
          {tag.name}
        </Badge>
      ))}
      {list.length > max && (
        <Badge color="gray" variant="light" radius="sm" size="sm">
          +{list.length - max}
        </Badge>
      )}
    </Group>
  );
}
