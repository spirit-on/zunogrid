import { ActionIcon, Title, Tooltip } from '@mantine/core';
import { IconChevronLeft } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** Lado esquerdo do cabeçalho: voltar (opcional) + ícone + título que encolhe com reticências. */
export function HeaderTitle({
  back,
  icon,
  title,
}: {
  back?: { to: string; label: string };
  icon: ReactNode;
  title?: ReactNode;
}) {
  return (
    <>
      {back && (
        <Tooltip label={back.label} withArrow>
          <ActionIcon
            component={Link}
            to={back.to}
            variant="subtle"
            color="gray"
            size="lg"
            className="touch-target"
            aria-label={back.label}
          >
            <IconChevronLeft size={20} stroke={1.75} />
          </ActionIcon>
        </Tooltip>
      )}
      {icon}
      {title && (
        <Title order={4} lineClamp={1} style={{ minWidth: 0 }}>
          {title}
        </Title>
      )}
    </>
  );
}
