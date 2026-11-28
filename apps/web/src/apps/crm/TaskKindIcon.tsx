import { IconBrandWhatsapp, IconCalendarEvent, IconCheckbox, IconMail, IconPhone } from '@tabler/icons-react';
import type { DealTaskKind } from '@smarthub/shared';

/** Ícone do tipo de tarefa. */
export function TaskKindIcon({ kind, size = 16 }: { kind: DealTaskKind; size?: number }) {
  switch (kind) {
    case 'CALL':
      return <IconPhone size={size} />;
    case 'WHATSAPP':
      return <IconBrandWhatsapp size={size} />;
    case 'EMAIL':
      return <IconMail size={size} />;
    case 'MEETING':
      return <IconCalendarEvent size={size} />;
    default:
      return <IconCheckbox size={size} />;
  }
}
